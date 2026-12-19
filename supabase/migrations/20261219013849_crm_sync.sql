-- LeadPilot AI · M14 HubSpot sync (workflow C).
-- A `crm.sync` job upserts the lead's HubSpot contact (and company) with mapped
-- properties only. Sync state on leads and companies is server-managed: people
-- ask for a sync through request_crm_sync; only the worker records the result.

-- ─── Server-managed HubSpot company id ───────────────────────────────────────

alter table public.companies
  add column hubspot_company_id text check (char_length(hubspot_company_id) between 1 and 64);

-- Column privileges: members keep editing company facts, never the CRM link.
revoke insert, update on public.companies from authenticated;
grant insert (
  workspace_id, name, domain, website_url, industry, size_band, location, description
) on public.companies to authenticated;
grant update (
  name, domain, website_url, industry, size_band, location, description, enriched_at, archived_at
) on public.companies to authenticated;

-- ─── request_crm_sync ────────────────────────────────────────────────────────
-- Queues one crm.sync job for a lead (reusing a queued/running one) and marks
-- the lead pending. Members need sales_operator; the service role (worker,
-- after a qualification) may call it for any workspace and names the actor.

create function public.request_crm_sync(
  p_lead_id uuid,
  p_idempotency_key text,
  p_trigger text default 'manual',
  p_actor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_archived timestamptz;
  v_job_id uuid;
  v_service boolean := public.is_service_role();
begin
  if p_trigger not in ('manual', 'qualified', 'agent') then
    raise exception 'unknown trigger' using errcode = '22023';
  end if;

  select l.workspace_id, l.archived_at into v_ws, v_archived
    from public.leads l where l.id = p_lead_id;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  if not v_service then
    perform public.require_member(v_ws, 'sales_operator');
  end if;
  if v_archived is not null then
    raise exception 'lead is archived' using errcode = '55000';
  end if;

  -- One sync per lead at a time.
  select j.id into v_job_id
    from public.automation_jobs j
   where j.workspace_id = v_ws and j.lead_id = p_lead_id and j.type = 'crm.sync'
     and j.status in ('queued', 'running')
   order by j.created_at desc
   limit 1
   for update;
  if v_job_id is not null then
    return jsonb_build_object('job_id', v_job_id, 'reused', true);
  end if;

  begin
    insert into public.automation_jobs (
      workspace_id, type, payload, idempotency_key, lead_id, max_attempts, created_by
    ) values (
      v_ws, 'crm.sync', jsonb_build_object('leadId', p_lead_id, 'trigger', p_trigger),
      p_idempotency_key, p_lead_id, 5,
      case when v_service then p_actor_id else (select auth.uid()) end
    )
    returning id into v_job_id;
  exception when unique_violation then
    select j.id into v_job_id from public.automation_jobs j
     where j.workspace_id = v_ws and j.idempotency_key = p_idempotency_key;
    return jsonb_build_object('job_id', v_job_id, 'reused', true);
  end;

  update public.leads set crm_sync_status = 'pending' where id = p_lead_id;
  return jsonb_build_object('job_id', v_job_id, 'reused', false);
end;
$$;

revoke execute on function public.request_crm_sync(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.request_crm_sync(uuid, text, text, uuid) to authenticated, service_role;

-- ─── record_crm_sync (worker only) ───────────────────────────────────────────
-- Stores a sync outcome on the lead (and the HubSpot company id on its company)
-- and audits it, in one transaction.

create function public.record_crm_sync(
  p_lead_id uuid,
  p_status text,
  p_contact_id text default null,
  p_hubspot_company_id text default null,
  p_detail jsonb default '{}'::jsonb,
  p_correlation_id uuid default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_ws uuid;
  v_company uuid;
begin
  if p_status not in ('synced', 'simulated', 'failed', 'pending') then
    raise exception 'unknown sync status' using errcode = '22023';
  end if;
  if jsonb_typeof(p_detail) <> 'object' or octet_length(p_detail::text) > 2000 then
    raise exception 'detail must be a small object' using errcode = '22023';
  end if;

  update public.leads l
     set crm_sync_status = p_status,
         hubspot_contact_id = coalesce(p_contact_id, l.hubspot_contact_id),
         crm_synced_at = case when p_status in ('synced', 'simulated') then now() else l.crm_synced_at end
   where l.id = p_lead_id
  returning l.workspace_id, l.company_id into v_ws, v_company;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;

  if p_hubspot_company_id is not null and v_company is not null then
    update public.companies c set hubspot_company_id = p_hubspot_company_id
     where c.workspace_id = v_ws and c.id = v_company;
  end if;

  if p_status <> 'pending' then
    insert into public.audit_logs (
      workspace_id, actor_type, action, entity_type, entity_id, after, correlation_id
    ) values (
      v_ws, 'system', 'lead.crm_sync', 'lead', p_lead_id,
      jsonb_build_object('status', p_status) || p_detail, p_correlation_id
    );
  end if;
end;
$$;

revoke execute on function public.record_crm_sync(uuid, text, text, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.record_crm_sync(uuid, text, text, text, jsonb, uuid) to service_role;
