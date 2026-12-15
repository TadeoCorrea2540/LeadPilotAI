-- LeadPilot AI · tenancy: profiles, workspaces, memberships, settings, RLS helpers.
-- Every tenant table references workspaces(id) and is protected by RLS through
-- public.is_member(workspace_id, min_role). Roles are an ordered enum, so
-- `role >= 'sales_operator'` means "sales operator or higher".

create extension if not exists btree_gist with schema extensions;

-- ─── Shared helpers ──────────────────────────────────────────────────────────

create type public.member_role as enum ('viewer', 'sales_operator', 'admin', 'owner');

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ─── Profiles (1:1 with auth.users) ──────────────────────────────────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 120),
  avatar_url text check (char_length(avatar_url) <= 2048),
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 120), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─── Workspaces ──────────────────────────────────────────────────────────────

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  is_demo boolean not null default false,
  is_template boolean not null default false,
  demo_expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_demo_expiry check (is_demo = (demo_expires_at is not null)),
  constraint workspaces_template_not_demo check (not (is_template and is_demo))
);

create index workspaces_demo_expiry_idx on public.workspaces (demo_expires_at) where is_demo;
create index workspaces_created_by_idx on public.workspaces (created_by);

create trigger workspaces_updated_at before update on public.workspaces
  for each row execute function public.set_updated_at();

create table public.workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'viewer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index workspace_members_user_idx on public.workspace_members (user_id);

create trigger workspace_members_updated_at before update on public.workspace_members
  for each row execute function public.set_updated_at();

-- Membership check used by every RLS policy. SECURITY DEFINER so policies on
-- workspace_members itself do not recurse; search_path pinned.
create function public.is_member(ws uuid, min_role public.member_role default 'viewer')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = (select auth.uid())
      and m.role >= min_role
  );
$$;

create function public.shares_workspace_with(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members me
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = (select auth.uid())
      and them.user_id = other_user
  );
$$;

create table public.workspace_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  icp jsonb not null default '{"industries": [], "company_sizes": [], "regions": [], "notes": ""}'::jsonb
    check (jsonb_typeof(icp) = 'object'),
  scoring_version text not null default 'v1' check (char_length(scoring_version) <= 20),
  default_tone text not null default 'consultative'
    check (default_tone in ('consultative', 'friendly', 'direct', 'formal')),
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  ai_model_overrides jsonb not null default '{}'::jsonb check (jsonb_typeof(ai_model_overrides) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger workspace_settings_updated_at before update on public.workspace_settings
  for each row execute function public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_settings enable row level security;

create policy "profiles: read self and teammates" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_workspace_with(id));

create policy "profiles: update self" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Workspaces are created through create_workspace() / clone_demo_workspace().
create policy "workspaces: members read" on public.workspaces
  for select to authenticated
  using (public.is_member(id, 'viewer'));

create policy "workspaces: admins update" on public.workspaces
  for update to authenticated
  using (public.is_member(id, 'admin'))
  with check (public.is_member(id, 'admin'));

create policy "workspaces: owners delete" on public.workspaces
  for delete to authenticated
  using (public.is_member(id, 'owner') and not is_template);

create policy "members: members read" on public.workspace_members
  for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));

-- Admins manage non-owner memberships; ownership changes go through RPCs.
create policy "members: admins insert" on public.workspace_members
  for insert to authenticated
  with check (public.is_member(workspace_id, 'admin') and role <> 'owner');

create policy "members: admins update" on public.workspace_members
  for update to authenticated
  using (public.is_member(workspace_id, 'admin') and role <> 'owner')
  with check (public.is_member(workspace_id, 'admin') and role <> 'owner');

create policy "members: admins delete" on public.workspace_members
  for delete to authenticated
  using (public.is_member(workspace_id, 'admin') and role <> 'owner');

create policy "settings: members read" on public.workspace_settings
  for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));

create policy "settings: admins update" on public.workspace_settings
  for update to authenticated
  using (public.is_member(workspace_id, 'admin'))
  with check (public.is_member(workspace_id, 'admin'));
