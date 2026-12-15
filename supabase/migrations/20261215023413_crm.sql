-- LeadPilot AI · CRM: companies, leads, assessments, research, notes, pipeline,
-- email drafts + approvals, appointments.
--
-- Child rows reference parents through composite (workspace_id, id) foreign
-- keys, so a row can never point at a parent in another workspace even if a
-- caller forges an id.

-- ─── Companies ───────────────────────────────────────────────────────────────

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  domain text check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  website_url text check (char_length(website_url) <= 2048),
  industry text check (char_length(industry) <= 120),
  -- null = unknown. Never guessed.
  size_band text check (size_band in ('1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5000+')),
  location text check (char_length(location) <= 200),
  description text check (char_length(description) <= 4000),
  enriched_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create unique index companies_domain_uniq on public.companies (workspace_id, domain) where domain is not null;
create index companies_workspace_name_idx on public.companies (workspace_id, name);

create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- ─── Leads ───────────────────────────────────────────────────────────────────

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid,
  full_name text not null check (char_length(full_name) between 1 and 200),
  email text not null check (char_length(email) <= 320 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  email_normalized text generated always as (lower(btrim(email))) stored,
  job_title text check (char_length(job_title) <= 200),
  phone text check (char_length(phone) <= 40),
  company_name text check (char_length(company_name) <= 200),
  source text not null check (source in ('form', 'webhook', 'manual', 'gmail', 'csv')),
  external_source_id text check (char_length(external_source_id) <= 255),
  message text check (char_length(message) <= 10000),
  budget_text text check (char_length(budget_text) <= 500),
  urgency text not null default 'unknown' check (urgency in ('unknown', 'low', 'medium', 'high')),
  qualification text not null default 'unscored'
    check (qualification in ('unscored', 'hot', 'warm', 'cold', 'needs_review')),
  ai_score smallint check (ai_score between 0 and 100),
  score_overridden boolean not null default false,
  last_assessed_at timestamptz,
  pipeline_stage text not null default 'new'
    check (pipeline_stage in ('new', 'researching', 'qualified', 'contacted', 'meeting_scheduled', 'won', 'lost')),
  crm_sync_status text not null default 'not_synced'
    check (crm_sync_status in ('not_synced', 'pending', 'synced', 'simulated', 'failed')),
  hubspot_contact_id text check (char_length(hubspot_contact_id) <= 64),
  crm_synced_at timestamptz,
  owner_id uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  received_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete set null (company_id)
);

create unique index leads_email_uniq on public.leads (workspace_id, email_normalized) where archived_at is null;
create unique index leads_external_source_uniq on public.leads (workspace_id, source, external_source_id)
  where external_source_id is not null;
create index leads_stage_idx on public.leads (workspace_id, pipeline_stage) where archived_at is null;
create index leads_received_idx on public.leads (workspace_id, received_at desc);
create index leads_qualification_idx on public.leads (workspace_id, qualification) where archived_at is null;
create index leads_company_idx on public.leads (workspace_id, company_id);

create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();

-- ─── AI assessments (append-only) ────────────────────────────────────────────
-- kind = 'ai'       → one row per qualification run; total computed by the app.
-- kind = 'override' → a human override that points at the AI row it supersedes;
--                     the original assessment is never modified.

create table public.lead_assessments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lead_id uuid not null,
  kind text not null default 'ai' check (kind in ('ai', 'override')),
  category_scores jsonb check (category_scores is null or jsonb_typeof(category_scores) = 'object'),
  total_score smallint not null check (total_score between 0 and 100),
  label text not null check (label in ('hot', 'warm', 'cold')),
  needs_review boolean not null default false,
  confidence text check (confidence in ('low', 'medium', 'high')),
  summary text check (char_length(summary) <= 4000),
  strengths jsonb not null default '[]'::jsonb check (jsonb_typeof(strengths) = 'array'),
  risks jsonb not null default '[]'::jsonb check (jsonb_typeof(risks) = 'array'),
  missing_info jsonb not null default '[]'::jsonb check (jsonb_typeof(missing_info) = 'array'),
  next_action text check (char_length(next_action) <= 1000),
  prompt_version text check (char_length(prompt_version) <= 40),
  model text check (char_length(model) <= 80),
  provider text check (provider in ('anthropic', 'openai', 'fixture')),
  is_simulated boolean not null default false,
  supersedes_id uuid,
  override_reason text check (char_length(override_reason) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade,
  foreign key (workspace_id, supersedes_id) references public.lead_assessments (workspace_id, id),
  constraint lead_assessments_ai_shape check (
    kind <> 'ai' or (category_scores is not null and prompt_version is not null and model is not null and provider is not null)
  ),
  constraint lead_assessments_override_shape check (
    kind <> 'override' or (supersedes_id is not null and char_length(override_reason) >= 10)
  ),
  constraint lead_assessments_label_matches_total check (
    label = case when total_score >= 80 then 'hot' when total_score >= 60 then 'warm' else 'cold' end
  )
);

create index lead_assessments_lead_idx on public.lead_assessments (workspace_id, lead_id, created_at desc);

-- ─── Research sources ────────────────────────────────────────────────────────

create table public.research_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null,
  url text not null check (char_length(url) <= 2048 and url ~ '^https?://'),
  title text check (char_length(title) <= 500),
  excerpt text check (char_length(excerpt) <= 4000),
  content_hash text check (content_hash ~ '^[a-f0-9]{64}$'),
  retrieved_at timestamptz not null default now(),
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, company_id) references public.companies (workspace_id, id) on delete cascade
);

create index research_sources_company_idx on public.research_sources (workspace_id, company_id, retrieved_at desc);

-- ─── Notes ───────────────────────────────────────────────────────────────────

create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lead_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (char_length(body) between 1 and 5000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade
);

create index lead_notes_lead_idx on public.lead_notes (workspace_id, lead_id, created_at desc);

create trigger lead_notes_updated_at before update on public.lead_notes
  for each row execute function public.set_updated_at();

-- ─── Pipeline history (append-only) ──────────────────────────────────────────

create table public.pipeline_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lead_id uuid not null,
  from_stage text check (from_stage in ('new', 'researching', 'qualified', 'contacted', 'meeting_scheduled', 'won', 'lost')),
  to_stage text not null check (to_stage in ('new', 'researching', 'qualified', 'contacted', 'meeting_scheduled', 'won', 'lost')),
  actor_id uuid references auth.users (id) on delete set null,
  reason text check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade
);

create index pipeline_events_lead_idx on public.pipeline_events (workspace_id, lead_id, created_at desc);

-- ─── Email drafts + approvals ────────────────────────────────────────────────
-- An approval is bound to (draft id, version, content hash, recipient). Editing
-- a draft bumps its version and revokes any approval (edit_email_draft()).

create table public.email_drafts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lead_id uuid not null,
  version integer not null default 1 check (version >= 1),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 10000),
  tone text not null default 'consultative' check (tone in ('consultative', 'friendly', 'direct', 'formal')),
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'rejected', 'sending', 'sent', 'failed')),
  content_hash text not null default '',
  generation_assessment_id uuid,
  validation_flags jsonb not null default '[]'::jsonb check (jsonb_typeof(validation_flags) = 'array'),
  prompt_version text check (char_length(prompt_version) <= 40),
  model text check (char_length(model) <= 80),
  is_simulated boolean not null default false,
  provider_message_id text check (char_length(provider_message_id) <= 255),
  sent_at timestamptz,
  last_error text check (char_length(last_error) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade,
  foreign key (workspace_id, generation_assessment_id) references public.lead_assessments (workspace_id, id)
    on delete set null (generation_assessment_id)
);

create index email_drafts_lead_idx on public.email_drafts (workspace_id, lead_id, created_at desc);
create index email_drafts_status_idx on public.email_drafts (workspace_id, status);

-- sha256(subject + "\n" + body), hex. The app computes the same value to bind approvals.
create function public.email_content_hash(subject text, body text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(subject || E'\n' || body, 'UTF8')), 'hex');
$$;

create function public.email_drafts_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.content_hash := public.email_content_hash(new.subject, new.body);
  return new;
end;
$$;

create trigger email_drafts_hash before insert or update of subject, body on public.email_drafts
  for each row execute function public.email_drafts_before_write();

create trigger email_drafts_updated_at before update on public.email_drafts
  for each row execute function public.set_updated_at();

create table public.email_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  draft_id uuid not null,
  draft_version integer not null check (draft_version >= 1),
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  recipient text not null check (char_length(recipient) <= 320),
  decision text not null check (decision in ('approved', 'rejected', 'revoked')),
  reason text check (char_length(reason) <= 1000),
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, draft_id) references public.email_drafts (workspace_id, id) on delete cascade
);

create index email_approvals_draft_idx on public.email_approvals (workspace_id, draft_id, created_at desc);

-- ─── Appointments ────────────────────────────────────────────────────────────

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lead_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  status text not null default 'proposed'
    check (status in ('proposed', 'confirmed', 'rescheduled', 'cancelled', 'failed')),
  provider text not null default 'simulated' check (provider in ('google_calendar', 'simulated')),
  provider_event_id text check (char_length(provider_event_id) <= 255),
  meeting_url text check (char_length(meeting_url) <= 2048),
  notes text check (char_length(notes) <= 2000),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 128),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade,
  constraint appointments_valid_range check (ends_at > starts_at and ends_at - starts_at <= interval '8 hours'),
  -- No double booking within a workspace calendar.
  constraint appointments_no_overlap exclude using gist (
    workspace_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('proposed', 'confirmed', 'rescheduled'))
);

create index appointments_lead_idx on public.appointments (workspace_id, lead_id);
create index appointments_starts_idx on public.appointments (workspace_id, starts_at);

create trigger appointments_updated_at before update on public.appointments
  for each row execute function public.set_updated_at();

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.companies enable row level security;
alter table public.leads enable row level security;
alter table public.lead_assessments enable row level security;
alter table public.research_sources enable row level security;
alter table public.lead_notes enable row level security;
alter table public.pipeline_events enable row level security;
alter table public.email_drafts enable row level security;
alter table public.email_approvals enable row level security;
alter table public.appointments enable row level security;

-- Read: any member. Write: sales_operator+. No delete policies: rows are
-- archived, and append-only tables are never updated or deleted by users.

create policy "companies: members read" on public.companies for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "companies: operators insert" on public.companies for insert to authenticated
  with check (public.is_member(workspace_id, 'sales_operator'));
create policy "companies: operators update" on public.companies for update to authenticated
  using (public.is_member(workspace_id, 'sales_operator'))
  with check (public.is_member(workspace_id, 'sales_operator'));

create policy "leads: members read" on public.leads for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "leads: operators insert" on public.leads for insert to authenticated
  with check (public.is_member(workspace_id, 'sales_operator'));
create policy "leads: operators update" on public.leads for update to authenticated
  using (public.is_member(workspace_id, 'sales_operator'))
  with check (public.is_member(workspace_id, 'sales_operator'));

create policy "assessments: members read" on public.lead_assessments for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
-- Overrides need admin (permission matrix: "Override AI score").
create policy "assessments: operators insert ai, admins override" on public.lead_assessments
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.is_member(workspace_id, case when kind = 'override' then 'admin'::public.member_role else 'sales_operator'::public.member_role end)
  );

create policy "research: members read" on public.research_sources for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "research: operators insert" on public.research_sources for insert to authenticated
  with check (public.is_member(workspace_id, 'sales_operator'));

create policy "notes: members read" on public.lead_notes for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "notes: operators insert own" on public.lead_notes for insert to authenticated
  with check (author_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'));
create policy "notes: authors update own" on public.lead_notes for update to authenticated
  using (author_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'))
  with check (author_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'));

create policy "pipeline events: members read" on public.pipeline_events for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "pipeline events: operators insert own" on public.pipeline_events for insert to authenticated
  with check (actor_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'));

create policy "drafts: members read" on public.email_drafts for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "drafts: operators insert" on public.email_drafts for insert to authenticated
  with check (public.is_member(workspace_id, 'sales_operator') and status = 'pending_approval' and version = 1);
-- Approval and edits go through SECURITY DEFINER RPCs; a direct update can never
-- move a draft to approved/sending/sent.
create policy "drafts: operators update" on public.email_drafts for update to authenticated
  using (public.is_member(workspace_id, 'sales_operator'))
  with check (public.is_member(workspace_id, 'sales_operator') and status in ('pending_approval', 'rejected'));

create policy "approvals: members read" on public.email_approvals for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
-- No insert policy: approval rows are written only by approve/reject/edit RPCs,
-- which also move the draft status in the same transaction.

create policy "appointments: members read" on public.appointments for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "appointments: operators insert" on public.appointments for insert to authenticated
  with check (public.is_member(workspace_id, 'sales_operator'));
create policy "appointments: operators update" on public.appointments for update to authenticated
  using (public.is_member(workspace_id, 'sales_operator'))
  with check (public.is_member(workspace_id, 'sales_operator'));
