-- M16: Gmail ingestion (workflow F) and CSV import.
--
-- Both create leads through one helper (`create_imported_lead`): dedupe by
-- source + external id, then by active email; company by domain or name.
-- Gmail messages are recorded once per workspace and message id, so reading
-- the same message again is a no-op.

-- ─── AI usage: email extraction ─────────────────────────────────────────────
alter table public.ai_usage_events drop constraint ai_usage_events_request_type_check;
alter table public.ai_usage_events add constraint ai_usage_events_request_type_check
  check (request_type in ('qualification', 'research', 'email_draft', 'agent', 'extraction'));

-- ─── Inbound messages ───────────────────────────────────────────────────────
create table public.inbound_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('gmail', 'simulated')),
  message_id text not null check (char_length(message_id) between 1 and 255),
  thread_id text check (char_length(thread_id) <= 255),
  from_email text check (char_length(from_email) <= 320),
  from_name text check (char_length(from_name) <= 200),
  subject text check (char_length(subject) <= 300),
  received_at timestamptz,
  -- created: new lead · duplicate: matched an existing lead · not_a_lead: not a
  -- sales inquiry · failed: could not be used (e.g. no sender address).
  status text not null check (status in ('created', 'duplicate', 'not_a_lead', 'failed')),
  reason text check (char_length(reason) <= 500),
  lead_id uuid,
  correlation_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, provider, message_id),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete set null (lead_id)
);
create index inbound_messages_recent_idx on public.inbound_messages (workspace_id, created_at desc);

alter table public.inbound_messages enable row level security;
create policy "inbound messages: members read" on public.inbound_messages for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
-- Written only by record_inbound_message (service role).
revoke insert, update, delete on public.inbound_messages from anon, authenticated;

-- ─── Shared: create one imported lead ───────────────────────────────────────
-- p_lead: full_name, email, company_name, company_domain, job_title, phone,
-- message, budget, urgency, external_id. Returns {status: created|duplicate,
-- lead_id, matched_by}. Raises 22023 on missing name/email, 54000 at the demo cap.
create function public.create_imported_lead(
  p_ws uuid,
  p_lead jsonb,
  p_source text,
  p_actor uuid default null,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_lead ->> 'email', '')));
  v_name text := btrim(coalesce(p_lead ->> 'full_name', ''));
  v_ext text := nullif(btrim(coalesce(p_lead ->> 'external_id', '')), '');
  v_domain text := nullif(lower(btrim(coalesce(p_lead ->> 'company_domain', ''))), '');
  v_company_name text := nullif(btrim(coalesce(p_lead ->> 'company_name', '')), '');
  v_lead_id uuid;
  v_company_id uuid;
  v_matched text;
begin
  if p_source not in ('gmail', 'csv') then
    raise exception 'source must be gmail or csv' using errcode = '22023';
  end if;
  if v_email = '' or v_name = '' then
    raise exception 'full_name and email are required' using errcode = '22023';
  end if;

  if v_ext is not null then
    select id into v_lead_id from public.leads
     where workspace_id = p_ws and source = p_source and external_source_id = v_ext limit 1;
    if v_lead_id is not null then v_matched := 'external_id'; end if;
  end if;
  if v_lead_id is null then
    select id into v_lead_id from public.leads
     where workspace_id = p_ws and email_normalized = v_email and archived_at is null limit 1;
    if v_lead_id is not null then v_matched := 'email'; end if;
  end if;
  if v_lead_id is not null then
    return jsonb_build_object('status', 'duplicate', 'lead_id', v_lead_id, 'matched_by', v_matched);
  end if;

  if v_domain is not null then
    insert into public.companies (workspace_id, name, domain, website_url)
      values (p_ws, coalesce(v_company_name, v_domain), v_domain, 'https://' || v_domain)
      on conflict (workspace_id, domain) where domain is not null do nothing
      returning id into v_company_id;
    if v_company_id is null then
      select id into v_company_id from public.companies where workspace_id = p_ws and domain = v_domain;
    end if;
  elsif v_company_name is not null then
    select id into v_company_id from public.companies
     where workspace_id = p_ws and domain is null and lower(name) = lower(v_company_name) limit 1;
    if v_company_id is null then
      insert into public.companies (workspace_id, name) values (p_ws, v_company_name)
        returning id into v_company_id;
    end if;
  end if;

  begin
    insert into public.leads (
      workspace_id, company_id, full_name, email, job_title, phone, company_name, source,
      external_source_id, message, budget_text, urgency, owner_id, created_by
    ) values (
      p_ws, v_company_id, v_name, btrim(p_lead ->> 'email'), nullif(btrim(coalesce(p_lead ->> 'job_title', '')), ''),
      nullif(btrim(coalesce(p_lead ->> 'phone', '')), ''), v_company_name, p_source, v_ext,
      nullif(btrim(coalesce(p_lead ->> 'message', '')), ''), nullif(btrim(coalesce(p_lead ->> 'budget', '')), ''),
      coalesce(nullif(p_lead ->> 'urgency', ''), 'unknown'), p_actor, p_actor
    )
    returning id into v_lead_id;
  exception when unique_violation then
    -- Lost a race with another insert of the same email or message.
    select id into v_lead_id from public.leads
     where workspace_id = p_ws
       and ((email_normalized = v_email and archived_at is null)
            or (v_ext is not null and source = p_source and external_source_id = v_ext))
     limit 1;
    return jsonb_build_object('status', 'duplicate', 'lead_id', v_lead_id, 'matched_by', 'concurrent');
  end;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id, after, correlation_id)
  values (p_ws, p_actor, case when p_actor is null then 'system' else 'user' end, 'lead.create', 'lead', v_lead_id,
          jsonb_build_object('source', p_source, 'email_domain', split_part(v_email, '@', 2)), p_correlation_id);
  return jsonb_build_object('status', 'created', 'lead_id', v_lead_id);
end;
$$;

-- ─── Gmail (workflow F): record a message, create its lead ──────────────────
-- p_message: message_id, thread_id, from_email, from_name, subject, received_at.
-- p_lead null ⇒ p_status not_a_lead | failed (with p_reason). A message already
-- recorded for this workspace returns {status: already_processed} and changes nothing.
create function public.record_inbound_message(
  p_workspace_id uuid,
  p_provider text,
  p_message jsonb,
  p_lead jsonb,
  p_status text default 'created',
  p_reason text default null,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_corr uuid := coalesce(p_correlation_id, gen_random_uuid());
  v_id uuid;
  v_existing public.inbound_messages;
  v_result jsonb;
  v_lead_id uuid;
  v_job_id uuid;
  v_qualification text;
begin
  if p_lead is null and p_status not in ('not_a_lead', 'failed') then
    raise exception 'a message without a lead must be not_a_lead or failed' using errcode = '22023';
  end if;

  insert into public.inbound_messages (
    workspace_id, provider, message_id, thread_id, from_email, from_name, subject, received_at,
    status, reason, correlation_id
  ) values (
    p_workspace_id, p_provider, p_message ->> 'message_id', left(p_message ->> 'thread_id', 255),
    left(p_message ->> 'from_email', 320), left(p_message ->> 'from_name', 200), left(p_message ->> 'subject', 300),
    (p_message ->> 'received_at')::timestamptz,
    case when p_lead is null then p_status else 'created' end,
    left(nullif(btrim(coalesce(p_reason, '')), ''), 500), v_corr
  )
  on conflict (workspace_id, provider, message_id) do nothing
  returning id into v_id;

  if v_id is null then
    select * into v_existing from public.inbound_messages
     where workspace_id = p_workspace_id and provider = p_provider and message_id = p_message ->> 'message_id';
    return jsonb_build_object('status', 'already_processed', 'lead_id', v_existing.lead_id,
                              'previous_status', v_existing.status);
  end if;
  if p_lead is null then
    return jsonb_build_object('status', p_status);
  end if;

  v_result := public.create_imported_lead(
    p_workspace_id, p_lead || jsonb_build_object('external_id', p_message ->> 'message_id'), 'gmail', null, v_corr
  );
  v_lead_id := (v_result ->> 'lead_id')::uuid;

  if v_result ->> 'status' = 'created' then
    v_qualification := 'queued';
    begin
      insert into public.automation_jobs (
        workspace_id, type, payload, idempotency_key, lead_id, max_attempts, correlation_id
      ) values (
        p_workspace_id, 'lead.qualify', jsonb_build_object('leadId', v_lead_id, 'trigger', 'gmail'),
        'lead.qualify:' || v_lead_id || ':ingest', v_lead_id, 5, v_corr
      )
      returning id into v_job_id;
    exception when sqlstate '54000' then
      v_qualification := 'skipped_quota';
    end;
    update public.inbound_messages set lead_id = v_lead_id where id = v_id;
  else
    update public.inbound_messages
       set status = 'duplicate', lead_id = v_lead_id,
           reason = 'Matched an existing lead by ' || replace(v_result ->> 'matched_by', '_', ' ')
     where id = v_id;
  end if;

  return v_result || jsonb_build_object('qualification', v_qualification, 'qualification_job_id', v_job_id);
end;
$$;

-- ─── CSV import ─────────────────────────────────────────────────────────────
-- Rows were validated by the app; each is checked again here. One audit entry
-- per lead plus one for the import. Importing the same file again finds every
-- row as a duplicate (by email), so it creates nothing.
create function public.import_csv_leads(p_workspace_id uuid, p_rows jsonb, p_file_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_max_rows constant integer := 500;
  v_uid uuid := (select auth.uid());
  v_row jsonb;
  v_res jsonb;
  v_results jsonb := '[]'::jsonb;
  v_created integer := 0;
  v_duplicates integer := 0;
  v_skipped integer := 0;
begin
  perform public.require_member(p_workspace_id, 'sales_operator');
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'no rows to import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > c_max_rows then
    raise exception 'import at most % rows at a time', c_max_rows using errcode = '22023';
  end if;
  if exists (select 1 from public.workspaces where id = p_workspace_id and is_demo)
     and not public.hit_rate_limit('demo-csv:' || p_workspace_id::text, 3600, 10) then
    raise exception 'demo import limit reached' using errcode = '54000';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    begin
      v_res := public.create_imported_lead(p_workspace_id, v_row - 'external_id', 'csv', v_uid);
    exception
      when sqlstate '54000' then
        v_res := jsonb_build_object('status', 'skipped', 'reason', 'Demo workspaces are limited to 200 leads.');
      when sqlstate '22023' or sqlstate '23514' then
        v_res := jsonb_build_object('status', 'skipped', 'reason', 'Row is not a valid lead.');
    end;
    case v_res ->> 'status'
      when 'created' then v_created := v_created + 1;
      when 'duplicate' then v_duplicates := v_duplicates + 1;
      else v_skipped := v_skipped + 1;
    end case;
    v_results := v_results || jsonb_build_array(
      jsonb_build_object('row', v_row -> 'row') || (v_res - 'matched_by')
    );
  end loop;

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, after)
  values (p_workspace_id, v_uid, 'user', 'lead.import', 'workspace',
          jsonb_build_object('file_name', left(p_file_name, 200), 'rows', jsonb_array_length(p_rows),
                             'created', v_created, 'duplicates', v_duplicates, 'skipped', v_skipped));

  return jsonb_build_object('created', v_created, 'duplicates', v_duplicates, 'skipped', v_skipped,
                            'results', v_results);
end;
$$;

-- ─── Privileges ──────────────────────────────────────────────────────────────
revoke execute on function public.create_imported_lead(uuid, jsonb, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.record_inbound_message(uuid, text, jsonb, jsonb, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.import_csv_leads(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_imported_lead(uuid, jsonb, text, uuid, uuid) to service_role;
grant execute on function public.record_inbound_message(uuid, text, jsonb, jsonb, text, text, uuid) to service_role;
grant execute on function public.import_csv_leads(uuid, jsonb, text) to authenticated;
