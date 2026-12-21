-- Hosted lead form (Settings → Website form): a public page per workspace that
-- visitors fill in, shown on the workspace's own site through embed code.
-- Submissions go through /api/webhooks/forms/{public_key} and the same
-- ingestion as the signed lead webhook (ingest_webhook_lead), so the lead is
-- deduplicated and qualified like any other.
--
-- public_key is the only thing the page and the embed code carry. It is not a
-- secret, but it is unguessable and server-generated, so an admin can replace
-- it (rotate_lead_form_key) to retire an address that attracts spam.

create table public.lead_forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  public_key text not null unique default replace(gen_random_uuid()::text, '-', '')
    check (public_key ~ '^[0-9a-f]{32}$'),
  enabled boolean not null default true,
  title text not null default 'Contact us' check (char_length(btrim(title)) between 1 and 80),
  intro text not null default 'Tell us what you need and we will get back to you.'
    check (char_length(intro) <= 300),
  button_label text not null default 'Send message'
    check (char_length(btrim(button_label)) between 1 and 40),
  success_message text not null default 'Thank you. We received your message and will reply soon.'
    check (char_length(btrim(success_message)) between 1 and 300),
  -- Optional fields shown besides full name and email, in display order.
  fields text[] not null default array['company_name', 'message']::text[]
    check (
      fields <@ array['job_title', 'company_name', 'website', 'phone', 'budget', 'message']::text[]
      and cardinality(fields) <= 6
    ),
  theme text not null default 'light' check (theme in ('light', 'dark')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create trigger lead_forms_updated_at before update on public.lead_forms
  for each row execute function public.set_updated_at();

alter table public.lead_forms enable row level security;

create policy "lead forms: members read" on public.lead_forms
  for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));

create policy "lead forms: admins insert" on public.lead_forms
  for insert to authenticated
  with check (public.is_member(workspace_id, 'admin'));

create policy "lead forms: admins update" on public.lead_forms
  for update to authenticated
  using (public.is_member(workspace_id, 'admin'))
  with check (public.is_member(workspace_id, 'admin'));

-- The key and the timestamps are server-managed: admins insert only the
-- workspace and edit only the visible settings. No delete: turn it off instead.
revoke all on public.lead_forms from anon, authenticated;
grant select on public.lead_forms to authenticated;
grant insert (workspace_id) on public.lead_forms to authenticated;
grant update (enabled, title, intro, button_label, success_message, fields, theme)
  on public.lead_forms to authenticated;
grant all on public.lead_forms to service_role;

-- ─── New public address ──────────────────────────────────────────────────────
-- SECURITY DEFINER: admins cannot write public_key directly (column grants).

create function public.rotate_lead_form_key(p_workspace_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := replace(gen_random_uuid()::text, '-', '');
  v_form_id uuid;
begin
  if not public.is_member(p_workspace_id, 'admin') then
    raise exception 'only admins can change the form address' using errcode = '42501';
  end if;
  update public.lead_forms set public_key = v_key
    where workspace_id = p_workspace_id
    returning id into v_form_id;
  if v_form_id is null then
    raise exception 'this workspace has no website form' using errcode = 'P0002';
  end if;
  insert into public.audit_logs (workspace_id, actor_id, actor_type, action, entity_type, entity_id)
    values (p_workspace_id, (select auth.uid()), 'user', 'lead_form.key_rotated', 'lead_form', v_form_id);
  return v_key;
end;
$$;

revoke execute on function public.rotate_lead_form_key(uuid) from public, anon, authenticated;
grant execute on function public.rotate_lead_form_key(uuid) to authenticated;

-- ─── Public page ─────────────────────────────────────────────────────────────
-- What the form page shows, for anyone with the address. Nothing else of the
-- workspace is readable: no ids, no settings, no data.

create function public.get_public_lead_form(p_key text)
returns table (
  title text,
  intro text,
  button_label text,
  success_message text,
  fields text[],
  theme text,
  workspace_name text,
  is_demo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.title, f.intro, f.button_label, f.success_message, f.fields, f.theme, w.name, w.is_demo
  from public.lead_forms f
  join public.workspaces w on w.id = f.workspace_id
  where f.public_key = p_key
    and f.enabled
    and not w.is_template
    and (not w.is_demo or w.demo_expires_at > now());
$$;

revoke execute on function public.get_public_lead_form(text) from public, anon, authenticated;
grant execute on function public.get_public_lead_form(text) to anon, authenticated;
