-- LeadPilot AI · operations: integrations, jobs, workflow executions, AI usage,
-- notifications, audit log, webhook receipts, rate limits.
-- No secrets are stored in any of these tables.

-- ─── Integrations (status only; credentials live in server env) ─────────────

create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('hubspot', 'gmail', 'google_calendar', 'n8n', 'anthropic', 'openai', 'research')),
  mode text not null default 'demo' check (mode in ('live', 'demo')),
  status text not null default 'config_required'
    check (status in ('connected', 'disconnected', 'demo', 'config_required', 'error')),
  account_label text check (char_length(account_label) <= 200),
  last_sync_at timestamptz,
  last_test_at timestamptz,
  last_error text check (char_length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider),
  -- A demo integration can never be reported as connected.
  constraint integrations_demo_not_connected check (not (mode = 'demo' and status = 'connected'))
);

create trigger integrations_updated_at before update on public.integrations
  for each row execute function public.set_updated_at();

-- ─── Automation jobs ─────────────────────────────────────────────────────────

create table public.automation_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type text not null check (type ~ '^[a-z_]+\.[a-z_]+$' and char_length(type) <= 64),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'needs_review', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  next_run_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text check (char_length(locked_by) <= 120),
  last_error text check (char_length(last_error) <= 1000),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  correlation_id uuid not null default gen_random_uuid(),
  lead_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, idempotency_key),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete set null (lead_id)
);

create index automation_jobs_queue_idx on public.automation_jobs (next_run_at) where status = 'queued';
create index automation_jobs_workspace_idx on public.automation_jobs (workspace_id, created_at desc);

create trigger automation_jobs_updated_at before update on public.automation_jobs
  for each row execute function public.set_updated_at();

-- ─── Workflow executions (A–G) and their steps ───────────────────────────────

create table public.workflow_executions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  workflow_key text not null check (workflow_key in (
    'lead_ingestion', 'research_qualification', 'crm_sync', 'email_generation',
    'appointment_scheduling', 'gmail_ingestion', 'error_recovery'
  )),
  driver text not null check (driver in ('n8n', 'inline')),
  trigger text not null default 'system' check (trigger in ('webhook', 'manual', 'schedule', 'system', 'retry')),
  status text not null default 'running'
    check (status in ('running', 'succeeded', 'failed', 'needs_review', 'cancelled')),
  job_id uuid,
  lead_id uuid,
  n8n_execution_id text check (char_length(n8n_execution_id) <= 64),
  correlation_id uuid,
  is_simulated boolean not null default false,
  error text check (char_length(error) <= 1000),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_ms integer check (duration_ms >= 0),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, job_id) references public.automation_jobs (workspace_id, id) on delete set null (job_id),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete set null (lead_id)
);

create index workflow_executions_recent_idx on public.workflow_executions (workspace_id, started_at desc);
create index workflow_executions_lead_idx on public.workflow_executions (workspace_id, lead_id);

create table public.execution_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  execution_id uuid not null,
  sequence integer not null check (sequence >= 0),
  step_key text not null check (char_length(step_key) <= 80),
  step_type text not null check (step_type in (
    'trigger', 'validation', 'ai', 'integration', 'database', 'decision', 'notification', 'wait'
  )),
  status text not null check (status in ('running', 'succeeded', 'failed', 'skipped')),
  started_at timestamptz not null default now(),
  duration_ms integer check (duration_ms >= 0),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now(),
  unique (execution_id, sequence),
  foreign key (workspace_id, execution_id) references public.workflow_executions (workspace_id, id) on delete cascade
);

-- ─── AI usage (one row per model call, simulated or live) ────────────────────

create table public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  provider text not null check (provider in ('anthropic', 'openai', 'fixture')),
  model text not null check (char_length(model) <= 80),
  request_type text not null check (request_type in ('qualification', 'research', 'email_draft', 'agent')),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0 check (estimated_cost_usd >= 0),
  pricing_version text check (char_length(pricing_version) <= 40),
  latency_ms integer check (latency_ms >= 0),
  success boolean not null,
  error_code text check (char_length(error_code) <= 80),
  is_simulated boolean not null default false,
  lead_id uuid,
  correlation_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint ai_usage_simulated_is_free check (not is_simulated or estimated_cost_usd = 0),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete set null (lead_id)
);

create index ai_usage_events_recent_idx on public.ai_usage_events (workspace_id, created_at desc);

-- ─── Notifications (always addressed to one user) ────────────────────────────

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (char_length(type) <= 64),
  title text not null check (char_length(title) between 1 and 200),
  body text check (char_length(body) <= 1000),
  link text check (link ~ '^/'),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, workspace_id, created_at desc);

-- ─── Audit log (append-only) ─────────────────────────────────────────────────

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  actor_type text not null default 'user' check (actor_type in ('user', 'system', 'n8n', 'webhook')),
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$' and char_length(action) <= 80),
  entity_type text check (char_length(entity_type) <= 64),
  entity_id uuid,
  before jsonb,
  after jsonb,
  ip_hash text check (char_length(ip_hash) <= 128),
  correlation_id uuid,
  created_at timestamptz not null default now()
);

create index audit_logs_recent_idx on public.audit_logs (workspace_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (workspace_id, entity_type, entity_id);

-- ─── Webhook receipts and rate limits (service role only) ────────────────────

create table public.webhook_receipts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  source text not null check (source in ('lead_webhook', 'n8n_callback', 'gmail_push', 'hubspot')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  signature_timestamp timestamptz,
  status text not null default 'accepted' check (status in ('accepted', 'processed', 'rejected')),
  received_at timestamptz not null default now(),
  unique (source, idempotency_key)
);

create index webhook_receipts_received_idx on public.webhook_receipts (received_at);

create table public.rate_limit_buckets (
  key text not null check (char_length(key) <= 200),
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (key, window_start)
);

-- ─── RLS ─────────────────────────────────────────────────────────────────────

alter table public.integrations enable row level security;
alter table public.automation_jobs enable row level security;
alter table public.workflow_executions enable row level security;
alter table public.execution_events enable row level security;
alter table public.ai_usage_events enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.webhook_receipts enable row level security;
alter table public.rate_limit_buckets enable row level security;

create policy "integrations: members read" on public.integrations for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "integrations: admins insert" on public.integrations for insert to authenticated
  with check (public.is_member(workspace_id, 'admin'));
create policy "integrations: admins update" on public.integrations for update to authenticated
  using (public.is_member(workspace_id, 'admin'))
  with check (public.is_member(workspace_id, 'admin'));

-- Jobs are enqueued by operators; only the worker (service role) updates them.
create policy "jobs: members read" on public.automation_jobs for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "jobs: operators enqueue" on public.automation_jobs for insert to authenticated
  with check (
    public.is_member(workspace_id, 'sales_operator')
    and status = 'queued' and attempts = 0 and locked_at is null
    and created_by = (select auth.uid())
  );

create policy "executions: members read" on public.workflow_executions for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "execution events: members read" on public.execution_events for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));

create policy "ai usage: members read" on public.ai_usage_events for select to authenticated
  using (public.is_member(workspace_id, 'viewer'));
create policy "ai usage: operators record own" on public.ai_usage_events for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'));

create policy "notifications: recipient reads" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'));
create policy "notifications: recipient marks read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'));

create policy "audit: admins read" on public.audit_logs for select to authenticated
  using (public.is_member(workspace_id, 'admin'));
create policy "audit: members record own actions" on public.audit_logs for insert to authenticated
  with check (actor_type = 'user' and actor_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'));

-- webhook_receipts and rate_limit_buckets: RLS on, no policies → service role only.
