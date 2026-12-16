-- M4: demo hardening.
--
-- 1. Workspace rows carry server-managed flags (is_demo, is_template,
--    demo_expires_at, created_by). The update policy lets admins edit the row,
--    so restrict which columns they can write: otherwise a demo owner could
--    extend their own expiry, clear is_demo to escape cleanup, or flag their
--    workspace as a template.
-- 2. clone_demo_workspace takes the TTL from the app (DEMO_TTL_HOURS) and
--    throttles clones per user inside the database.

revoke update on public.workspaces from authenticated;
grant update (name, slug) on public.workspaces to authenticated;

drop function public.clone_demo_workspace();

create function public.clone_demo_workspace(p_ttl_hours integer default 24)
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

revoke execute on function public.clone_demo_workspace(integer) from public, anon, authenticated;
grant execute on function public.clone_demo_workspace(integer) to authenticated;

-- 3. Same idea for other user-editable rows: recipients may only mark their
--    notifications read; users may only edit their own profile fields.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, timezone) on public.profiles to authenticated;
