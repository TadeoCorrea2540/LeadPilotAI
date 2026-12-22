-- Workflow B, step by step from n8n (D115).
--
-- When n8n runs a qualification one step at a time, each step is its own HTTP
-- call, so what one step produced must be kept until the next one asks for it.
-- One row per such run holds:
--   * the SHA-256 of the run token n8n sends with every step (the token itself
--     is never stored; it is valid only while this row exists and the job is
--     still locked to this n8n execution),
--   * the step being handled right now (so a run handles one step at a time),
--   * each finished step's answer (a repeated step gets the same answer), and
--   * the working state: the prepared lead input, the AI result, the score.
-- Server-only: RLS on and no policies or grants for users. The row is deleted
-- when the run ends; a new run of the same job removes any leftover.

create table public.n8n_step_runs (
  execution_id uuid primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  job_id uuid not null,
  n8n_execution_id text not null check (char_length(n8n_execution_id) between 1 and 64),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  busy_step text check (char_length(busy_step) <= 40),
  results jsonb not null default '{}'::jsonb check (jsonb_typeof(results) = 'object'),
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, execution_id)
    references public.workflow_executions (workspace_id, id) on delete cascade,
  foreign key (workspace_id, job_id)
    references public.automation_jobs (workspace_id, id) on delete cascade
);

create index n8n_step_runs_job_idx on public.n8n_step_runs (job_id);

alter table public.n8n_step_runs enable row level security;

revoke all on public.n8n_step_runs from anon, authenticated;
grant all on public.n8n_step_runs to service_role;
