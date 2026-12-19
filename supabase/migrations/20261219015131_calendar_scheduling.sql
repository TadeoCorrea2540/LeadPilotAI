-- LeadPilot AI · M15 calendar & scheduling (workflow E).
-- A person picks a free slot and confirms it; request_appointment holds the
-- slot (the exclusion constraint rejects double booking, even concurrent) and
-- queues a calendar.create job. The worker re-checks the calendar, creates the
-- event and records the outcome. An unclear outcome (timeout, 5xx) becomes
-- needs_review: the slot stays held and a person says what happened. Calendar
-- events are never created twice automatically.

-- ─── Statuses and fields ─────────────────────────────────────────────────────

alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('proposed', 'confirmed', 'rescheduled', 'cancelled', 'failed', 'needs_review'));

-- A slot whose event may exist stays taken until someone resolves it.
alter table public.appointments drop constraint appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap exclude using gist (
  workspace_id with =,
  tstzrange(starts_at, ends_at, '[)') with &&
) where (status in ('proposed', 'confirmed', 'rescheduled', 'needs_review'));

alter table public.appointments
  add column last_error text check (char_length(last_error) <= 500),
  add column cancelled_at timestamptz,
  add column cancel_reason text check (char_length(cancel_reason) <= 500);

-- All writes go through the RPCs below (status and provider fields are server-managed).
revoke insert, update, delete on public.appointments from authenticated;
drop policy "appointments: operators insert" on public.appointments;
drop policy "appointments: operators update" on public.appointments;

-- Replaced by request_appointment (holds the slot, then the worker books it).
drop function public.book_appointment(uuid, text, timestamptz, timestamptz, text, text, text);

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create function public.appointment_for_update(p_appointment_id uuid)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.appointments;
begin
  select * into v_row from public.appointments where id = p_appointment_id for update;
  if v_row.id is null then
    raise exception 'appointment not found' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

revoke execute on function public.appointment_for_update(uuid) from public, anon, authenticated;

-- ─── request_appointment ─────────────────────────────────────────────────────

create function public.request_appointment(
  p_lead_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_timezone text,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_demo_per_hour constant integer := 30;
  v_lead public.leads;
  v_demo boolean;
  v_row public.appointments;
  v_job_id uuid;
begin
  select * into v_lead from public.leads where id = p_lead_id;
  if v_lead.id is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_lead.workspace_id, 'sales_operator');

  -- A repeated submit returns the first request.
  select * into v_row from public.appointments
   where workspace_id = v_lead.workspace_id and idempotency_key = p_idempotency_key;
  if v_row.id is not null then
    select j.id into v_job_id from public.automation_jobs j
     where j.workspace_id = v_row.workspace_id and j.idempotency_key = 'calendar.create:' || v_row.id;
    return jsonb_build_object('appointment_id', v_row.id, 'job_id', v_job_id, 'reused', true);
  end if;

  if v_lead.archived_at is not null then
    raise exception 'lead is archived' using errcode = '55000';
  end if;
  if p_starts_at <= now() then
    raise exception 'pick a time in the future' using errcode = '22023';
  end if;
  if p_timezone is null or btrim(p_timezone) = '' then
    raise exception 'time zone is required' using errcode = '22023';
  end if;

  select w.is_demo into v_demo from public.workspaces w where w.id = v_lead.workspace_id;
  if v_demo and not public.hit_rate_limit('demo-meetings:' || v_lead.workspace_id, 3600, c_demo_per_hour) then
    raise exception 'demo meeting limit reached (% per hour)', c_demo_per_hour using errcode = '54000';
  end if;

  -- Bookings in a workspace queue up here, so concurrent requests for overlapping
  -- slots get a clean 23P01 from the exclusion constraint instead of a deadlock.
  perform pg_advisory_xact_lock(hashtextextended('appointments:' || v_lead.workspace_id::text, 0));
  insert into public.appointments (
    workspace_id, lead_id, title, starts_at, ends_at, timezone, status, notes, idempotency_key, created_by
  ) values (
    v_lead.workspace_id, p_lead_id, btrim(p_title), p_starts_at, p_ends_at, p_timezone, 'proposed',
    nullif(btrim(coalesce(p_notes, '')), ''), p_idempotency_key, (select auth.uid())
  )
  returning * into v_row;

  -- Creating a calendar event is not idempotent: one attempt, never retried automatically.
  insert into public.automation_jobs (
    workspace_id, type, payload, idempotency_key, lead_id, max_attempts, created_by
  ) values (
    v_row.workspace_id, 'calendar.create', jsonb_build_object('appointmentId', v_row.id),
    'calendar.create:' || v_row.id, p_lead_id, 1, (select auth.uid())
  )
  returning id into v_job_id;

  return jsonb_build_object('appointment_id', v_row.id, 'job_id', v_job_id, 'reused', false);
end;
$$;

-- ─── reschedule_appointment ──────────────────────────────────────────────────

create function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_timezone text,
  p_request_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := public.appointment_for_update(p_appointment_id);
  v_job_id uuid;
  v_key text := 'calendar.update:' || p_appointment_id || ':' || p_request_key;
begin
  perform public.require_member(v_row.workspace_id, 'sales_operator');

  select j.id into v_job_id from public.automation_jobs j
   where j.workspace_id = v_row.workspace_id and j.idempotency_key = v_key;
  if v_job_id is not null then
    return jsonb_build_object('appointment_id', v_row.id, 'job_id', v_job_id, 'reused', true);
  end if;

  if v_row.status not in ('confirmed', 'rescheduled') then
    raise exception 'only booked meetings can be rescheduled' using errcode = '55000';
  end if;
  if p_starts_at <= now() then
    raise exception 'pick a time in the future' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('appointments:' || v_row.workspace_id::text, 0));
  update public.appointments
     set starts_at = p_starts_at, ends_at = p_ends_at,
         timezone = coalesce(nullif(btrim(p_timezone), ''), timezone),
         status = 'rescheduled', last_error = null
   where id = p_appointment_id
  returning * into v_row;

  -- Moving an event to a given time is idempotent, so this job may retry.
  insert into public.automation_jobs (
    workspace_id, type, payload, idempotency_key, lead_id, max_attempts, created_by
  ) values (
    v_row.workspace_id, 'calendar.update', jsonb_build_object('appointmentId', v_row.id),
    v_key, v_row.lead_id, 4, (select auth.uid())
  )
  returning id into v_job_id;

  insert into public.audit_logs (workspace_id, actor_id, action, entity_type, entity_id, after)
  values (v_row.workspace_id, (select auth.uid()), 'appointment.reschedule', 'appointment', v_row.id,
          jsonb_build_object('starts_at', v_row.starts_at, 'ends_at', v_row.ends_at, 'timezone', v_row.timezone));

  return jsonb_build_object('appointment_id', v_row.id, 'job_id', v_job_id, 'reused', false);
end;
$$;

-- ─── cancel_appointment ──────────────────────────────────────────────────────

create function public.cancel_appointment(p_appointment_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := public.appointment_for_update(p_appointment_id);
  v_job_id uuid;
begin
  perform public.require_member(v_row.workspace_id, 'sales_operator');
  if v_row.status = 'cancelled' then
    return jsonb_build_object('appointment_id', v_row.id, 'job_id', null, 'reused', true);
  end if;
  if v_row.status not in ('confirmed', 'rescheduled') then
    raise exception 'only booked meetings can be cancelled' using errcode = '55000';
  end if;

  update public.appointments
     set status = 'cancelled', cancelled_at = now(),
         cancel_reason = nullif(left(btrim(coalesce(p_reason, '')), 500), ''), last_error = null
   where id = p_appointment_id
  returning * into v_row;

  if v_row.provider_event_id is not null then
    insert into public.automation_jobs (
      workspace_id, type, payload, idempotency_key, lead_id, max_attempts, created_by
    ) values (
      v_row.workspace_id, 'calendar.cancel', jsonb_build_object('appointmentId', v_row.id),
      'calendar.cancel:' || v_row.id, v_row.lead_id, 4, (select auth.uid())
    )
    returning id into v_job_id;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, action, entity_type, entity_id, after)
  values (v_row.workspace_id, (select auth.uid()), 'appointment.cancel', 'appointment', v_row.id,
          jsonb_build_object('reason', v_row.cancel_reason));

  return jsonb_build_object('appointment_id', v_row.id, 'job_id', v_job_id, 'reused', false);
end;
$$;

-- ─── Worker: record what happened ────────────────────────────────────────────

create function public.move_lead_to_meeting(p_row public.appointments)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_stage text;
begin
  select pipeline_stage into v_stage from public.leads where id = p_row.lead_id for update;
  if v_stage not in ('meeting_scheduled', 'won', 'lost') then
    update public.leads set pipeline_stage = 'meeting_scheduled', last_activity_at = now() where id = p_row.lead_id;
    insert into public.pipeline_events (workspace_id, lead_id, from_stage, to_stage, actor_id, reason)
    values (p_row.workspace_id, p_row.lead_id, v_stage, 'meeting_scheduled', p_row.created_by, 'Meeting booked');
  else
    update public.leads set last_activity_at = now() where id = p_row.lead_id;
  end if;
end;
$$;

revoke execute on function public.move_lead_to_meeting(public.appointments) from public, anon, authenticated;

-- p_outcome: confirmed | failed | needs_review (calendar.create), synced (update/cancel; p_error = why not).
create function public.record_appointment_result(
  p_appointment_id uuid,
  p_outcome text,
  p_provider text default null,
  p_provider_event_id text default null,
  p_meeting_url text default null,
  p_error text default null
)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.appointments := public.appointment_for_update(p_appointment_id);
  v_error text := nullif(left(btrim(coalesce(p_error, '')), 500), '');
begin
  if p_outcome = 'synced' then
    update public.appointments set last_error = v_error where id = p_appointment_id returning * into v_row;
    return v_row;
  end if;

  if p_outcome not in ('confirmed', 'failed', 'needs_review') then
    raise exception 'unknown outcome' using errcode = '22023';
  end if;
  if v_row.status <> 'proposed' then
    raise exception 'appointment is not waiting for its event' using errcode = '55000';
  end if;

  update public.appointments
     set status = p_outcome,
         provider = coalesce(p_provider, provider),
         provider_event_id = coalesce(p_provider_event_id, provider_event_id),
         meeting_url = coalesce(p_meeting_url, meeting_url),
         last_error = case when p_outcome = 'confirmed' then null else v_error end
   where id = p_appointment_id
  returning * into v_row;

  if p_outcome = 'confirmed' then
    perform public.move_lead_to_meeting(v_row);
  end if;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id, after)
  values (v_row.workspace_id, v_row.created_by, 'system', 'appointment.' || p_outcome, 'appointment', v_row.id,
          jsonb_build_object('provider', v_row.provider, 'starts_at', v_row.starts_at));
  return v_row;
end;
$$;

-- ─── resolve_appointment (a person, after an unclear outcome) ────────────────

create function public.resolve_appointment(p_appointment_id uuid, p_created boolean, p_note text default null)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := public.appointment_for_update(p_appointment_id);
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  perform public.require_member(v_row.workspace_id, 'sales_operator');
  if v_row.status <> 'needs_review' then
    raise exception 'this meeting has nothing to resolve' using errcode = '55000';
  end if;

  if p_created then
    update public.appointments
       set status = 'confirmed', last_error = left('Event confirmed manually' || coalesce(': ' || v_note, ''), 500)
     where id = p_appointment_id returning * into v_row;
    perform public.move_lead_to_meeting(v_row);
  else
    update public.appointments
       set status = 'failed', last_error = left('Confirmed not created' || coalesce(': ' || v_note, ''), 500)
     where id = p_appointment_id returning * into v_row;
  end if;

  insert into public.audit_logs (workspace_id, actor_id, action, entity_type, entity_id, after)
  values (v_row.workspace_id, (select auth.uid()), 'appointment.resolve', 'appointment', v_row.id,
          jsonb_build_object('created', p_created));
  return v_row;
end;
$$;

-- ─── Privileges ──────────────────────────────────────────────────────────────

revoke execute on function public.request_appointment(uuid, text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
revoke execute on function public.reschedule_appointment(uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;
revoke execute on function public.cancel_appointment(uuid, text) from public, anon, authenticated;
revoke execute on function public.resolve_appointment(uuid, boolean, text) from public, anon, authenticated;
revoke execute on function public.record_appointment_result(uuid, text, text, text, text, text) from public, anon, authenticated;

grant execute on function public.request_appointment(uuid, text, timestamptz, timestamptz, text, text, text) to authenticated;
grant execute on function public.reschedule_appointment(uuid, timestamptz, timestamptz, text, text) to authenticated;
grant execute on function public.cancel_appointment(uuid, text) to authenticated;
grant execute on function public.resolve_appointment(uuid, boolean, text) to authenticated;
grant execute on function public.record_appointment_result(uuid, text, text, text, text, text) to service_role;
-- Internal helpers: the SECURITY DEFINER RPCs above call them as their owner.
grant execute on function public.appointment_for_update(uuid) to service_role;
grant execute on function public.move_lead_to_meeting(public.appointments) to service_role;

-- ─── Demo clones: meetings keep business hours ──────────────────────────────
-- Same as 20261218025604_company_research.sql, except appointments shift by
-- whole days (other rows keep the exact shift).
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
  v_day_shift interval;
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
  v_day_shift := date_trunc('day', now(), 'UTC') - date_trunc('day', v_anchor, 'UTC');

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
  -- Meetings move by whole days so they keep their business hours, and one that
  -- lands on a weekend moves to the Monday (seeded times never collide there).
  select public.demo_remap(v_ws, a.id), v_ws, public.demo_remap(v_ws, a.lead_id), a.title,
         a.starts_at + v_day_shift + n.nudge, a.ends_at + v_day_shift + n.nudge,
         a.timezone, a.status, a.provider, a.provider_event_id, a.meeting_url, a.notes, a.idempotency_key,
         a.created_at + v_shift, a.updated_at + v_shift
    from public.appointments a
   cross join lateral (
     select case extract(isodow from (a.starts_at + v_day_shift) at time zone 'UTC')
              when 6 then interval '2 days' when 7 then interval '1 day' else interval '0' end as nudge
   ) n
   where a.workspace_id = v_tpl;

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

-- ─── Stale locks: a booking cut off mid-create waits for a person ───────────
-- Same as 20261216032515_email_delivery.sql, plus calendar.create: like a send,
-- the event may or may not exist, so the job and the meeting go to needs_review.
create or replace function public.release_stale_jobs(p_older_than_seconds integer default 600)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_sends integer;
  v_bookings integer;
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

  with stale_bookings as (
    update public.automation_jobs
       set status = 'needs_review', locked_at = null, locked_by = null, finished_at = now(),
           last_error = 'Worker stopped while creating a calendar event; outcome unknown'
     where status = 'running' and type = 'calendar.create'
       and locked_at < now() - make_interval(secs => p_older_than_seconds)
    returning (payload ->> 'appointmentId')::uuid as appointment_id
  ), meetings as (
    update public.appointments a
       set status = 'needs_review',
           last_error = 'Booking was interrupted; check the calendar for the event'
      from stale_bookings s
     where a.id = s.appointment_id and a.status = 'proposed'
    returning 1
  )
  select count(*)::integer into v_bookings from stale_bookings;

  with released as (
    update public.automation_jobs
       set status = case when attempts >= max_attempts then 'dead' else 'queued' end,
           locked_at = null, locked_by = null,
           last_error = 'Worker stopped before finishing (lock expired)',
           finished_at = case when attempts >= max_attempts then now() end
     where status = 'running' and type not in ('email.send', 'calendar.create')
       and locked_at < now() - make_interval(secs => p_older_than_seconds)
    returning 1
  )
  select count(*)::integer into v_others from released;

  return v_sends + v_bookings + v_others;
end;
$$;
