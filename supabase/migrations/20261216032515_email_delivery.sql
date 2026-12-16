-- M6: email drafts, approvals and delivery.
--
-- 1. Tones follow the product spec: professional, friendly, concise, consultative.
-- 2. Drafts gain `delivery_unknown` (a send whose outcome we can't know: never
--    retried automatically, a human confirms), `delivery_provider` (gmail or
--    simulated, so the UI can label simulated sends) and the workspace gains an
--    `offering` the drafting prompt may describe — and nothing beyond it.
-- 3. Users can no longer insert or update drafts directly. Drafts are created
--    by the generation job (service role) and changed only through RPCs that
--    keep version, hash, status and the approval history consistent.
-- 4. Sending: `request_email_send` checks the approval binding (version, hash,
--    recipient = the lead's current email) and enqueues the one send job in the
--    same transaction. Users cannot enqueue `email.send` jobs themselves.
-- 5. A stale `email.send` job is never requeued: it goes to needs_review and
--    its draft to delivery_unknown.

-- ─── 1. Tones ────────────────────────────────────────────────────────────────

alter table public.email_drafts drop constraint email_drafts_tone_check;
alter table public.workspace_settings drop constraint workspace_settings_default_tone_check;

update public.email_drafts set tone = case tone when 'direct' then 'concise' when 'formal' then 'professional' else tone end;
update public.workspace_settings set default_tone = case default_tone when 'direct' then 'concise' when 'formal' then 'professional' else default_tone end;

alter table public.email_drafts add constraint email_drafts_tone_check
  check (tone in ('professional', 'friendly', 'concise', 'consultative'));
alter table public.workspace_settings add constraint workspace_settings_default_tone_check
  check (default_tone in ('professional', 'friendly', 'concise', 'consultative'));

-- ─── 2. New columns and statuses ─────────────────────────────────────────────

alter table public.email_drafts drop constraint email_drafts_status_check;
alter table public.email_drafts add constraint email_drafts_status_check
  check (status in ('pending_approval', 'approved', 'rejected', 'sending', 'sent', 'failed', 'delivery_unknown'));

alter table public.email_drafts
  add column delivery_provider text check (delivery_provider in ('gmail', 'simulated'));

update public.email_drafts set delivery_provider = 'simulated' where status = 'sent' and is_simulated;

alter table public.workspace_settings
  add column offering text not null default '' check (char_length(offering) <= 1000);

grant update (offering) on public.workspace_settings to authenticated;

-- Delivery is its own workflow (approval-triggered), separate from generation.
alter table public.workflow_executions drop constraint workflow_executions_workflow_key_check;
alter table public.workflow_executions add constraint workflow_executions_workflow_key_check
  check (workflow_key in (
    'lead_ingestion', 'research_qualification', 'crm_sync', 'email_generation', 'email_delivery',
    'appointment_scheduling', 'gmail_ingestion', 'error_recovery'
  ));

-- ─── 3. No direct writes to drafts ───────────────────────────────────────────

drop policy "drafts: operators insert" on public.email_drafts;
drop policy "drafts: operators update" on public.email_drafts;
revoke insert, update, delete on public.email_drafts from authenticated;

-- Send jobs are created only by request_email_send.
drop policy "jobs: operators enqueue" on public.automation_jobs;
create policy "jobs: operators enqueue" on public.automation_jobs for insert to authenticated
  with check (
    public.is_member(workspace_id, 'sales_operator')
    and status = 'queued' and attempts = 0 and locked_at is null
    and created_by = (select auth.uid())
    and type <> 'email.send'
  );

-- ─── Draft RPCs (user-facing) ────────────────────────────────────────────────

drop function public.edit_email_draft(uuid, integer, text, text);

-- Edits bump the version and return the draft to pending_approval; editing an
-- approved draft writes a `revoked` approval row. Validation flags are
-- recomputed by the app for the new text (advisory for the reviewer).
create function public.edit_email_draft(
  p_draft_id uuid,
  p_expected_version integer,
  p_subject text,
  p_body text,
  p_validation_flags jsonb default '[]'::jsonb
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
  if v_draft.status in ('sending', 'sent', 'delivery_unknown') then
    raise exception 'draft was already sent or is being sent' using errcode = '55000';
  end if;
  if v_draft.version <> p_expected_version then
    raise exception 'draft changed since you opened it' using errcode = '40001';
  end if;
  if jsonb_typeof(coalesce(p_validation_flags, '[]'::jsonb)) <> 'array' then
    raise exception 'validation flags must be an array' using errcode = '22023';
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
     set subject = p_subject, body = p_body, version = version + 1, status = 'pending_approval',
         validation_flags = coalesce(p_validation_flags, '[]'::jsonb), last_error = null
   where id = p_draft_id
  returning * into v_draft;
  return v_draft;
end;
$$;

-- Same contract as before, plus: the lead must be active and have an email.
create or replace function public.approve_email_draft(p_draft_id uuid, p_version integer, p_content_hash text)
returns public.email_approvals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_lead public.leads;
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
  select * into v_lead from public.leads where id = v_draft.lead_id;
  if v_lead.archived_at is not null or coalesce(btrim(v_lead.email), '') = '' then
    raise exception 'the lead is archived or has no email address' using errcode = '55000';
  end if;

  insert into public.email_approvals (workspace_id, draft_id, draft_version, content_hash, recipient, decision, actor_id)
  values (v_draft.workspace_id, v_draft.id, v_draft.version, v_draft.content_hash, v_lead.email, 'approved', (select auth.uid()))
  returning * into v_row;

  update public.email_drafts set status = 'approved' where id = p_draft_id;
  return v_row;
end;
$$;

-- Starts delivery of an approved draft: re-checks the approval binding, moves
-- the draft to `sending` and enqueues exactly one send job. A second click
-- finds the draft already `sending` and is refused.
create function public.request_email_send(p_draft_id uuid, p_version integer, p_content_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_sends_per_hour constant integer := 20;
  v_draft public.email_drafts;
  v_lead public.leads;
  v_approval public.email_approvals;
  v_job uuid;
begin
  select * into v_draft from public.email_drafts where id = p_draft_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_draft.workspace_id, 'sales_operator');
  if v_draft.status not in ('approved', 'failed') then
    raise exception 'only an approved draft can be sent' using errcode = '55000';
  end if;
  if v_draft.version <> p_version or v_draft.content_hash <> p_content_hash then
    raise exception 'draft changed since you reviewed it' using errcode = '40001';
  end if;

  select * into v_approval from public.email_approvals
   where draft_id = v_draft.id order by created_at desc, id desc limit 1;
  select * into v_lead from public.leads where id = v_draft.lead_id;
  if v_approval.id is null
     or v_approval.decision <> 'approved'
     or v_approval.draft_version <> v_draft.version
     or v_approval.content_hash <> v_draft.content_hash then
    raise exception 'this version of the draft is not approved' using errcode = '55000';
  end if;
  if v_lead.archived_at is not null or lower(btrim(coalesce(v_lead.email, ''))) <> lower(btrim(v_approval.recipient)) then
    raise exception 'the recipient changed since approval; approve the draft again' using errcode = '55000';
  end if;
  -- One send per click, and a ceiling per workspace: no bulk sending.
  if not public.hit_rate_limit('email-send:' || v_draft.workspace_id, 3600, c_sends_per_hour) then
    raise exception 'email send limit reached (% per hour)', c_sends_per_hour using errcode = '54000';
  end if;

  insert into public.automation_jobs (workspace_id, type, payload, idempotency_key, lead_id, max_attempts, created_by)
  values (v_draft.workspace_id, 'email.send',
          jsonb_build_object('draftId', v_draft.id, 'version', v_draft.version, 'contentHash', v_draft.content_hash,
                             'approvalId', v_approval.id),
          'email.send:' || v_draft.id || ':' || gen_random_uuid(), v_draft.lead_id, 1, (select auth.uid()))
  returning id into v_job;

  update public.email_drafts set status = 'sending', last_error = null where id = v_draft.id;
  return v_job;
end;
$$;

-- A human settles a send whose outcome is unknown, after checking the mailbox.
create function public.resolve_email_delivery(p_draft_id uuid, p_delivered boolean, p_note text default null)
returns public.email_drafts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  select * into v_draft from public.email_drafts where id = p_draft_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_draft.workspace_id, 'sales_operator');
  if v_draft.status <> 'delivery_unknown' then
    raise exception 'this draft has no unknown delivery to resolve' using errcode = '55000';
  end if;

  if p_delivered then
    update public.email_drafts
       set status = 'sent', sent_at = coalesce(sent_at, now()),
           last_error = 'Delivery confirmed manually' || coalesce(': ' || v_note, '')
     where id = p_draft_id returning * into v_draft;
  else
    update public.email_drafts
       set status = 'failed', last_error = left('Confirmed not delivered' || coalesce(': ' || v_note, ''), 1000)
     where id = p_draft_id returning * into v_draft;
  end if;
  return v_draft;
end;
$$;

revoke execute on function public.edit_email_draft(uuid, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.request_email_send(uuid, integer, text) from public, anon, authenticated;
revoke execute on function public.resolve_email_delivery(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.edit_email_draft(uuid, integer, text, text, jsonb) to authenticated;
grant execute on function public.request_email_send(uuid, integer, text) to authenticated;
grant execute on function public.resolve_email_delivery(uuid, boolean, text) to authenticated;

-- ─── Draft RPCs (worker only) ────────────────────────────────────────────────

-- Saves AI output: a new draft, or a new version of an existing one
-- (regenerate). Regenerating an approved draft revokes the approval.
create function public.save_generated_draft(
  p_workspace_id uuid,
  p_lead_id uuid,
  p_subject text,
  p_body text,
  p_tone text,
  p_validation_flags jsonb,
  p_prompt_version text,
  p_model text,
  p_is_simulated boolean,
  p_draft_id uuid default null,
  p_generation_assessment_id uuid default null,
  p_actor_id uuid default null
)
returns public.email_drafts
language plpgsql
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_recipient text;
begin
  if p_draft_id is null then
    insert into public.email_drafts (
      workspace_id, lead_id, subject, body, tone, validation_flags, generation_assessment_id, prompt_version, model,
      is_simulated, created_by
    )
    values (p_workspace_id, p_lead_id, p_subject, p_body, p_tone, p_validation_flags, p_generation_assessment_id,
            p_prompt_version, p_model, p_is_simulated, p_actor_id)
    returning * into v_draft;
    return v_draft;
  end if;

  select * into v_draft from public.email_drafts
   where id = p_draft_id and workspace_id = p_workspace_id and lead_id = p_lead_id for update;
  if v_draft.id is null then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  if v_draft.status in ('sending', 'sent', 'delivery_unknown') then
    raise exception 'draft was already sent or is being sent' using errcode = '55000';
  end if;
  if v_draft.status = 'approved' then
    select email into v_recipient from public.leads where id = v_draft.lead_id;
    insert into public.email_approvals (workspace_id, draft_id, draft_version, content_hash, recipient, decision, reason, actor_id)
    values (v_draft.workspace_id, v_draft.id, v_draft.version, v_draft.content_hash, v_recipient, 'revoked',
            'Draft regenerated after approval', p_actor_id);
  end if;

  update public.email_drafts
     set subject = p_subject, body = p_body, tone = p_tone, validation_flags = p_validation_flags,
         generation_assessment_id = p_generation_assessment_id, prompt_version = p_prompt_version, model = p_model,
         is_simulated = p_is_simulated, version = version + 1, status = 'pending_approval', last_error = null
   where id = p_draft_id
  returning * into v_draft;
  return v_draft;
end;
$$;

-- Settles a send attempt. Only a draft in `sending` moves; the lead moves to
-- `contacted` when it was still earlier in the pipeline.
create function public.complete_email_send(
  p_draft_id uuid,
  p_provider text,
  p_provider_message_id text,
  p_actor_id uuid default null
)
returns public.email_drafts
language plpgsql
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
  v_stage text;
begin
  update public.email_drafts
     set status = 'sent', sent_at = now(), delivery_provider = p_provider,
         provider_message_id = left(p_provider_message_id, 255), last_error = null
   where id = p_draft_id and status = 'sending'
  returning * into v_draft;
  if v_draft.id is null then
    raise exception 'draft is not being sent' using errcode = '55000';
  end if;

  select pipeline_stage into v_stage from public.leads where id = v_draft.lead_id for update;
  if v_stage in ('new', 'researching', 'qualified') then
    update public.leads set pipeline_stage = 'contacted', last_activity_at = now() where id = v_draft.lead_id;
    insert into public.pipeline_events (workspace_id, lead_id, from_stage, to_stage, actor_id, reason)
    values (v_draft.workspace_id, v_draft.lead_id, v_stage, 'contacted', p_actor_id, 'Approved email sent');
  else
    update public.leads set last_activity_at = now() where id = v_draft.lead_id;
  end if;
  return v_draft;
end;
$$;

-- p_outcome_unknown: the request may have reached the provider (timeout,
-- connection reset, 5xx). Such drafts are never retried automatically.
create function public.fail_email_send(p_draft_id uuid, p_error text, p_outcome_unknown boolean)
returns public.email_drafts
language plpgsql
set search_path = ''
as $$
declare
  v_draft public.email_drafts;
begin
  update public.email_drafts
     set status = case when p_outcome_unknown then 'delivery_unknown' else 'failed' end,
         last_error = left(p_error, 1000)
   where id = p_draft_id and status = 'sending'
  returning * into v_draft;
  return v_draft;
end;
$$;

revoke execute on function public.save_generated_draft(uuid, uuid, text, text, text, jsonb, text, text, boolean, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.complete_email_send(uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.fail_email_send(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.save_generated_draft(uuid, uuid, text, text, text, jsonb, text, text, boolean, uuid, uuid, uuid) to service_role;
grant execute on function public.complete_email_send(uuid, text, text, uuid) to service_role;
grant execute on function public.fail_email_send(uuid, text, boolean) to service_role;

-- ─── 5. Stale jobs: sends are never requeued ─────────────────────────────────

create or replace function public.release_stale_jobs(p_older_than_seconds integer default 600)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_sends integer;
  v_others integer;
begin
  with stale_sends as (
    update public.automation_jobs
       set status = 'needs_review', locked_at = null, locked_by = null, finished_at = now(),
           last_error = 'Worker stopped during an email send; delivery outcome unknown'
     where status = 'running' and type = 'email.send'
       and locked_at < now() - make_interval(secs => p_older_than_seconds)
    returning (payload ->> 'draftId')::uuid as draft_id
  ), drafts as (
    update public.email_drafts d
       set status = 'delivery_unknown', last_error = 'Worker stopped during the send; check the mailbox'
      from stale_sends s
     where d.id = s.draft_id and d.status = 'sending'
    returning 1
  )
  select count(*)::integer into v_sends from stale_sends;

  with released as (
    update public.automation_jobs
       set status = case when attempts >= max_attempts then 'dead' else 'queued' end,
           locked_at = null, locked_by = null,
           last_error = 'Worker stopped before finishing (lock expired)',
           finished_at = case when attempts >= max_attempts then now() end
     where status = 'running' and type <> 'email.send'
       and locked_at < now() - make_interval(secs => p_older_than_seconds)
    returning 1
  )
  select count(*)::integer into v_others from released;

  return v_sends + v_others;
end;
$$;

revoke execute on function public.release_stale_jobs(integer) from public, anon, authenticated;
grant execute on function public.release_stale_jobs(integer) to service_role;

-- ─── Demo clone: copy the new columns ────────────────────────────────────────

create or replace function public.clone_demo_workspace(p_ttl_hours integer default 24)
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
  if p_ttl_hours is null or p_ttl_hours not between 1 and 168 then
    raise exception 'demo ttl must be between 1 and 168 hours' using errcode = '22023';
  end if;
  -- Each clone copies ~1,000 rows: throttle per user here, so calling the RPC
  -- directly (bypassing the app) is limited too.
  if not public.hit_rate_limit('demo-clone:' || v_uid::text, 3600, 20) then
    raise exception 'too many demo resets; try again later' using errcode = '54000';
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
  values (v_ws, 'Demo workspace', 'demo-' || substr(replace(v_ws::text, '-', ''), 1, 16), true, now() + make_interval(hours => p_ttl_hours), v_uid);
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, v_uid, 'owner');

  insert into public.workspace_settings (workspace_id, icp, scoring_version, default_tone, timezone, ai_model_overrides, offering)
  select v_ws, icp, scoring_version, default_tone, timezone, ai_model_overrides, offering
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
    prompt_version, model, is_simulated, provider_message_id, delivery_provider, sent_at, last_error, created_at, updated_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, lead_id), version, subject, body, tone, status,
         public.demo_remap(v_ws, generation_assessment_id), validation_flags, prompt_version, model, is_simulated,
         provider_message_id, delivery_provider, sent_at + v_shift, last_error, created_at + v_shift, updated_at + v_shift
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
