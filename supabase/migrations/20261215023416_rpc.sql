-- LeadPilot AI · RPC functions for multi-row state changes, plus grants.
--
-- SECURITY INVOKER functions run under the caller's RLS. SECURITY DEFINER is
-- used only where the caller must not be able to do the write directly
-- (approvals, workspace creation, demo cloning); those functions check
-- membership explicitly and pin search_path.
--
-- Error codes the app maps to messages:
--   P0002 not found · 42501 insufficient role · 40001 stale version/hash
--   55000 invalid state · 22023 invalid argument · 23P01 time slot taken

-- ─── Internal helpers ────────────────────────────────────────────────────────

create function public.require_member(ws uuid, min_role public.member_role)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_member(ws, min_role) then
    raise exception 'insufficient role' using errcode = '42501';
  end if;
end;
$$;

create function public.qualification_label(score integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when score >= 80 then 'hot' when score >= 60 then 'warm' else 'cold' end;
$$;

-- ─── Workspaces ──────────────────────────────────────────────────────────────

create function public.create_workspace(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws uuid := gen_random_uuid();
  v_base text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'anonymous users can only use the demo' using errcode = '42501';
  end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) not between 1 and 80 then
    raise exception 'workspace name must be 1-80 characters' using errcode = '22023';
  end if;

  v_base := trim(both '-' from left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 30));
  if char_length(v_base) < 3 then
    v_base := 'workspace';
  end if;

  insert into public.workspaces (id, name, slug, created_by)
  values (v_ws, p_name, v_base || '-' || substr(replace(v_ws::text, '-', ''), 1, 8), v_uid);
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, v_uid, 'owner');
  insert into public.workspace_settings (workspace_id) values (v_ws);
  return v_ws;
end;
$$;

-- ─── Pipeline ────────────────────────────────────────────────────────────────

create function public.move_lead_stage(p_lead_id uuid, p_to_stage text, p_reason text default null)
returns public.leads
language plpgsql
set search_path = ''
as $$
declare
  v_ws uuid;
  v_from text;
  v_lead public.leads;
begin
  select workspace_id into v_ws from public.leads where id = p_lead_id;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_ws, 'sales_operator');

  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.archived_at is not null then
    raise exception 'lead is archived' using errcode = '55000';
  end if;
  if v_lead.pipeline_stage = p_to_stage then
    return v_lead;
  end if;
  v_from := v_lead.pipeline_stage;

  update public.leads
     set pipeline_stage = p_to_stage, last_activity_at = now()
   where id = p_lead_id
  returning * into v_lead;

  insert into public.pipeline_events (workspace_id, lead_id, from_stage, to_stage, actor_id, reason)
  values (v_ws, p_lead_id, v_from, p_to_stage, (select auth.uid()), nullif(btrim(p_reason), ''));

  return v_lead;
end;
$$;

-- ─── AI assessments ──────────────────────────────────────────────────────────
-- The total must equal the sum of the five category scores, and each score
-- must be within its weight. This is the database backstop for "the app
-- computes the total; the model never decides the final number".

create function public.record_assessment(
  p_lead_id uuid,
  p_category_scores jsonb,
  p_total_score integer,
  p_needs_review boolean,
  p_confidence text,
  p_summary text,
  p_strengths jsonb,
  p_risks jsonb,
  p_missing_info jsonb,
  p_next_action text,
  p_prompt_version text,
  p_model text,
  p_provider text,
  p_is_simulated boolean
)
returns public.lead_assessments
language plpgsql
set search_path = ''
as $$
declare
  v_ws uuid;
  v_weights constant jsonb := '{"profile_fit": 30, "purchase_intent": 25, "business_need": 20, "budget_alignment": 15, "authority": 10}'::jsonb;
  v_key text;
  v_score integer;
  v_sum integer := 0;
  v_row public.lead_assessments;
begin
  select workspace_id into v_ws from public.leads where id = p_lead_id;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_ws, 'sales_operator');

  if p_category_scores is null or jsonb_typeof(p_category_scores) <> 'object'
     or (select count(*) from jsonb_object_keys(p_category_scores)) <> 5 then
    raise exception 'category_scores must contain exactly the five categories' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(v_weights) loop
    v_score := (p_category_scores -> v_key ->> 'score')::integer;
    if v_score is null or v_score < 0 or v_score > (v_weights ->> v_key)::integer then
      raise exception 'invalid score for %', v_key using errcode = '22023';
    end if;
    v_sum := v_sum + v_score;
  end loop;
  if v_sum <> p_total_score then
    raise exception 'total % does not equal category sum %', p_total_score, v_sum using errcode = '22023';
  end if;

  insert into public.lead_assessments (
    workspace_id, lead_id, kind, category_scores, total_score, label, needs_review, confidence,
    summary, strengths, risks, missing_info, next_action, prompt_version, model, provider,
    is_simulated, created_by
  ) values (
    v_ws, p_lead_id, 'ai', p_category_scores, p_total_score, public.qualification_label(p_total_score),
    coalesce(p_needs_review, false), p_confidence, p_summary, coalesce(p_strengths, '[]'),
    coalesce(p_risks, '[]'), coalesce(p_missing_info, '[]'), p_next_action, p_prompt_version,
    p_model, p_provider, coalesce(p_is_simulated, false), (select auth.uid())
  )
  returning * into v_row;

  update public.leads
     set ai_score = p_total_score,
         qualification = case when v_row.needs_review then 'needs_review' else v_row.label end,
         score_overridden = false,
         last_assessed_at = v_row.created_at,
         last_activity_at = now()
   where id = p_lead_id;

  return v_row;
end;
$$;

create function public.override_assessment(p_assessment_id uuid, p_score integer, p_reason text)
returns public.lead_assessments
language plpgsql
set search_path = ''
as $$
declare
  v_orig public.lead_assessments;
  v_row public.lead_assessments;
begin
  select * into v_orig from public.lead_assessments where id = p_assessment_id;
  if v_orig.id is null then
    raise exception 'assessment not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_orig.workspace_id, 'admin');
  if p_score is null or p_score not between 0 and 100 then
    raise exception 'score must be 0-100' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'a reason of at least 10 characters is required' using errcode = '22023';
  end if;

  insert into public.lead_assessments (
    workspace_id, lead_id, kind, total_score, label, supersedes_id, override_reason, created_by
  ) values (
    v_orig.workspace_id, v_orig.lead_id, 'override', p_score, public.qualification_label(p_score),
    v_orig.id, btrim(p_reason), (select auth.uid())
  )
  returning * into v_row;

  update public.leads
     set ai_score = p_score,
         qualification = v_row.label,
         score_overridden = true,
         last_activity_at = now()
   where id = v_orig.lead_id;

  return v_row;
end;
$$;

-- ─── Email drafts ────────────────────────────────────────────────────────────

create function public.edit_email_draft(
  p_draft_id uuid,
  p_expected_version integer,
  p_subject text,
  p_body text
)
returns public.email_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_recipient text;
begin
  select * into v_draft from public.email_drafts where id = p_draft_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_draft.workspace_id, 'sales_operator');
  if v_draft.status in ('sending', 'sent') then
    raise exception 'draft was already sent' using errcode = '55000';
  end if;
  if v_draft.version <> p_expected_version then
    raise exception 'draft changed since you opened it' using errcode = '40001';
  end if;
  if v_draft.content_hash = public.email_content_hash(p_subject, p_body) then
    return v_draft;
  end if;

  if v_draft.status = 'approved' then
    select email into v_recipient from public.leads where id = v_draft.lead_id;
    insert into public.email_approvals (workspace_id, draft_id, draft_version, content_hash, recipient, decision, reason, actor_id)
    values (v_draft.workspace_id, v_draft.id, v_draft.version, v_draft.content_hash, v_recipient, 'revoked',
            'Draft edited after approval', (select auth.uid()));
  end if;

  update public.email_drafts
     set subject = p_subject, body = p_body, version = version + 1, status = 'pending_approval'
   where id = p_draft_id
  returning * into v_draft;
  return v_draft;
end;
$$;

-- The recipient is read from the lead (server-side truth), never from the caller.
create function public.approve_email_draft(p_draft_id uuid, p_version integer, p_content_hash text)
returns public.email_approvals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_recipient text;
  v_row public.email_approvals;
begin
  select * into v_draft from public.email_drafts where id = p_draft_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_draft.workspace_id, 'sales_operator');
  if v_draft.status <> 'pending_approval' then
    raise exception 'draft is not awaiting approval' using errcode = '55000';
  end if;
  if v_draft.version <> p_version or v_draft.content_hash <> p_content_hash then
    raise exception 'draft changed since you reviewed it' using errcode = '40001';
  end if;

  select email into v_recipient from public.leads where id = v_draft.lead_id;
  insert into public.email_approvals (workspace_id, draft_id, draft_version, content_hash, recipient, decision, actor_id)
  values (v_draft.workspace_id, v_draft.id, v_draft.version, v_draft.content_hash, v_recipient, 'approved', (select auth.uid()))
  returning * into v_row;

  update public.email_drafts set status = 'approved' where id = p_draft_id;
  return v_row;
end;
$$;

create function public.reject_email_draft(p_draft_id uuid, p_version integer, p_reason text default null)
returns public.email_approvals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_recipient text;
  v_row public.email_approvals;
begin
  select * into v_draft from public.email_drafts where id = p_draft_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_draft.workspace_id, 'sales_operator');
  if v_draft.status not in ('pending_approval', 'approved') then
    raise exception 'draft can no longer be rejected' using errcode = '55000';
  end if;
  if v_draft.version <> p_version then
    raise exception 'draft changed since you reviewed it' using errcode = '40001';
  end if;

  select email into v_recipient from public.leads where id = v_draft.lead_id;
  insert into public.email_approvals (workspace_id, draft_id, draft_version, content_hash, recipient, decision, reason, actor_id)
  values (v_draft.workspace_id, v_draft.id, v_draft.version, v_draft.content_hash, v_recipient, 'rejected',
          nullif(left(btrim(coalesce(p_reason, '')), 1000), ''), (select auth.uid()))
  returning * into v_row;

  update public.email_drafts set status = 'rejected' where id = p_draft_id;
  return v_row;
end;
$$;

-- ─── Appointments ────────────────────────────────────────────────────────────
-- Idempotent on (workspace, idempotency_key). Overlaps raise 23P01 from the
-- exclusion constraint.

create function public.book_appointment(
  p_lead_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_timezone text,
  p_idempotency_key text,
  p_provider text default 'simulated'
)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_lead public.leads;
  v_row public.appointments;
begin
  select * into v_lead from public.leads where id = p_lead_id;
  if v_lead.id is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_lead.workspace_id, 'sales_operator');

  select * into v_row from public.appointments
   where workspace_id = v_lead.workspace_id and idempotency_key = p_idempotency_key;
  if v_row.id is not null then
    return v_row;
  end if;

  insert into public.appointments (
    workspace_id, lead_id, title, starts_at, ends_at, timezone, status, provider, idempotency_key, created_by
  ) values (
    v_lead.workspace_id, p_lead_id, p_title, p_starts_at, p_ends_at, coalesce(p_timezone, 'UTC'),
    'confirmed', p_provider, p_idempotency_key, (select auth.uid())
  )
  returning * into v_row;

  if v_lead.pipeline_stage not in ('meeting_scheduled', 'won', 'lost') then
    update public.leads set pipeline_stage = 'meeting_scheduled', last_activity_at = now() where id = p_lead_id;
    insert into public.pipeline_events (workspace_id, lead_id, from_stage, to_stage, actor_id, reason)
    values (v_lead.workspace_id, p_lead_id, v_lead.pipeline_stage, 'meeting_scheduled', (select auth.uid()), 'Meeting booked');
  else
    update public.leads set last_activity_at = now() where id = p_lead_id;
  end if;

  return v_row;
end;
$$;

-- ─── Jobs (worker only) ──────────────────────────────────────────────────────

create function public.claim_next_job(p_worker text, p_types text[] default null)
returns setof public.automation_jobs
language sql
set search_path = ''
as $$
  update public.automation_jobs j
     set status = 'running', attempts = j.attempts + 1, locked_at = now(), locked_by = p_worker
   where j.id = (
     select q.id from public.automation_jobs q
      where q.status = 'queued'
        and q.next_run_at <= now()
        and (p_types is null or q.type = any (p_types))
      order by q.next_run_at
      for update skip locked
      limit 1
   )
  returning j.*;
$$;

create function public.hit_rate_limit(p_key text, p_window_seconds integer, p_limit integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count integer;
begin
  insert into public.rate_limit_buckets (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limit_buckets.count + 1
  returning count into v_count;
  return v_count <= p_limit;
end;
$$;

-- ─── Demo workspaces ─────────────────────────────────────────────────────────
-- Copies the template workspace (seeded, is_template = true) into a new demo
-- workspace owned by the caller. Ids are remapped deterministically per
-- workspace so foreign keys line up; timestamps are shifted so the sample data
-- is always recent. Calling again resets the caller's own demo only.

create function public.demo_remap(ws uuid, old_id uuid)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when old_id is null then null else md5(ws::text || old_id::text)::uuid end;
$$;

create function public.clone_demo_workspace()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_tpl uuid;
  v_anchor timestamptz;
  v_shift interval;
  v_ws uuid := gen_random_uuid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select id, created_at into v_tpl, v_anchor
    from public.workspaces where is_template order by created_at limit 1;
  if v_tpl is null then
    raise exception 'demo template is missing; run the seed' using errcode = 'P0002';
  end if;
  v_shift := date_trunc('minute', now()) - v_anchor;

  -- Reset: the caller's previous demo workspace (and everything in it) goes.
  delete from public.workspaces where created_by = v_uid and is_demo;

  insert into public.workspaces (id, name, slug, is_demo, demo_expires_at, created_by)
  values (v_ws, 'Demo workspace', 'demo-' || substr(replace(v_ws::text, '-', ''), 1, 16), true, now() + interval '24 hours', v_uid);
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, v_uid, 'owner');

  insert into public.workspace_settings (workspace_id, icp, scoring_version, default_tone, timezone, ai_model_overrides)
  select v_ws, icp, scoring_version, default_tone, timezone, ai_model_overrides
    from public.workspace_settings where workspace_id = v_tpl;

  insert into public.companies (id, workspace_id, name, domain, website_url, industry, size_band, location, description, enriched_at, created_at, updated_at)
  select public.demo_remap(v_ws, id), v_ws, name, domain, website_url, industry, size_band, location, description,
         enriched_at + v_shift, created_at + v_shift, updated_at + v_shift
    from public.companies where workspace_id = v_tpl and archived_at is null;

  insert into public.leads (
    id, workspace_id, company_id, full_name, email, job_title, phone, company_name, source, external_source_id,
    message, budget_text, urgency, qualification, ai_score, score_overridden, last_assessed_at, pipeline_stage,
    crm_sync_status, hubspot_contact_id, crm_synced_at, received_at, last_activity_at, created_at, updated_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, company_id), full_name, email, job_title, phone,
         company_name, source, external_source_id, message, budget_text, urgency, qualification, ai_score,
         score_overridden, last_assessed_at + v_shift, pipeline_stage, crm_sync_status, hubspot_contact_id,
         crm_synced_at + v_shift, received_at + v_shift, last_activity_at + v_shift, created_at + v_shift, updated_at + v_shift
    from public.leads where workspace_id = v_tpl and archived_at is null;

  insert into public.lead_assessments (
    id, workspace_id, lead_id, kind, category_scores, total_score, label, needs_review, confidence, summary,
    strengths, risks, missing_info, next_action, prompt_version, model, provider, is_simulated, supersedes_id,
    override_reason, created_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), kind, category_scores, total_score, label,
         needs_review, confidence, summary, strengths, risks, missing_info, next_action, prompt_version, model, provider,
         is_simulated, public.demo_remap(v_ws, supersedes_id), override_reason, created_at + v_shift
    from public.lead_assessments where workspace_id = v_tpl;

  insert into public.research_sources (id, workspace_id, company_id, url, title, excerpt, content_hash, retrieved_at, is_simulated, created_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, company_id), url, title, excerpt, content_hash,
         retrieved_at + v_shift, is_simulated, created_at + v_shift
    from public.research_sources where workspace_id = v_tpl;

  insert into public.lead_notes (id, workspace_id, lead_id, body, created_at, updated_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), body, created_at + v_shift, updated_at + v_shift
    from public.lead_notes where workspace_id = v_tpl and archived_at is null;

  insert into public.pipeline_events (id, workspace_id, lead_id, from_stage, to_stage, reason, created_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), from_stage, to_stage, reason, created_at + v_shift
    from public.pipeline_events where workspace_id = v_tpl;

  insert into public.email_drafts (
    id, workspace_id, lead_id, version, subject, body, tone, status, generation_assessment_id, validation_flags,
    prompt_version, model, is_simulated, provider_message_id, sent_at, last_error, created_at, updated_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), version, subject, body, tone, status,
         public.demo_remap(v_ws, generation_assessment_id), validation_flags, prompt_version, model, is_simulated,
         provider_message_id, sent_at + v_shift, last_error, created_at + v_shift, updated_at + v_shift
    from public.email_drafts where workspace_id = v_tpl;

  insert into public.email_approvals (id, workspace_id, draft_id, draft_version, content_hash, recipient, decision, reason, created_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, draft_id), draft_version, content_hash, recipient,
         decision, reason, created_at + v_shift
    from public.email_approvals where workspace_id = v_tpl;

  insert into public.appointments (
    id, workspace_id, lead_id, title, starts_at, ends_at, timezone, status, provider, provider_event_id, meeting_url,
    notes, idempotency_key, created_at, updated_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), title, starts_at + v_shift, ends_at + v_shift,
         timezone, status, provider, provider_event_id, meeting_url, notes, idempotency_key, created_at + v_shift, updated_at + v_shift
    from public.appointments where workspace_id = v_tpl;

  insert into public.integrations (workspace_id, provider, mode, status, account_label, last_sync_at, last_test_at)
  select v_ws, provider, 'demo', 'demo', account_label, last_sync_at + v_shift, last_test_at + v_shift
    from public.integrations where workspace_id = v_tpl;

  insert into public.workflow_executions (
    id, workspace_id, workflow_key, driver, trigger, status, lead_id, n8n_execution_id, correlation_id, is_simulated,
    error, started_at, finished_at, duration_ms, created_at
  )
  select public.demo_remap(v_ws, id), v_ws, workflow_key, driver, trigger, status, public.demo_remap(v_ws, lead_id),
         n8n_execution_id, correlation_id, is_simulated, error, started_at + v_shift, finished_at + v_shift, duration_ms,
         created_at + v_shift
    from public.workflow_executions where workspace_id = v_tpl;

  insert into public.execution_events (id, workspace_id, execution_id, sequence, step_key, step_type, status, started_at, duration_ms, detail, created_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, execution_id), sequence, step_key, step_type, status,
         started_at + v_shift, duration_ms, detail, created_at + v_shift
    from public.execution_events where workspace_id = v_tpl;

  insert into public.ai_usage_events (
    workspace_id, provider, model, request_type, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
    estimated_cost_usd, pricing_version, latency_ms, success, error_code, is_simulated, lead_id, created_at
  )
  select v_ws, provider, model, request_type, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
         estimated_cost_usd, pricing_version, latency_ms, success, error_code, is_simulated,
         public.demo_remap(v_ws, lead_id), created_at + v_shift
    from public.ai_usage_events where workspace_id = v_tpl;

  insert into public.notifications (workspace_id, user_id, type, title, body, link)
  values (v_ws, v_uid, 'demo.welcome', 'Welcome to the LeadPilot AI demo',
          'Everything here is fictional sample data. External actions are simulated.', '/app');

  return v_ws;
end;
$$;

-- Service role (cron): delete expired demo workspaces; returns their owners so
-- the caller can remove the anonymous auth users through the Admin API.
create function public.purge_expired_demo_workspaces(p_limit integer default 100)
returns table (workspace_id uuid, owner_id uuid)
language sql
set search_path = ''
as $$
  delete from public.workspaces w
   where w.id in (
     select id from public.workspaces
      where is_demo and demo_expires_at < now()
      order by demo_expires_at
      limit p_limit
   )
  returning w.id, w.created_by;
$$;

-- ─── Grants ──────────────────────────────────────────────────────────────────
-- Supabase grants everything to anon/authenticated/service_role by default.
-- Tighten: anon gets nothing; functions are opt-in per role.

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from public, anon, authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Used inside RLS policies and triggers that run as the caller.
grant execute on function public.is_member(uuid, public.member_role) to authenticated;
grant execute on function public.shares_workspace_with(uuid) to authenticated;
grant execute on function public.require_member(uuid, public.member_role) to authenticated;
grant execute on function public.qualification_label(integer) to authenticated;
grant execute on function public.email_content_hash(text, text) to authenticated;
grant execute on function public.set_updated_at() to authenticated;
grant execute on function public.email_drafts_before_write() to authenticated;

-- App RPCs.
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.move_lead_stage(uuid, text, text) to authenticated;
grant execute on function public.record_assessment(uuid, jsonb, integer, boolean, text, text, jsonb, jsonb, jsonb, text, text, text, text, boolean) to authenticated;
grant execute on function public.override_assessment(uuid, integer, text) to authenticated;
grant execute on function public.edit_email_draft(uuid, integer, text, text) to authenticated;
grant execute on function public.approve_email_draft(uuid, integer, text) to authenticated;
grant execute on function public.reject_email_draft(uuid, integer, text) to authenticated;
grant execute on function public.book_appointment(uuid, text, timestamptz, timestamptz, text, text, text) to authenticated;
grant execute on function public.clone_demo_workspace() to authenticated;

-- Service role only (worker, cron, webhooks).
grant execute on function public.claim_next_job(text, text[]) to service_role;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;
grant execute on function public.purge_expired_demo_workspaces(integer) to service_role;
