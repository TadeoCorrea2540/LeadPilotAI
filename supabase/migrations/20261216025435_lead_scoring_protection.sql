-- M5: scoring and pipeline columns are written only by SQL functions.
--
-- Before this migration a sales operator could PATCH leads.ai_score or
-- qualification directly, or insert a lead_assessments row with any numbers,
-- bypassing record_assessment's checks (total = sum of category scores). Now:
--   * users may insert/update only contact and content columns of leads;
--   * lead_assessments and pipeline_events are written only by functions;
--   * the functions that write them run as SECURITY DEFINER and check
--     membership themselves (require_member) — or, for record_assessment,
--     accept the service role (the job worker) acting for a given user.

create function public.is_service_role()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'role', '') = 'service_role';
$$;

-- ─── Column privileges ───────────────────────────────────────────────────────

revoke insert, update on public.leads from authenticated;
grant insert (
  workspace_id, company_id, full_name, email, job_title, phone, company_name, source,
  external_source_id, message, budget_text, urgency, owner_id, created_by, received_at
) on public.leads to authenticated;
grant update (
  company_id, full_name, email, job_title, phone, company_name, message, budget_text, urgency,
  owner_id, archived_at, last_activity_at
) on public.leads to authenticated;

revoke insert on public.lead_assessments from authenticated;
drop policy "assessments: operators insert ai, admins override" on public.lead_assessments;

revoke insert on public.pipeline_events from authenticated;
drop policy "pipeline events: operators insert own" on public.pipeline_events;

-- ─── Writers become SECURITY DEFINER (they already call require_member) ──────

alter function public.move_lead_stage(uuid, text, text) security definer;
alter function public.override_assessment(uuid, integer, text) security definer;
alter function public.book_appointment(uuid, text, timestamptz, timestamptz, text, text, text) security definer;

drop function public.record_assessment(uuid, jsonb, integer, boolean, text, text, jsonb, jsonb, jsonb, text, text, text, text, boolean);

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
  p_is_simulated boolean,
  p_actor_id uuid default null
)
returns public.lead_assessments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_weights constant jsonb := '{"profile_fit": 30, "purchase_intent": 25, "business_need": 20, "budget_alignment": 15, "authority": 10}'::jsonb;
  v_key text;
  v_score integer;
  v_sum integer := 0;
  v_row public.lead_assessments;
  v_actor uuid;
begin
  select workspace_id into v_ws from public.leads where id = p_lead_id;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  -- Members need sales_operator; the job worker (service role) acts on behalf of
  -- the user who requested the run, passed as p_actor_id.
  if public.is_service_role() then
    v_actor := p_actor_id;
  else
    perform public.require_member(v_ws, 'sales_operator');
    v_actor := (select auth.uid());
  end if;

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
    p_model, p_provider, coalesce(p_is_simulated, false), v_actor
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

revoke execute on function public.is_service_role() from public, anon, authenticated;
grant execute on function public.is_service_role() to authenticated, service_role;
revoke execute on function public.record_assessment(uuid, jsonb, integer, boolean, text, text, jsonb, jsonb, jsonb, text, text, text, text, boolean, uuid) from public, anon;
grant execute on function public.record_assessment(uuid, jsonb, integer, boolean, text, text, jsonb, jsonb, jsonb, text, text, text, text, boolean, uuid) to authenticated, service_role;

-- ─── Job worker helpers (service role only) ──────────────────────────────────

-- Claims one specific queued job (the inline driver runs the job it just
-- enqueued); returns no row if another worker took it or it is not due.
create function public.claim_job(p_job_id uuid, p_worker text)
returns setof public.automation_jobs
language sql
set search_path = ''
as $$
  update public.automation_jobs j
     set status = 'running', attempts = j.attempts + 1, locked_at = now(), locked_by = p_worker
   where j.id = (
     select q.id from public.automation_jobs q
      where q.id = p_job_id and q.status = 'queued' and q.next_run_at <= now()
      for update skip locked
   )
  returning j.*;
$$;

-- A worker that died mid-job leaves it 'running'. Requeue those (the attempt
-- still counts) so the retry budget, not a crash, decides when a job is dead.
create function public.release_stale_jobs(p_older_than_seconds integer default 600)
returns integer
language sql
set search_path = ''
as $$
  with released as (
    update public.automation_jobs
       set status = case when attempts >= max_attempts then 'dead' else 'queued' end,
           locked_at = null, locked_by = null,
           last_error = 'Worker stopped before finishing (lock expired)',
           finished_at = case when attempts >= max_attempts then now() end
     where status = 'running'
       and locked_at < now() - make_interval(secs => p_older_than_seconds)
    returning 1
  )
  select count(*)::integer from released;
$$;

-- Marks a lead for human review without an assessment (AI output unusable,
-- retries exhausted). Never touches the score of a previous assessment.
create function public.flag_lead_for_review(p_lead_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.leads
     set qualification = 'needs_review', last_activity_at = now()
   where id = p_lead_id and archived_at is null;
$$;

revoke execute on function public.claim_job(uuid, text) from public, anon, authenticated;
revoke execute on function public.release_stale_jobs(integer) from public, anon, authenticated;
revoke execute on function public.flag_lead_for_review(uuid) from public, anon, authenticated;
grant execute on function public.claim_job(uuid, text) to service_role;
grant execute on function public.release_stale_jobs(integer) to service_role;
grant execute on function public.flag_lead_for_review(uuid) to service_role;

-- ─── Demo workspace quotas (enforced here so direct API calls can't skip them) ─

create function public.enforce_demo_lead_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_leads constant integer := 200;
begin
  if exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.is_demo)
     and (select count(*) from public.leads l where l.workspace_id = new.workspace_id) >= c_max_leads then
    raise exception 'demo workspaces are limited to % leads', c_max_leads using errcode = '54000';
  end if;
  return new;
end;
$$;

create trigger leads_demo_quota before insert on public.leads
  for each row execute function public.enforce_demo_lead_quota();

create function public.enforce_demo_ai_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_ai_runs_per_hour constant integer := 30;
begin
  if new.type like 'ai.%' or new.type = 'lead.qualify' then
    if exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.is_demo)
       and not public.hit_rate_limit('demo-ai:' || new.workspace_id, 3600, c_ai_runs_per_hour) then
      raise exception 'demo AI run limit reached (% per hour)', c_ai_runs_per_hour using errcode = '54000';
    end if;
  end if;
  return new;
end;
$$;

create trigger automation_jobs_demo_quota before insert on public.automation_jobs
  for each row execute function public.enforce_demo_ai_quota();

revoke execute on function public.enforce_demo_lead_quota() from public, anon;
revoke execute on function public.enforce_demo_ai_quota() from public, anon;
grant execute on function public.enforce_demo_lead_quota() to authenticated, service_role;
grant execute on function public.enforce_demo_ai_quota() to authenticated, service_role;
