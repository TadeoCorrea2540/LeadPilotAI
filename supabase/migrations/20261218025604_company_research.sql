-- LeadPilot AI · M11 company research.
--
-- company_research: one append-only row per research run (findings, skipped
-- pages with reasons, model, prompt version). research_sources rows link to the
-- run that fetched them. Both are written only by the job worker through
-- record_company_research (service role): users can no longer insert sources,
-- so nothing a member types can pose as a fetched page.

create table public.company_research (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null,
  status text not null check (status in ('completed', 'failed')),
  findings jsonb check (findings is null or jsonb_typeof(findings) = 'object'),
  skipped jsonb not null default '[]'::jsonb check (jsonb_typeof(skipped) = 'array'),
  pages_used integer not null default 0 check (pages_used between 0 and 10),
  error text check (char_length(error) <= 500),
  prompt_version text check (char_length(prompt_version) <= 50),
  model text check (char_length(model) <= 100),
  provider text check (char_length(provider) <= 50),
  is_simulated boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade,
  check (status = 'failed' or findings is not null)
);

create index company_research_company_idx on public.company_research (workspace_id, company_id, created_at desc);

alter table public.company_research enable row level security;

-- Append-only: members read; no insert/update/delete policies.
create policy "company research: members read" on public.company_research for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));

revoke insert, update, delete, truncate on public.company_research from authenticated;
grant select on public.company_research to authenticated;
grant all on public.company_research to service_role;

alter table public.research_sources add column research_id uuid;
alter table public.research_sources
  add constraint research_sources_research_fkey foreign key (workspace_id, research_id)
  references public.company_research (workspace_id, id) on delete set null (research_id);
create index research_sources_research_idx on public.research_sources (workspace_id, research_id);

-- Sources come only from research runs.
drop policy "research: operators insert" on public.research_sources;
revoke insert, update, delete, truncate on public.research_sources from authenticated;

-- ─── record_company_research ─────────────────────────────────────────────────
-- Stores one run, its sources, and fills company fields that are still empty
-- (research never overwrites what a person entered). One transaction.

create function public.record_company_research(
  p_workspace_id uuid,
  p_company_id uuid,
  p_status text,
  p_findings jsonb,
  p_skipped jsonb,
  p_sources jsonb,
  p_prompt_version text,
  p_model text,
  p_provider text,
  p_is_simulated boolean,
  p_error text default null,
  p_actor_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_src jsonb;
  v_sources jsonb := coalesce(p_sources, '[]'::jsonb);
begin
  perform 1 from public.companies
    where workspace_id = p_workspace_id and id = p_company_id
    for update;
  if not found then
    raise exception 'company not found in this workspace' using errcode = 'P0002';
  end if;
  if jsonb_typeof(v_sources) <> 'array' or jsonb_array_length(v_sources) > 10 then
    raise exception 'sources must be an array of at most 10 pages' using errcode = '22023';
  end if;
  if p_status = 'completed' and jsonb_array_length(v_sources) = 0 then
    raise exception 'a completed run needs at least one source' using errcode = '22023';
  end if;

  insert into public.company_research (
    workspace_id, company_id, status, findings, skipped, pages_used, error, prompt_version, model, provider,
    is_simulated, created_by
  ) values (
    p_workspace_id, p_company_id, p_status, p_findings, coalesce(p_skipped, '[]'::jsonb),
    jsonb_array_length(v_sources), left(p_error, 500), p_prompt_version, nullif(p_model, ''), nullif(p_provider, ''),
    coalesce(p_is_simulated, false), p_actor_id
  )
  returning id into v_id;

  for v_src in select value from jsonb_array_elements(v_sources) loop
    insert into public.research_sources (
      workspace_id, company_id, research_id, url, title, excerpt, content_hash, retrieved_at, is_simulated
    ) values (
      p_workspace_id, p_company_id, v_id, v_src->>'url', left(nullif(v_src->>'title', ''), 500),
      left(v_src->>'excerpt', 4000), v_src->>'content_hash', (v_src->>'retrieved_at')::timestamptz,
      coalesce((v_src->>'is_simulated')::boolean, p_is_simulated, false)
    );
  end loop;

  if p_status = 'completed' then
    update public.companies set
      description = coalesce(description, left(nullif(btrim(p_findings->>'summary'), ''), 4000)),
      industry = coalesce(industry, left(nullif(btrim(p_findings #>> '{industry,value}'), ''), 120)),
      location = coalesce(location, left(nullif(btrim(p_findings #>> '{location,value}'), ''), 200)),
      enriched_at = now()
    where workspace_id = p_workspace_id and id = p_company_id;
  end if;

  return v_id;
end;
$$;

revoke execute on function public.record_company_research(uuid, uuid, text, jsonb, jsonb, jsonb, text, text, text, boolean, text, uuid)
  from public, anon, authenticated;
grant execute on function public.record_company_research(uuid, uuid, text, jsonb, jsonb, jsonb, text, text, text, boolean, text, uuid)
  to service_role;

-- ─── Demo clone copies research runs and links sources to them ───────────────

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

  insert into public.company_research (
    id, workspace_id, company_id, status, findings, skipped, pages_used, error, prompt_version, model, provider,
    is_simulated, created_at
  )
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, company_id), status, findings, skipped, pages_used,
         error, prompt_version, model, provider, is_simulated, created_at + v_shift
    from public.company_research where workspace_id = v_tpl;

  insert into public.research_sources (id, workspace_id, company_id, research_id, url, title, excerpt, content_hash, retrieved_at, is_simulated, created_at)
  select public.demo_remap(v_ws, id), v_ws, public.demo_remap(v_ws, company_id), public.demo_remap(v_ws, research_id),
         url, title, excerpt, content_hash, retrieved_at + v_shift, is_simulated, created_at + v_shift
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
