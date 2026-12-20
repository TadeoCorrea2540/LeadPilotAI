-- M18: retries, failure states, recovery (workflow G), pruning and rate limits.

-- ─── Job review state ───────────────────────────────────────────────────────
-- A failed job stays visible in the recovery queue until a person retries or
-- dismisses it (reviewed_at), or workflow G has looked at it (recovery_checked_at).
alter table public.automation_jobs
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users (id) on delete set null,
  add column recovery_checked_at timestamptz,
  add column auto_retries integer not null default 0 check (auto_retries between 0 and 1),
  add column manual_retries integer not null default 0 check (manual_retries between 0 and 5);

create index automation_jobs_attention_idx on public.automation_jobs (workspace_id, finished_at desc)
  where status in ('failed', 'dead', 'needs_review') and reviewed_at is null;

-- Members may enqueue only the job types the app inserts on their behalf; every
-- other type (sends, bookings, CRM syncs, tests, recovery) is queued by a
-- SECURITY DEFINER function that validates it, or by the server.
drop policy "jobs: operators enqueue" on public.automation_jobs;
create policy "jobs: operators enqueue" on public.automation_jobs for insert to authenticated
  with check (
    public.is_member(workspace_id, 'sales_operator')
    and status = 'queued' and attempts = 0 and locked_at is null
    and created_by = (select auth.uid())
    and type in ('lead.qualify', 'ai.email_draft', 'gmail.ingest')
  );

-- Job types whose handlers are idempotent: safe to run again after a failure.
-- Kept in step with SAFE_TO_RETRY_JOB_TYPES (src/lib/jobs/retry-policy.ts).
-- email.send and calendar.create are never here: their outcome may be unknown,
-- and a person resolves them (delivery_unknown / needs_review).
create function public.job_is_safe_to_retry(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_type in (
    'lead.qualify', 'ai.email_draft', 'crm.sync',
    'calendar.update', 'calendar.cancel', 'gmail.ingest'
  );
$$;

-- ─── Safe manual retry (sales operators) ────────────────────────────────────
create function public.retry_job(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.automation_jobs;
begin
  select * into v_job from public.automation_jobs where id = p_job_id for update;
  if not found then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_job.workspace_id, 'sales_operator');

  if v_job.status not in ('failed', 'dead') then
    raise exception 'only failed jobs can be retried' using errcode = '22023';
  end if;
  if not public.job_is_safe_to_retry(v_job.type) then
    raise exception 'this job may have reached an external service; resolve it instead of retrying'
      using errcode = '22023';
  end if;
  if v_job.manual_retries >= 5 then
    raise exception 'this job was retried too many times' using errcode = '22023';
  end if;
  if not public.hit_rate_limit('job-retry:' || v_job.workspace_id::text, 3600, 60) then
    raise exception 'too many retries; try again later' using errcode = '54000';
  end if;

  update public.automation_jobs
     set status = 'queued', attempts = 0, next_run_at = now(), finished_at = null,
         locked_at = null, locked_by = null,
         manual_retries = manual_retries + 1,
         reviewed_at = now(), reviewed_by = (select auth.uid())
   where id = v_job.id;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id,
                                 before, after, correlation_id)
  values (v_job.workspace_id, (select auth.uid()), 'user', 'job.retry_requested', 'job', v_job.id,
          jsonb_build_object('status', v_job.status, 'attempts', v_job.attempts),
          jsonb_build_object('type', v_job.type, 'status', 'queued'),
          v_job.correlation_id);

  return jsonb_build_object('job_id', v_job.id);
end;
$$;

-- ─── Dismiss: a person has looked at it and handled it elsewhere ─────────────
create function public.dismiss_job(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.automation_jobs;
begin
  select * into v_job from public.automation_jobs where id = p_job_id for update;
  if not found then
    raise exception 'job not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_job.workspace_id, 'sales_operator');
  if v_job.status not in ('failed', 'dead', 'needs_review') then
    raise exception 'only failed or held jobs can be dismissed' using errcode = '22023';
  end if;
  if v_job.reviewed_at is not null then
    return;
  end if;

  update public.automation_jobs
     set reviewed_at = now(), reviewed_by = (select auth.uid())
   where id = v_job.id;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id,
                                 after, correlation_id)
  values (v_job.workspace_id, (select auth.uid()), 'user', 'job.dismissed', 'job', v_job.id,
          jsonb_build_object('type', v_job.type, 'status', v_job.status),
          v_job.correlation_id);
end;
$$;

-- ─── Workflow G: one recovery pass over a workspace's new failures ───────────
-- Each failed job is looked at once. A job that ran out of retries on transient
-- errors ('dead') and is safe to repeat is queued once more, 15 minutes later;
-- everything else (permanent failures, unsafe types, held outcomes) is left
-- for a person. Returns what was done, for the run record.
create function public.recover_failed_jobs(p_workspace_id uuid, p_limit integer default 50)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_job record;
  v_retried jsonb := '[]'::jsonb;
  v_for_person jsonb := '[]'::jsonb;
begin
  for v_job in
    select id, type, status, lead_id, auto_retries, last_error
      from public.automation_jobs
     where workspace_id = p_workspace_id
       and status in ('failed', 'dead', 'needs_review')
       and recovery_checked_at is null
       and reviewed_at is null
       and type <> 'recovery.sweep'
     order by finished_at nulls last
     limit least(greatest(p_limit, 1), 200)
     for update skip locked
  loop
    if v_job.status = 'dead' and v_job.auto_retries = 0
       and public.job_is_safe_to_retry(v_job.type) then
      update public.automation_jobs
         set status = 'queued', attempts = 0, next_run_at = now() + interval '15 minutes',
             finished_at = null, locked_at = null, locked_by = null,
             auto_retries = 1, recovery_checked_at = now()
       where id = v_job.id;
      v_retried := v_retried || jsonb_build_object('job_id', v_job.id, 'type', v_job.type,
                                                   'lead_id', v_job.lead_id);
    else
      update public.automation_jobs set recovery_checked_at = now() where id = v_job.id;
      v_for_person := v_for_person || jsonb_build_object(
        'job_id', v_job.id, 'type', v_job.type, 'status', v_job.status, 'lead_id', v_job.lead_id,
        'error', left(coalesce(v_job.last_error, ''), 200));
    end if;
  end loop;

  return jsonb_build_object('retried', v_retried, 'for_person', v_for_person);
end;
$$;

-- ─── Pruning (cleanup cron) ─────────────────────────────────────────────────
-- Webhook receipts only matter inside the signature window (5 minutes): a
-- replay older than that is rejected by its timestamp. 30 days keeps them for
-- support questions. Rate-limit windows are at most an hour.
create function public.prune_operational_data(
  p_receipts_older_than interval default interval '30 days',
  p_buckets_older_than interval default interval '2 days'
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_receipts integer;
  v_buckets integer;
begin
  if p_receipts_older_than < interval '1 day' then
    raise exception 'receipts must be kept at least a day' using errcode = '22023';
  end if;
  delete from public.webhook_receipts where received_at < now() - p_receipts_older_than;
  get diagnostics v_receipts = row_count;
  delete from public.rate_limit_buckets where window_start < now() - p_buckets_older_than;
  get diagnostics v_buckets = row_count;
  return jsonb_build_object('webhook_receipts', v_receipts, 'rate_limit_buckets', v_buckets);
end;
$$;

-- ─── AI run limits: demo workspaces 30/hour, every other workspace 300/hour ──
create or replace function public.enforce_demo_ai_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_demo_ai_runs_per_hour constant integer := 30;
  c_ai_runs_per_hour constant integer := 300;
  v_demo boolean;
begin
  if new.type like 'ai.%' or new.type = 'lead.qualify' then
    select w.is_demo into v_demo from public.workspaces w where w.id = new.workspace_id;
    if coalesce(v_demo, false) then
      if not public.hit_rate_limit('demo-ai:' || new.workspace_id, 3600, c_demo_ai_runs_per_hour) then
        raise exception 'demo AI run limit reached (% per hour)', c_demo_ai_runs_per_hour
          using errcode = '54000';
      end if;
    elsif not public.hit_rate_limit('ai-runs:' || new.workspace_id, 3600, c_ai_runs_per_hour) then
      raise exception 'AI run limit reached (% per hour)', c_ai_runs_per_hour using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.job_is_safe_to_retry(text) from public, anon;
revoke execute on function public.retry_job(uuid) from public, anon, authenticated;
revoke execute on function public.dismiss_job(uuid) from public, anon, authenticated;
revoke execute on function public.recover_failed_jobs(uuid, integer) from public, anon, authenticated;
revoke execute on function public.prune_operational_data(interval, interval) from public, anon, authenticated;
grant execute on function public.job_is_safe_to_retry(text) to authenticated, service_role;
grant execute on function public.retry_job(uuid) to authenticated;
grant execute on function public.dismiss_job(uuid) to authenticated;
grant execute on function public.recover_failed_jobs(uuid, integer) to service_role;
grant execute on function public.prune_operational_data(interval, interval) to service_role;
