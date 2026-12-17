-- M9: moving leads on the pipeline board.
--
--   * Optimistic concurrency: the board sends the stage it showed. If someone
--     else moved the lead in the meantime the call fails with 40001 instead of
--     silently overwriting their move.
--   * Every move is also written to audit_logs, in the same transaction, so the
--     history can't be skipped by a caller.
--   * Reasons are trimmed and bounded.
--   * The AI qualification (leads.qualification, ai_score) is never touched:
--     stage and qualification are independent.

drop function public.move_lead_stage(uuid, text, text);

create function public.move_lead_stage(
  p_lead_id uuid,
  p_to_stage text,
  p_reason text default null,
  p_expected_stage text default null
)
returns public.leads
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ws uuid;
  v_from text;
  v_lead public.leads;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select workspace_id into v_ws from public.leads where id = p_lead_id;
  if v_ws is null then
    raise exception 'lead not found' using errcode = 'P0002';
  end if;
  perform public.require_member(v_ws, 'sales_operator');

  if char_length(v_reason) > 500 then
    raise exception 'reason is too long' using errcode = '22023';
  end if;

  select * into v_lead from public.leads where id = p_lead_id for update;
  if v_lead.archived_at is not null then
    raise exception 'lead is archived' using errcode = '55000';
  end if;
  if p_expected_stage is not null and v_lead.pipeline_stage <> p_expected_stage then
    raise exception 'lead stage changed since it was shown' using errcode = '40001';
  end if;
  if v_lead.pipeline_stage = p_to_stage then
    return v_lead;
  end if;
  v_from := v_lead.pipeline_stage;

  update public.leads
     set pipeline_stage = p_to_stage, last_activity_at = now()
   where id = p_lead_id
  returning * into v_lead;

  insert into public.pipeline_events (workspace_id, lead_id, from_stage, to_stage, actor_id, reason)
  values (v_ws, p_lead_id, v_from, p_to_stage, (select auth.uid()), v_reason);

  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id, before, after)
  values (
    v_ws, (select auth.uid()), 'user', 'lead.stage_changed', 'lead', p_lead_id,
    jsonb_build_object('stage', v_from),
    jsonb_build_object('stage', p_to_stage, 'reason', v_reason)
  );

  return v_lead;
end;
$$;

revoke execute on function public.move_lead_stage(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.move_lead_stage(uuid, text, text, text) to authenticated;
