-- M13: signed lead webhooks and n8n callbacks.
--
-- webhook_receipts (service role only, see operations migration) now remembers
-- what each delivery produced, so a repeated delivery with the same
-- idempotency key gets the original answer instead of a second lead.

alter table public.webhook_receipts
  add column request_hash text check (request_hash ~ '^[0-9a-f]{64}$'),
  add column lead_id uuid,
  add column result jsonb check (
    result is null or (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 4000)
  ),
  add column processed_at timestamptz,
  add constraint webhook_receipts_lead_fk foreign key (workspace_id, lead_id)
    references public.leads (workspace_id, id) on delete set null (lead_id);

create index webhook_receipts_lead_idx on public.webhook_receipts (workspace_id, lead_id)
  where lead_id is not null;

-- ─── Lead ingestion (workflow A) ─────────────────────────────────────────────
-- Called by /api/webhooks/leads after the signature, the payload and the
-- receipt are checked. One transaction: duplicate check (external id from the
-- same source, then email), company by domain or name, the lead, its
-- qualification job, an audit row, and the receipt's stored result.
-- A concurrent insert of the same email or external id loses to the unique
-- indexes and is reported as a duplicate.

create function public.ingest_webhook_lead(
  p_receipt_id uuid,
  p_lead jsonb,
  p_correlation_id uuid default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_receipt public.webhook_receipts;
  v_ws uuid;
  v_lead_id uuid;
  v_company_id uuid;
  v_job_id uuid;
  v_matched text;
  v_qualification text := 'queued';
  v_result jsonb;
  v_email text := lower(btrim(p_lead ->> 'email'));
  v_ext text := nullif(btrim(coalesce(p_lead ->> 'external_id', '')), '');
  v_source text := coalesce(p_lead ->> 'source', 'webhook');
  v_domain text := nullif(p_lead ->> 'company_domain', '');
  v_company_name text := nullif(p_lead ->> 'company_name', '');
begin
  select * into v_receipt from public.webhook_receipts where id = p_receipt_id for update;
  if not found or v_receipt.workspace_id is null or v_receipt.source <> 'lead_webhook' then
    raise exception 'receipt not found' using errcode = 'P0002';
  end if;
  if v_receipt.status <> 'accepted' then
    return v_receipt.result;
  end if;
  v_ws := v_receipt.workspace_id;
  if v_source not in ('webhook', 'form') then
    raise exception 'source must be webhook or form' using errcode = '22023';
  end if;
  if coalesce(v_email, '') = '' or coalesce(p_lead ->> 'full_name', '') = '' then
    raise exception 'full_name and email are required' using errcode = '22023';
  end if;

  if v_ext is not null then
    select id into v_lead_id from public.leads
      where workspace_id = v_ws and source = v_source and external_source_id = v_ext
      limit 1;
    if v_lead_id is not null then v_matched := 'external_id'; end if;
  end if;
  if v_lead_id is null then
    select id into v_lead_id from public.leads
      where workspace_id = v_ws and email_normalized = v_email and archived_at is null
      limit 1;
    if v_lead_id is not null then v_matched := 'email'; end if;
  end if;

  if v_lead_id is null then
    if v_domain is not null then
      insert into public.companies (workspace_id, name, domain, website_url)
        values (v_ws, coalesce(v_company_name, v_domain), v_domain, 'https://' || v_domain)
        on conflict (workspace_id, domain) where domain is not null do nothing
        returning id into v_company_id;
      if v_company_id is null then
        select id into v_company_id from public.companies
          where workspace_id = v_ws and domain = v_domain;
      end if;
    elsif v_company_name is not null then
      select id into v_company_id from public.companies
        where workspace_id = v_ws and domain is null and lower(name) = lower(v_company_name)
        limit 1;
      if v_company_id is null then
        insert into public.companies (workspace_id, name)
          values (v_ws, v_company_name)
          returning id into v_company_id;
      end if;
    end if;

    begin
      insert into public.leads (
        workspace_id, company_id, full_name, email, job_title, phone, company_name, source,
        external_source_id, message, budget_text, urgency
      ) values (
        v_ws, v_company_id, p_lead ->> 'full_name', p_lead ->> 'email', p_lead ->> 'job_title',
        p_lead ->> 'phone', v_company_name, v_source, v_ext, p_lead ->> 'message',
        p_lead ->> 'budget', coalesce(p_lead ->> 'urgency', 'unknown')
      )
      returning id into v_lead_id;
    exception when unique_violation then
      select id into v_lead_id from public.leads
        where workspace_id = v_ws
          and ((email_normalized = v_email and archived_at is null)
               or (v_ext is not null and source = v_source and external_source_id = v_ext))
        limit 1;
      v_matched := 'concurrent';
    end;
  end if;

  if v_matched is null then
    begin
      insert into public.automation_jobs (
        workspace_id, type, payload, idempotency_key, lead_id, max_attempts, correlation_id
      ) values (
        v_ws, 'lead.qualify', jsonb_build_object('leadId', v_lead_id, 'trigger', 'webhook'),
        'lead.qualify:' || v_lead_id || ':ingest', v_lead_id, 5, p_correlation_id
      )
      returning id into v_job_id;
    exception when sqlstate '54000' then
      -- Demo AI quota: keep the lead; someone can qualify it later.
      v_qualification := 'skipped_quota';
    end;

    insert into public.audit_logs (
      workspace_id, actor_type, action, entity_type, entity_id, after, correlation_id
    ) values (
      v_ws, 'webhook', 'lead.create', 'lead', v_lead_id,
      jsonb_build_object('source', v_source, 'email_domain', split_part(v_email, '@', 2)),
      p_correlation_id
    );
    v_result := jsonb_build_object(
      'http_status', 201, 'status', 'created', 'lead_id', v_lead_id,
      'qualification', v_qualification, 'qualification_job_id', v_job_id
    );
  else
    v_result := jsonb_build_object(
      'http_status', 200, 'status', 'duplicate', 'lead_id', v_lead_id, 'matched_by', v_matched
    );
  end if;

  update public.webhook_receipts
    set status = 'processed', lead_id = v_lead_id, result = v_result, processed_at = now()
    where id = p_receipt_id;
  return v_result;
end;
$$;

revoke execute on function public.ingest_webhook_lead(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ingest_webhook_lead(uuid, jsonb, uuid) to service_role;
