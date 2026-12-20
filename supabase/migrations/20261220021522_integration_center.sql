-- M17: integration center.
--
-- Integration rows hold only test results (status, last test, sanitized
-- error, a non-secret account label). Until now admins could write them
-- directly, so a row could claim "connected" without any test. Now only the
-- worker (service role) writes them, after a real connection test; admins
-- request a test through request_integration_test.

drop policy "integrations: admins insert" on public.integrations;
drop policy "integrations: admins update" on public.integrations;
revoke insert, update, delete on public.integrations from anon, authenticated;

-- Connection tests are queued only through request_integration_test (admins).
drop policy "jobs: operators enqueue" on public.automation_jobs;
create policy "jobs: operators enqueue" on public.automation_jobs for insert to authenticated
  with check (
    public.is_member(workspace_id, 'sales_operator')
    and status = 'queued' and attempts = 0 and locked_at is null
    and created_by = (select auth.uid())
    and type not in ('email.send', 'integration.test')
  );

-- ─── Request a connection test (admins) ─────────────────────────────────────
-- Reuses a test of the same provider that is still queued or running.
create function public.request_integration_test(p_workspace_id uuid, p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job uuid;
begin
  perform public.require_member(p_workspace_id, 'admin');
  if p_provider not in ('anthropic', 'gmail', 'google_calendar', 'hubspot', 'n8n') then
    raise exception 'unknown integration' using errcode = '22023';
  end if;

  select id into v_job from public.automation_jobs
   where workspace_id = p_workspace_id and type = 'integration.test'
     and payload ->> 'provider' = p_provider and status in ('queued', 'running')
   limit 1;
  if v_job is not null then
    return jsonb_build_object('job_id', v_job, 'reused', true);
  end if;

  if not public.hit_rate_limit('integration-test:' || p_workspace_id::text, 3600, 30) then
    raise exception 'too many connection tests; try again later' using errcode = '54000';
  end if;

  insert into public.automation_jobs (
    workspace_id, type, payload, idempotency_key, max_attempts, created_by, correlation_id
  ) values (
    p_workspace_id, 'integration.test', jsonb_build_object('provider', p_provider),
    'integration.test:' || p_provider || ':' || gen_random_uuid(), 1, v_uid, gen_random_uuid()
  )
  returning id into v_job;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, after)
  values (p_workspace_id, v_uid, 'user', 'integration.test_requested', 'integration',
          jsonb_build_object('provider', p_provider));
  return jsonb_build_object('job_id', v_job, 'reused', false);
end;
$$;

-- ─── Record a test result (worker) ──────────────────────────────────────────
-- Demo workspaces always record status demo (never connected). A live test
-- records connected or error with its sanitized message.
create function public.record_integration_test(
  p_workspace_id uuid,
  p_provider text,
  p_demo boolean,
  p_ok boolean,
  p_message text,
  p_account_label text default null
)
returns public.integrations
language plpgsql
set search_path = ''
as $$
declare
  v_row public.integrations;
  v_mode text := case when p_demo then 'demo' else 'live' end;
  v_status text := case when p_demo then 'demo' when p_ok then 'connected' else 'error' end;
  v_error text := case when p_ok then null else left(nullif(btrim(coalesce(p_message, '')), ''), 500) end;
begin
  insert into public.integrations (workspace_id, provider, mode, status, account_label, last_test_at, last_error)
  values (p_workspace_id, p_provider, v_mode, v_status, left(p_account_label, 200), now(), v_error)
  on conflict (workspace_id, provider) do update
    set mode = excluded.mode,
        status = excluded.status,
        account_label = coalesce(excluded.account_label, public.integrations.account_label),
        last_test_at = excluded.last_test_at,
        last_error = excluded.last_error
  returning * into v_row;

  insert into public.audit_logs (workspace_id, actor_type, action, entity_type, entity_id, after)
  values (p_workspace_id, 'system', 'integration.tested', 'integration', v_row.id,
          jsonb_build_object('provider', p_provider, 'status', v_status));
  return v_row;
end;
$$;

revoke execute on function public.request_integration_test(uuid, text) from public, anon, authenticated;
revoke execute on function public.record_integration_test(uuid, text, boolean, boolean, text, text) from public, anon, authenticated;
grant execute on function public.request_integration_test(uuid, text) to authenticated;
grant execute on function public.record_integration_test(uuid, text, boolean, boolean, text, text) to service_role;
