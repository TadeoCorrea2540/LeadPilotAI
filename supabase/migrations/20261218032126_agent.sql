-- LeadPilot AI · M12 AI agent.
--
-- agent_conversations: a person's chats with the workspace agent (private to
-- them). agent_messages: the conversation exactly as sent to and received from
-- the model, one row per API message, so it can be replayed unchanged
-- (append-only). agent_tool_calls: every tool the agent asked for, with its
-- input, outcome and timing (append-only, kept when a chat is deleted; admins
-- can read everyone's).
--
-- Rows are written with the signed-in person's session, so they can only ever
-- describe that person's own conversations and actions (the same trust model
-- as audit_logs). What a tool may do is decided by the app's services, which
-- check the role for every call.

create table public.agent_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create index agent_conversations_user_idx
  on public.agent_conversations (workspace_id, user_id, updated_at desc);

create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  conversation_id uuid not null,
  sequence integer not null check (sequence >= 0),
  role text not null check (role in ('user', 'assistant')),
  -- Content blocks as the Messages API takes them (text, tool_use, tool_result, thinking).
  content jsonb not null check (jsonb_typeof(content) = 'array' and octet_length(content::text) <= 200000),
  model text check (char_length(model) <= 100),
  prompt_version text check (char_length(prompt_version) <= 50),
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, conversation_id, sequence),
  foreign key (workspace_id, conversation_id)
    references public.agent_conversations (workspace_id, id) on delete cascade
);

create table public.agent_tool_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Kept when the conversation is deleted: the log outlives the chat.
  conversation_id uuid,
  user_id uuid not null references auth.users (id) on delete cascade,
  tool_use_id text not null check (char_length(tool_use_id) <= 100),
  -- Names the model asked for, including ones that do not exist (logged as denied).
  tool_name text not null check (char_length(tool_name) between 1 and 64),
  input jsonb not null default '{}'::jsonb check (octet_length(input::text) <= 10000),
  status text not null check (status in ('succeeded', 'failed', 'denied')),
  summary text check (char_length(summary) <= 500),
  duration_ms integer check (duration_ms >= 0),
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, conversation_id)
    references public.agent_conversations (workspace_id, id) on delete set null (conversation_id)
);

create index agent_tool_calls_conversation_idx
  on public.agent_tool_calls (workspace_id, conversation_id, created_at);
create index agent_tool_calls_recent_idx on public.agent_tool_calls (workspace_id, created_at desc);

alter table public.agent_conversations enable row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_tool_calls enable row level security;

-- Conversations: private to their owner, who must still be a member who can run AI.
create policy "agent conversations: owner reads" on public.agent_conversations
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'));
create policy "agent conversations: operators start" on public.agent_conversations
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'));
create policy "agent conversations: owner renames" on public.agent_conversations
  for update to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id, 'sales_operator'))
  with check (user_id = (select auth.uid()));
create policy "agent conversations: owner deletes" on public.agent_conversations
  for delete to authenticated
  using (user_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'));

revoke update on public.agent_conversations from authenticated;
grant update (title, updated_at) on public.agent_conversations to authenticated;

-- Messages: readable and appendable only inside one's own conversations. No updates or deletes.
create policy "agent messages: owner reads" on public.agent_messages
  for select to authenticated
  using (exists (
    select 1 from public.agent_conversations c
    where c.workspace_id = agent_messages.workspace_id
      and c.id = agent_messages.conversation_id
      and c.user_id = (select auth.uid())
  ) and public.is_member(workspace_id, 'viewer'));
create policy "agent messages: owner appends" on public.agent_messages
  for insert to authenticated
  with check (exists (
    select 1 from public.agent_conversations c
    where c.workspace_id = agent_messages.workspace_id
      and c.id = agent_messages.conversation_id
      and c.user_id = (select auth.uid())
  ) and public.is_member(workspace_id, 'sales_operator'));

revoke update, delete, truncate on public.agent_messages from authenticated;

-- Tool calls: the person who made them, and admins (oversight). Append-only.
create policy "agent tool calls: owner or admins read" on public.agent_tool_calls
  for select to authenticated
  using (
    (user_id = (select auth.uid()) and public.is_member(workspace_id, 'viewer'))
    or public.is_member(workspace_id, 'admin')
  );
create policy "agent tool calls: owner records" on public.agent_tool_calls
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.is_member(workspace_id, 'sales_operator')
    and exists (
      select 1 from public.agent_conversations c
      where c.workspace_id = agent_tool_calls.workspace_id
        and c.id = agent_tool_calls.conversation_id
        and c.user_id = (select auth.uid())
    )
  );

revoke update, delete, truncate on public.agent_tool_calls from authenticated;

grant select, insert, delete on public.agent_conversations to authenticated;
grant select, insert on public.agent_messages, public.agent_tool_calls to authenticated;
grant all on public.agent_conversations, public.agent_messages, public.agent_tool_calls to service_role;
