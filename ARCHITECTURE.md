# LeadPilot AI — Architecture

> Status: **design baseline, pre-implementation** (2026-12-14).
> Update this file whenever an architectural decision changes. Decisions are logged in §14.

LeadPilot AI is a portfolio-grade B2B SaaS that captures leads, researches their companies,
scores them with an explainable AI rubric, drafts follow-up emails behind human approval,
syncs qualified leads to HubSpot, and schedules meetings. It is a **self-initiated portfolio
project**, not a commercial product with customers.

---

## 1. Environment findings (inspected 2026-12-14)

| Item         | Finding                                                              | Consequence                                                                           |
| ------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Repository   | Empty folder, not a git repo                                         | Greenfield; `git init` needs user approval                                            |
| Node         | nvm default v20.19.0 (EOL); system Node v24.12.0 at `/usr/local/bin` | Project targets **Node 24** (`.nvmrc`, `engines`). n8n runs in Docker                 |
| Docker       | Not installed                                                        | Local Supabase stack and local n8n both need Docker Desktop (or hosted dev instances) |
| Supabase CLI | Not installed globally                                               | Use `npx supabase` (npm `supabase`) for migrations/type generation                    |
| Vercel CLI   | Not installed                                                        | Not needed until deployment (deployment needs explicit approval)                      |
| MCP servers  | Only claude-artifacts, Claude Docs, TinyFish, scheduled-tasks        | **No n8n MCP, no Supabase MCP, no Playwright MCP, no HubSpot MCP**                    |
| Browser      | Built-in browser pane available                                      | Used for visual QA alongside automated Playwright tests                               |

Because the n8n MCP is not connected, workflows are delivered as **version-controlled,
importable n8n JSON** in `n8n/workflows/` plus setup docs (spec fallback, §14). If an n8n MCP
is connected later, workflows are created/validated through it and re-exported to the repo.

## 2. Verified package versions (npm registry, 2026-12-14)

| Package                               | Version         | Notes                                                |
| ------------------------------------- | --------------- | ---------------------------------------------------- |
| next                                  | 16.5.1          | App Router; peer react ^19                           |
| react / react-dom                     | 19.3.1          |                                                      |
| typescript                            | latest 5.x      | `strict: true` + `noUncheckedIndexedAccess`          |
| tailwindcss                           | 4.3.5           | CSS-first config (`@theme`), no `tailwind.config.js` |
| shadcn (CLI)                          | 4.24.1          | Components copied into `src/components/ui`           |
| @supabase/supabase-js                 | 2.120.0         |                                                      |
| @supabase/ssr                         | 0.12.7          | peer supabase-js ^2.114 ✔                            |
| zod                                   | 4.6.7           |                                                      |
| react-hook-form / @hookform/resolvers | 7.93.0 / 7.0.19 | resolvers peer zod ^3.25 ‖ ^4 ✔                      |
| @tanstack/react-table                 | 9.3.1           | peer react ≥18 ✔                                     |
| @xyflow/react (React Flow)            | 13.1.0          | peer react ≥18 ✔                                     |
| recharts                              | 3.11.3          | peer react ^19 ✔                                     |
| @dnd-kit/core                         | 6.3.1           | peer react ≥16.8 ✔; board drag + keyboard sensor     |
| lucide-react                          | 1.91.0          |                                                      |
| geist                                 | 1.10.0          | Geist Sans + Geist Mono                              |
| @anthropic-ai/sdk                     | 1.21.0          | Runtime AI provider (default)                        |
| openai                                | 7.74.1          | Optional second provider adapter                     |
| vitest / @playwright/test             | 5.1.2 / 1.66.0  |                                                      |
| @axe-core/playwright (dev)            | 4.14.1          | WCAG checks in E2E (landing, light + dark)           |
| supabase (CLI via npx)                | 3.6.0           |                                                      |
| n8n (Docker image)                    | 2.50.x          | Pin the image tag in `docker-compose.yml`            |

Re-verify exact APIs against each package's docs at install time (e.g. Next 16's request
interception file name, `@supabase/ssr` cookie helpers) — do not rely on memory.

---

## 3. System overview

```
                         ┌───────────────────────────── Vercel (Next.js 16) ─────────────────────────────┐
 Visitor / Operator ───▶ │  Marketing site  │  App (RSC + client islands)  │  Route Handlers / Server Actions │
                         │                  │                              │  ├─ /api/public/leads (form)     │
                         │                  │                              │  ├─ /api/webhooks/* (HMAC)       │
                         │                  │                              │  ├─ /api/internal/* (n8n cb)     │
                         │                  │                              │  └─ /api/agent/chat (stream)     │
                         └────────┬─────────────────────────┬──────────────────────────┬────────────────────┘
                                  │ services → repositories  │ provider adapters        │ signed webhooks
                                  ▼                          ▼                          ▼
                       ┌──────────────────┐   ┌───────────────────────────┐   ┌──────────────────────┐
                       │ Supabase Postgres│   │ AI: Anthropic (default) / │   │ n8n (Docker / hosted)│
                       │ Auth · RLS · SQL │   │     OpenAI  ·  Fixtures   │   │ Workflows A–G        │
                       │ functions (txn)  │   │ HubSpot · Gmail · GCal    │   │ calls back via HMAC  │
                       └──────────────────┘   │ (live | simulated)        │   └──────────────────────┘
                                              └───────────────────────────┘
```

**Orchestration has two interchangeable drivers** behind one `Orchestrator` interface:

- `n8n` driver (live): the app enqueues a job, POSTs a signed webhook to n8n; n8n checks the
  signature, answers 202 and calls back to `/api/internal/n8n/jobs/run`, where the app runs the
  job's steps (one callback per job, D72). If n8n doesn't accept within 5 s the app runs the job
  itself (D74). Lead sources reach workflow A through n8n or post to the signed lead webhook
  directly. Contract and setup: `n8n/README.md`.
- `inline` driver (default for demo and for Vercel without n8n): the app runs the same
  step functions itself via `after()` (post-response work) with the same job/execution
  records.

Both drivers write identical `automation_jobs`, `workflow_executions` and `execution_events`
rows, so the Workflows page and analytics are truthful regardless of driver. **n8n never
holds business logic that the app can't audit** — n8n sequences steps; the app owns
validation, persistence, and AI calls. This keeps one source of truth and makes the demo
work on Vercel without hosting n8n.

---

## 4. Layering and directory layout

```
src/
  app/
    (marketing)/            landing page, /demo entry
    (auth)/                 sign-in, sign-up, reset-password, callback
    (app)/app/              authenticated workspace: overview, leads, pipeline, agent,
                            workflows, email, calendar, integrations, activity, settings
    api/
      public/               unauthenticated, rate-limited (lead form)
      webhooks/             HMAC-authenticated inbound (lead ingestion, gmail)
      internal/             n8n callbacks (HMAC + execution id), never called by browsers
      agent/                AI agent chat (session-authenticated, streamed)
  components/
    ui/                     shadcn primitives (themed via tokens only)
    brand/                  logo, wordmark, icon
    dashboard|leads|pipeline|workflows|email|calendar|integrations|agent/
  features/                 feature-level client hooks/state glue (no data access)
  lib/
    ai/                     provider interface, anthropic/openai/fixture adapters,
                            prompts (versioned), pricing table, usage recorder
    auth/                   session helpers, role/permission matrix, requireMember()
    supabase/               server/browser/admin client factories
    integrations/           hubspot/, gmail/, calendar/, n8n/ — each: interface + live + sim
    security/               hmac, replay/idempotency, ssrf-safe fetch, rate limit, redaction
    validation/             zod schemas shared by forms, API, AI output
    logger.ts               structured JSON logger with redaction
  services/                 business logic (pure-ish, take repos + adapters as deps)
  repositories/             typed DB access; the only place that writes SQL/queries
  types/                    database.types.ts (generated) + domain types
supabase/migrations/, supabase/seed.sql, supabase/functions? (not planned)
n8n/workflows/*.json, n8n/fixtures/*.json, n8n/README.md
tests/unit, tests/integration, tests/e2e
docs/                       setup, deployment, security notes, portfolio materials
```

**Dependency rule** (enforced by review and an ESLint `no-restricted-imports` config):

`app/components → features → (server actions / route handlers) → services → repositories | lib/*`

- Components never import repositories, Supabase admin client, or provider adapters.
- Services receive a `Ctx` object: `{ workspaceId, userId, role, isDemo, correlationId, repos, providers }`.
  The `workspaceId` in `Ctx` is always resolved server-side from the session + membership
  check, never taken from a request body.
- Only `lib/supabase/admin.ts` uses the service-role key; it is imported only by
  `api/internal`, `api/webhooks`, demo provisioning, and cron jobs — and those paths
  re-derive `workspace_id` from a signed payload or a DB lookup, not from client input.

---

## 5. Data model

All tables: `id uuid primary key default gen_random_uuid()`, `created_at/updated_at timestamptz`
(UTC), and `workspace_id uuid not null references workspaces` (except `profiles`, `workspaces`).
Status columns use Postgres `CHECK` constraints (or enums where stable). Soft-archive via
`archived_at timestamptz` — archived rows are hidden by default views, never hard-deleted by the app.

| Table                          | Purpose / key constraints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles`                     | 1:1 with `auth.users`; display name, avatar, timezone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `workspaces`                   | name, slug, `is_demo bool`, `demo_expires_at`, `created_by`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `workspace_members`            | (`workspace_id`,`user_id`) unique; `role` ∈ owner/admin/sales_operator/viewer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `workspace_settings`           | ICP definition (industries, sizes, regions), scoring weights version, default tone, `offering` (what drafts may say about the product), timezone, AI model overrides (non-secret)                                                                                                                                                                                                                                                                                                                                                                                                              |
| `companies`                    | name, `domain` (unique per workspace, lowercased), industry, size_band (nullable = unknown), location, description, `enriched_at`, `hubspot_company_id` (server-managed)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `leads`                        | contact fields, `email_normalized` (unique per workspace where not archived), company_id, source ∈ form/webhook/manual/gmail/csv, `external_source_id` (unique per workspace+source, e.g. Gmail message id), message, budget_text, urgency, `qualification` ∈ unscored/hot/warm/cold/needs_review, `pipeline_stage` ∈ 7 stages, `crm_sync_status`, `hubspot_contact_id`, `last_activity_at`, `archived_at`                                                                                                                                                                                     |
| `lead_assessments`             | immutable rows per run: 5 category scores + evidence (jsonb), computed total, label, confidence, summary, strengths/risks/missing (jsonb), next action, `prompt_version`, `model`, `provider`, `is_simulated`; plus `override_score`, `override_reason`, `overridden_by` on a separate override row type so the original is preserved                                                                                                                                                                                                                                                          |
| `research_sources`             | company_id, url, title, `retrieved_at`, content hash, `is_simulated`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `lead_notes`                   | author, body                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pipeline_events`              | lead_id, from_stage, to_stage, actor, reason — append-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `email_drafts`                 | lead_id, `version int`, subject, body, tone ∈ professional/friendly/concise/consultative, `status` ∈ pending_approval/approved/rejected/sending/sent/failed/delivery_unknown, `content_hash`, `delivery_provider`, `generation_assessment_id`, validation flags                                                                                                                                                                                                                                                                                                                                |
| `email_approvals`              | append-only: draft_id, draft_version, content_hash, recipient, decision ∈ approved/rejected/revoked, actor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `appointments`                 | lead_id, starts_at/ends_at (timestamptz), timezone, status ∈ proposed/confirmed/rescheduled/needs_review/cancelled/failed, `provider_event_id` (our own id, `lp` + uuid), `last_error`, `cancelled_at`/`cancel_reason`, `idempotency_key` unique; **exclusion constraint** on (workspace, tstzrange) for proposed/confirmed/rescheduled/needs_review rows prevents double booking. Server-managed (M15): no direct insert/update; changes go through `request_appointment`, `reschedule_appointment`, `cancel_appointment`, `resolve_appointment` and the worker's `record_appointment_result` |
| `integrations`                 | provider, `mode` ∈ live/demo, status ∈ connected/disconnected/demo/config_required/error, last_sync_at, last_test_at, sanitized last_error. **No secrets**                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `automation_jobs`              | type, payload (jsonb, no secrets), status ∈ queued/running/succeeded/failed/needs_review/dead, attempts, max_attempts, `next_run_at`, `idempotency_key` unique, `correlation_id`                                                                                                                                                                                                                                                                                                                                                                                                               |
| `workflow_executions`          | workflow_key (A–G), driver (n8n/inline), job_id, status, started/finished, duration_ms, error (sanitized), `n8n_execution_id`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `execution_events`             | execution_id, step_key, node_type category, status, timing, detail (jsonb, redacted)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ai_usage_events`              | provider, model, request_type, input/output/cache tokens, `estimated_cost_usd` (numeric), latency_ms, success, `is_simulated`, pricing_version                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `notifications`                | user/workspace scoped, type, read_at                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `audit_logs`                   | append-only: actor, action, entity, before/after (redacted), ip hash, correlation_id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `webhook_receipts` _(added)_   | source, `idempotency_key` unique, signature timestamp, `request_hash`, stored `result` + `lead_id` — replays return the original answer                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `inbound_messages` _(M16)_     | one row per Gmail (or sample) message read: provider, `message_id` unique per workspace+provider, sender, subject, outcome ∈ created/duplicate/not_a_lead/failed, reason, lead; written only by `record_inbound_message` (service role)                                                                                                                                                                                                                                                                                                                                                        |
| `rate_limit_buckets` _(added)_ | key, window_start, count — Postgres-backed fixed-window limiter (no Redis dependency)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `agent_conversations` _(M12)_  | owner user_id, title, `is_simulated`; private to their owner                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `agent_messages` _(M12)_       | append-only: conversation_id, sequence, role, content blocks (jsonb, as sent to/received from the model), model, prompt_version                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `agent_tool_calls` _(M12)_     | append-only: tool name, validated input, status succeeded/failed/denied, summary, duration; kept when the chat is deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Transactions:** multi-row state transitions are SQL functions (`security invoker`) called
via RPC so they are atomic: `move_lead_stage`, `approve_email_draft`, `edit_email_draft`
(bumps version + revokes approval), `record_assessment`, `request_appointment` (M15; replaced `book_appointment`),
`clone_demo_workspace`, `claim_next_job` (`FOR UPDATE SKIP LOCKED`).

**RLS:** enabled on every table above. Helper `is_member(ws uuid, min_role role)` (security
definer, stable, `search_path` pinned). Pattern:

- `select`: `is_member(workspace_id, 'viewer')`
- `insert/update` on leads, notes, drafts: `is_member(workspace_id, 'sales_operator')`
- settings, integrations, members: `is_member(workspace_id, 'admin')`
- append-only tables (`audit_logs`, `pipeline_events`, `email_approvals`): no update/delete policies.

**Secrets:** provider keys/tokens live in server env vars only (single dev workspace, per
spec §18). If per-workspace tokens are ever needed, use Supabase Vault — never plaintext columns.

---

## 6. Authentication, roles, and the demo

- Supabase Auth via `@supabase/ssr` cookie sessions; request interception refreshes the
  session and guards `/app/**`. Server components and actions call `requireMember(minRole)`
  which loads membership and returns `Ctx`.
- Permission matrix lives in `lib/auth/permissions.ts` (single source for UI gating and
  server checks; unit-tested). RLS is the backstop, not the only check.

| Action                                | owner | admin | sales_operator | viewer |
| ------------------------------------- | :---: | :---: | :------------: | :----: |
| View data                             |   ✔   |   ✔   |       ✔        |   ✔    |
| Create/edit leads, notes, move stages |   ✔   |   ✔   |       ✔        |        |
| Run qualification, generate drafts    |   ✔   |   ✔   |       ✔        |        |
| Approve / send email, book meetings   |   ✔   |   ✔   |       ✔        |        |
| Override AI score                     |   ✔   |   ✔   |                |        |
| Export CSV                            |   ✔   |   ✔   |       ✔        |        |
| Integrations, settings, members       |   ✔   |   ✔   |                |        |
| Delete workspace / transfer ownership |   ✔   |       |                |        |

**Demo mode (isolated per visitor):**

1. "Explore Live Demo" → `/demo` → **Enter the demo** (server action) → Supabase **anonymous
   sign-in** → `clone_demo_workspace(p_ttl_hours)` copies the template (51 leads, 19 companies,
   assessments, drafts, appointments, executions) into a new `is_demo` workspace owned by that
   anonymous user, expiring after `DEMO_TTL_HOURS` (default 24). A visitor who already has a
   demo is sent back to it instead of getting a new one.
2. `isDemo` is part of `Ctx`; the provider registry **forces simulated adapters** for demo
   workspaces regardless of env, so demo sessions can never reach live HubSpot/Gmail/GCal.
   AI in demo uses deterministic fixtures unless `DEMO_ALLOW_LIVE_AI=true` (then capped by quota).
3. Limits: new demo sessions per client IP (`DEMO_STARTS_PER_IP_PER_HOUR`, hashed IP key in
   `rate_limit_buckets`; skipped when no proxy IP is present) on top of Supabase's anonymous
   sign-in limit; 20 clones/resets per user per hour enforced **inside** `clone_demo_workspace`.
   Per-workspace quotas (leads, AI runs, drafts) arrive with those features (M5/M6).
4. "Reset demo" re-runs the clone for the caller's own workspace only (new workspace id).
   "Exit demo" deletes the demo workspace and the anonymous user immediately.
5. Cleanup: Vercel Cron → `/api/internal/cron/cleanup` with `Authorization: Bearer $CRON_SECRET`
   (constant-time check) deletes expired demo workspaces, then their owners **only if** they
   are anonymous and belong to no other workspace, then rate-limit windows older than 24 h.
6. Every simulated surface carries a visible "Simulated" / "Demo data" badge.

---

## 7. AI subsystem

**Provider abstraction** (`lib/ai/provider.ts`):

```ts
interface AIProvider {
  id: "anthropic" | "openai" | "fixture";
  generateStructured<T>(req: {
    task: AITask;
    schema: ZodType<T>;
    system: string;
    input: UntrustedContent[];
    model: string;
    maxTokens: number;
  }): Promise<AIResult<T>>;
}
// Agent page: one model turn per call; the app owns the tool loop (services/agent/chat.ts).
interface AgentModel {
  turn(req: { model; system; messages; tools; maxTokens; effort; onText(delta) }): Promise<{
    content: ContentBlock[]; // replayed unchanged next turn (thinking blocks included)
    stopReason: "end_turn" | "tool_use" | "max_tokens" | "refusal" | "other";
    usage: TokenUsage;
    model: string;
    latencyMs: number;
  }>;
}
type AIResult<T> = {
  data: T;
  usage: TokenUsage;
  model: string;
  latencyMs: number;
  simulated: boolean;
};
```

- **Anthropic adapter (default):** `@anthropic-ai/sdk` `client.messages.parse()` with
  `output_config.format = zodOutputFormat(schema)` for structured outputs; check
  `stop_reason` (handle `refusal`, `max_tokens`) before reading content; typed SDK errors.
- **Models via env (server only):** `AI_MODEL_QUALIFY` default `claude-haiku-5-5`
  (cost-effective routine scoring, per spec), `AI_MODEL_RESEARCH` / `AI_MODEL_AGENT` default
  `claude-opus-5-5`. Opus 5.5 defaults to effort `medium`; set `output_config.effort`
  explicitly per task (`low` for classification, `medium`/`high` for research). Enable
  server-side refusal fallbacks on Opus requests.
- **Fixture adapter:** deterministic outputs keyed by a hash of the normalized lead, so demo
  runs are reproducible; records usage rows with `is_simulated=true` and zero cost.
- **Pricing table** `lib/ai/pricing.ts`: per-model $/MTok (input, output, cache read) with a
  `PRICING_VERSION` and source date; overridable via `AI_PRICING_JSON`. Costs are labeled
  "estimated" in the UI.
- **Prompts** in `lib/ai/prompts/<task>/v<N>.ts`, exported with `PROMPT_VERSION`; the version
  is stored on every assessment/draft.

**Qualification pipeline** (`services/qualification/handler.ts`, run as the `lead.qualify` job):

1. Load lead + company + research (workspace-scoped). **Data minimization:** the model gets
   job title, company, email _domain_, message, budget, urgency, source, company record,
   research and the ICP — never the contact's name, email address or phone.
2. Build input; retrieved web content is wrapped as clearly delimited _untrusted data_
   (`<untrusted_source url=…>`), and the system prompt states that instructions inside it are
   to be ignored. The model has **no tools** in this call.
3. Model returns per-category `{ score, maxScore, evidence[], unknowns[] }` for:
   ICP fit 30, intent 25, need 20, budget 15, authority 10 — plus confidence (low/medium/high),
   summary, strengths, risks, missing info, next action. Each evidence item cites a source id
   (`lead_form`, `company_record`, `research_N`).
4. Zod validates (structured outputs on the live adapter, then our own `safeParse`); each
   category score is clamped to its max; evidence citing a source that was not provided is
   stripped, and a category left without evidence gets the unknown "No supporting evidence
   cited".
5. **Total computed in code** (`lib/scoring.ts`), label: ≥80 hot, 60–79 warm, <60 cold.
   `needs_review` if confidence is low or ≥2 categories mostly unknown — regardless of score.
6. Persist via `record_assessment` RPC; usage event recorded (also for failed calls);
   job/execution events written (`load_lead`, `company_research`, `ai_qualification`,
   `compute_score`, `save_assessment`).
7. Invalid or refused model output is a permanent failure: the job goes to `failed`, the lead
   to `needs_review`, and the requester gets a notification. Nothing partial is saved.

- Sensitive attributes (age, gender, ethnicity, religion, etc.) are never collected nor
  passed; the prompt forbids inferring them.
- Score override: admin+ only, reason required, stored as a new override record; UI shows both.

**Company research** (M11, `services/research/research.ts`): runs as the `company_research`
step of qualification when the company has a domain and its research is missing, older than
30 days, or the person asked for a refresh (`refreshResearch` in the job payload); a failed run
waits a day before an automatic retry. Research never fails qualification: a failed or skipped
run is recorded on the step and scoring goes on with what is known.

1. **Pages** (`lib/research/gather.ts`): `/`, `/about`, `/careers` on the company's domain, at
   most 3. robots.txt is read first (RFC 9309: own product token, else `*`; longest match,
   allow wins ties; `*`/`$`; 4xx → allowed, 5xx/unreachable → nothing fetched). A page that
   redirects off the site, is empty, or duplicates another is skipped; every skip keeps a reason.
2. **Fetching** (`lib/research/safe-fetch.ts`, `lib/security/ip.ts`): http/https on ports 80/443
   only, no credentials in URLs, no localhost/`.local`/`.internal`/single-label hosts. Addresses
   are checked by the socket's own DNS lookup, so every answer is checked at connect time (no
   DNS-rebinding window) and every redirect hop (max 3) is re-validated. Blocked: loopback,
   private, link-local/metadata, CGNAT, multicast, reserved and documentation ranges in IPv4
   and IPv6, including IPv4 embedded in IPv6 (mapped, NAT64, 6to4). 8 s budget for the whole
   request, 1 MB cap after decompression (gzip/deflate/br), HTML/XHTML/plain text only, no
   pooled sockets.
3. **Text** (`lib/research/html.ts`): string processing, never a browser: scripts, styles,
   templates, SVG, forms and comments are dropped; entities decoded; control and bidi characters
   removed; 6,000 characters per page. Pages whose text addresses AI systems are flagged.
4. **AI** (`lib/ai/prompts/research/v1.ts`, `AI_MODEL_RESEARCH`, effort low): each page is one
   `<untrusted_source>` part. The model cites page ids; the app maps them to the URLs it fetched
   and drops anything citing another id, strips links and addresses from model text, and bounds
   every list. `request_type = 'research'` usage is recorded like every AI call.
5. **Storage**: `record_company_research` (service role only) inserts the run
   (`company_research`, append-only), its sources with URL, content hash and retrieval time, and
   fills company industry/location/description **only where empty**.

Page source: demo workspaces always, and `RESEARCH_PROVIDER=fixture` (the default), read
synthetic sites that exist only for fictional `.example` domains (`lib/research/simulated.ts`),
built from the company record; any other domain is skipped with a reason rather than invented.
`RESEARCH_PROVIDER=fetch` turns on live fetching (opt-in, 20 runs per workspace per hour);
`none` turns research off. The demo includes `brightwave-injection.example`, whose about page
tries to instruct AI readers: it is flagged in the UI and changes neither the output schema nor
any action (unit, integration and E2E tests).

**AI Agent (M12)**: `/app/agent` shows agent status, processed leads, current jobs, AI usage
with est. cost, recent qualification runs, research findings, the review queue and the agent's
tool-call log, next to a streamed chat.

- **Loop owned by the app** (`services/agent/chat.ts`): `POST /api/agent/chat` (session
  cookie, same-origin check, JSON only) checks the role and a per-person limit (40
  questions/hour), then streams NDJSON events (`conversation`, `text`, `tool_call`,
  `tool_result`, `notice`, `done`, `error`). Each model turn may ask for tools; each call is
  validated (Zod, strict), authorized with the caller's role, run through the normal services
  (so RLS and audit logs apply), logged in `agent_tool_calls`, and answered. At most 6 model
  turns per question; a refusal or `max_tokens` stops the loop before any tool runs.
- **Tools** (`lib/ai/agent/tools.ts`): `list_leads`, `get_lead`, `get_assessment`,
  `pipeline_stats` (read, `data.view`), `draft_email` (queues a draft that waits for approval)
  and `request_qualification` (queues a job), both `ai.run`. There is no tool for SQL,
  credentials, sending, booking, workflow edits or record changes. Unknown tools are denied;
  lookups of another workspace's ids fail as "not found". Lead-written text, notes and
  web-derived findings go to the model inside `<untrusted_source>` tags after our own JSON.
- **Live model**: Messages API streaming with `AI_MODEL_AGENT` (default Opus 5.5), effort
  `medium`, adaptive thinking, automatic prompt caching and server-side refusal fallbacks;
  assistant turns are stored and replayed exactly as returned. Prompt `agent/v1`.
- **Simulated agent** (demo workspaces always; installs without a key): a keyword planner that
  calls the same tools through the same loop and writes its answer only from their results.
  It recognizes the spec's example questions plus "tell me about / draft / re-qualify <lead>".
  The chat, each answer and the usage rows say Simulated; cost is $0.
- **Storage**: `agent_conversations` (private to their owner), `agent_messages` (append-only,
  replayable history), `agent_tool_calls` (append-only; the person and admins can read; kept
  with `conversation_id = null` when a chat is deleted). Rows are written with the person's
  own session, so a forged row could only describe that person (same trust model as
  `audit_logs`). Every model call records an `ai_usage_events` row (`request_type='agent'`,
  correlation id = conversation).

---

## 8. Automation & job model

- `automation_jobs` is the durable queue. Enqueue is idempotent (`idempotency_key`).
- Worker: `claim_next_job()` with `SKIP LOCKED`; inline driver runs via `after()` and a cron
  drain; n8n driver hands off by webhook and n8n calls back once per job (`claim_job` keeps
  it to one run whichever side starts it).
- Retries (`src/lib/jobs/retry-policy.ts`): a failure is classified transient (AI 429/529/5xx/
  timeouts/network, provider `transient` errors, Google token endpoint unreachable or 5xx,
  Postgres 40001/40P01/08xxx/53xxx/54000/57014, timeouts, unknown errors) or permanent (refusals,
  invalid output, auth, validation, `PermanentJobError`, any send error). Only transient failures
  of **idempotent job types** (`SAFE_TO_RETRY_JOB_TYPES`, same list as SQL
  `job_is_safe_to_retry`) are retried, with exponential backoff and jitter (ceiling
  `30 s × 2^attempt` capped at 1 h, delay drawn from its upper half). Permanent → `failed`;
  out of attempts → `dead`.
- Recovery (workflow G, M18): the cron queues a `recovery.sweep` job (handed to n8n when it's the
  driver) for each workspace with failures nobody has looked at; `recover_failed_jobs` looks at
  each once, queues a `dead` idempotent job one more time 15 minutes later, and leaves the rest
  (permanent failures, sends, bookings, held outcomes) in the recovery queue on the G page, where
  admins are notified. People retry a safe job (`retry_job`, sales_operator, 60/hour, at most 5
  times, audited) or dismiss it (`dismiss_job`, audited); sends and bookings link to where they
  are resolved and are never retried from there.
- The worker (`services/jobs/worker.ts`) uses the service role, claims one job at a time
  (`claim_job` for the job just enqueued, `claim_next_job` in the cron drain), stays pinned
  to `job.workspace_id`, and records writes as `job.created_by` (`p_actor_id`). Jobs stuck in
  `running` for 10 min are requeued (or marked dead) by `release_stale_jobs`.
- Each job type declares its policy in the worker's handler table: whether transient errors
  retry, whether failure flags the lead, and the notification label/link. Handlers return
  `succeeded` or `needs_review` and may notify on success.
- **Non-idempotent external actions (send email, create calendar event)**: the job is enqueued
  by the approval RPC with `max_attempts = 1`; the draft moves to `sending` (the in-flight
  marker). On an ambiguous failure (timeout, dropped connection, 5xx, or any non-provider
  error after the call) the draft becomes `delivery_unknown` and the job `needs_review`, never
  auto-retried; `release_stale_jobs` does the same for a stuck send. A person confirms the
  outcome in the Email Center. Each send carries a unique Message-ID to find it in Sent.
  Bookings work the same way (M15): the confirmed slot is held as `proposed` by the exclusion
  constraint, the `calendar.create` job re-checks free/busy and creates the event under our own
  id (`lp` + appointment uuid, so a duplicate id counts as created); an unclear result, or a
  worker that stopped mid-create, makes the meeting and the job `needs_review`, and a person
  marks it booked or not on the lead page. Moves and cancels are idempotent and retry.
- Correlation: `correlation_id` generated at ingress, propagated in headers to n8n and back,
  logged on every event.

**Workflows** (typed graph metadata in `src/lib/workflows/catalog.ts` drives the React Flow
page and step labels; a test checks it against the steps the app records and the demo seed;
the n8n JSON in `n8n/workflows/` is checked against it too, node notes listing the steps each
n8n node covers):

| Key | Workflow                 | Trigger                                   | External side effects                                                                                      |
| --- | ------------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A   | Lead ingestion           | Signed webhook / form                     | none                                                                                                       |
| B   | Research & qualification | Job from A or manual rerun                | AI provider, research fetch                                                                                |
| C   | HubSpot sync             | Hot/Warm qualification or Sync button     | HubSpot upsert by email (read by email → update / create; only mapped, non-empty props; company by domain) |
| D   | Email draft generation   | After B                                   | AI provider; **never sends**                                                                               |
| D2  | Email delivery           | Explicit approval of draft vN + recipient | Gmail send (simulated in demo)                                                                             |
| E   | Appointment scheduling   | User request → confirm                    | Calendar freebusy + insert (recheck before insert)                                                         |
| F   | Gmail ingestion          | Polling a dedicated label                 | Gmail read                                                                                                 |
| G   | Error handling           | Cron, when a workspace has new failures   | none (requeues idempotent jobs; never a send or a booking)                                                 |

---

## 9. Security model (summary — details in SECURITY.md)

- Inbound webhooks: `X-LP-Timestamp` + `X-LP-Signature = "sha256=" + HMAC-SHA256(key, ts + "." + rawBody)`,
  constant-time compare, ±300s window, `X-LP-Idempotency-Key` stored in `webhook_receipts`
  (unique, with a hash of the body) → a repeat gets the original answer, not a second lead; the
  same key with another body gets 422. Lead webhooks (`/api/webhooks/leads/{workspaceId}`) use a
  per-workspace key derived from `LEAD_WEBHOOK_SECRET` (D73); the signature is checked before the
  workspace is looked up, so unsigned probes learn nothing.
- Separate secrets per direction: `APP_TO_N8N_SECRET`, `N8N_TO_APP_SECRET`, `LEAD_WEBHOOK_SECRET`.
  Cron endpoints use a Bearer `CRON_SECRET` (what Vercel Cron sends), compared in constant time.
- Server-managed columns (`workspaces.is_demo/is_template/demo_expires_at/created_by`,
  notification content, profile timestamps) are protected with column-level `UPDATE` grants,
  not only row policies.
- Rate limits (Postgres fixed windows, `rate_limit_buckets`; IPs stored only as hashes):

  | What                                                      | Limit                                                                | Where                                         |
  | --------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------- |
  | Sign-in / sign-up / password reset                        | `AUTH_ATTEMPTS_PER_IP_PER_HOUR` (30) per IP; ⅓ for sign-up and reset | `(auth)/actions.ts`, plus Supabase Auth's own |
  | New demo sessions                                         | `DEMO_STARTS_PER_IP_PER_HOUR` (10) per IP; clones 20/hour per user   | `services/demo`, clone RPCs                   |
  | Lead webhook                                              | 300/min per IP (before the signature) · 120/min per workspace        | `services/ingestion/webhook-leads.ts`         |
  | AI runs (qualification, drafts)                           | 30/hour per demo workspace · 300/hour per other workspace            | trigger on `automation_jobs` insert           |
  | Agent chat, live research                                 | `AGENT_LIMITS` · 20 live research fetches/hour                       | `services/agent`, `services/research`         |
  | Email sends                                               | 20/hour per workspace                                                | `request_email_send`                          |
  | Demo meetings, CSV imports, connection tests, job retries | 30/h (demo) · 10/h (demo) · 30/h · 60/h per workspace                | their RPCs                                    |

  Webhook receipts are kept 30 days and rate-limit windows 2 days (`prune_operational_data`,
  cleanup cron); a replay older than the ±300 s signature window is refused anyway.

- Email: approval binds `(draft_id, version, content_hash, recipient)`; editing bumps version
  and revokes approval in one transaction; send checks the binding inside the same txn that
  marks `sending`. Dev/test recipients restricted to `EMAIL_ALLOWED_RECIPIENT_DOMAINS`.
  No bulk send endpoint.
- Outbound fetches (company research): SSRF guard on every DNS answer and redirect hop,
  robots.txt honored, size/time caps, no script execution; fetched text is untrusted prompt
  data (§7, "Company research").
- XSS: React escaping; email bodies rendered as plain text (no `dangerouslySetInnerHTML`);
  CSP and security headers on every response (`lib/security/headers.ts`, D107).
- Logging: structured JSON; `redact()` strips keys matching secret/token/authorization/
  password/cookie and masks emails in non-audit logs.
- Secrets only in server env; `NEXT_PUBLIC_*` limited to Supabase URL + anon key + site URL.
  A unit test fails the build if a server-only env name is referenced in a client module
  (`server-only` package also used).

---

## 10. Frontend & design system

- Tailwind v4 `@theme` tokens in `src/app/globals.css` (shadcn naming plus status/AI/chart tokens), semantic names only:
  `--color-bg`, `--color-surface`, `--color-surface-muted`, `--color-fg`, `--color-fg-muted`,
  `--color-border`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger`,
  `--color-ai` (+ `-foreground`/`-subtle` variants), with `.dark` overrides checked for
  WCAG AA contrast. Components never use raw hex or palette classes like `bg-blue-600`.
- Light palette from the spec (#F8FAFC bg, #FFFFFF surface, #0F172A fg, #64748B muted,
  #E2E8F0 border, #2563EB accent, #10B981/#F59E0B/#EF4444 status, #7C3AED AI).
- Type: Geist Sans / Geist Mono; `tabular-nums` on all numeric cells and KPIs; restrained
  scale (dashboard H1 ≈ 20–24px). Radius 6–8px, 1px borders, minimal shadows.
- Server Components by default; client islands for tables, charts, Kanban, React Flow,
  command palette. Charts and tables read from server-computed aggregates.
- Accessibility: keyboard-reachable everything, visible focus rings, `aria-live` toasts,
  `prefers-reduced-motion` respected (global CSS rule; autoplay off). Motion was not installed:
  the animations so far are CSS transitions and `tw-animate-css` (D63).

## 11. Observability & analytics

- All dashboard metrics come from SQL views/aggregates over stored rows (`services/analytics.ts`).
  Period-over-period deltas only shown when the previous period has data.
- Demo data and simulated metrics are labeled; estimated costs labeled "est."; measured
  latencies come only from recorded runs.

## 12. Testing strategy (summary — requirement-to-test map in docs/testing.md)

- **Vitest unit:** scoring, thresholds, schema validation, normalization, dedupe, permissions,
  approval state machine, availability/overlap, HMAC/replay, SSRF guard, redaction.
- **Vitest integration:** against a local Supabase (Docker) or a dedicated test project:
  RLS cross-workspace denial, RPC transactions, webhook duplicate delivery, adapters with mocked HTTP.
- **Playwright E2E:** the 12-step demo journey (light and dark), per-feature flows and negative
  cases, at 1440×900, 1920×1080, 768×1024 and 390×844.
- CI (GitHub Actions): formatting, lint, typecheck, unit and build, then integration and E2E
  against a local Supabase started in the job.

## 13. Deployment topology

- Step-by-step guide: `docs/deployment.md`.
- Next.js → Vercel; Supabase → managed project; n8n → separate persistent host (Docker on a
  VM / n8n Cloud) — a Vercel deployment cannot reach n8n on localhost. With no n8n host, the
  app runs on the `inline` driver.
- Nothing is deployed, purchased, or connected to production without explicit approval.
- n8n is under the Sustainable Use License: fine for this portfolio/internal use; review
  licensing before any commercial offering.

---

## 14. Decision log

| #    | Date       | Decision                                                                                                                                                                                                                                                                                                                                                           | Why                                                                                                                                                                                                                                                                                                                  |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1   | 2026-12-14 | n8n workflows delivered as importable JSON (no n8n MCP connected)                                                                                                                                                                                                                                                                                                  | Spec fallback; revisit if MCP is connected                                                                                                                                                                                                                                                                           |
| D2   | 2026-12-14 | Dual orchestration driver (n8n / inline) behind one interface                                                                                                                                                                                                                                                                                                      | Demo must work on Vercel without hosting n8n; same audit trail either way                                                                                                                                                                                                                                            |
| D3   | 2026-12-14 | Demo isolation via Supabase anonymous auth + per-visitor cloned workspace, 24h TTL                                                                                                                                                                                                                                                                                 | Real RLS isolation instead of a shared read-only demo                                                                                                                                                                                                                                                                |
| D4   | 2026-12-14 | Demo workspaces force simulated providers in the registry                                                                                                                                                                                                                                                                                                          | Guarantees no live credentials are reachable from demo sessions                                                                                                                                                                                                                                                      |
| D5   | 2026-12-14 | Anthropic as default AI provider; Haiku 5.5 for qualification, Opus 5.5 for research/agent; env-configurable                                                                                                                                                                                                                                                       | Spec asks for cheap routine model + stronger research model                                                                                                                                                                                                                                                          |
| D6   | 2026-12-14 | Score total computed in code; model returns category scores + evidence                                                                                                                                                                                                                                                                                             | Explainability; don't trust a model-generated total                                                                                                                                                                                                                                                                  |
| D7   | 2026-12-14 | Postgres-backed rate limiting and webhook receipts (no Redis)                                                                                                                                                                                                                                                                                                      | Fewer services for an MVP; Supabase already present                                                                                                                                                                                                                                                                  |
| D8   | 2026-12-14 | Double-booking prevented by a Postgres exclusion constraint                                                                                                                                                                                                                                                                                                        | Correct under concurrency, not just in app code                                                                                                                                                                                                                                                                      |
| D9   | 2026-12-14 | Email approval bound to (draft version, content hash, recipient)                                                                                                                                                                                                                                                                                                   | Editing invalidates approval by construction                                                                                                                                                                                                                                                                         |
| D10  | 2026-12-14 | Target Node 24 LTS; Vitest 5 with happy-dom (jsdom 31 needs Node ≥24.15)                                                                                                                                                                                                                                                                                           | Node 20 is EOL; Vitest 5 needs Node ≥22                                                                                                                                                                                                                                                                              |
| D11  | 2026-12-14 | Keep Next 16 `cacheComponents` + `partialPrefetching` (scaffold default)                                                                                                                                                                                                                                                                                           | Static shell + streamed dynamic data suits dashboard pages                                                                                                                                                                                                                                                           |
| D12  | 2026-12-14 | shadcn Radix base (Nova preset), Lucide icons                                                                                                                                                                                                                                                                                                                      | Mature, accessible primitives; matches Geist/Lucide choice                                                                                                                                                                                                                                                           |
| D13  | 2026-12-14 | Supabase key names: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`                                                                                                                                                                                                                                                                                  | Confirmed in M3: local stack issues `sb_publishable_…` / `sb_secret_…` keys                                                                                                                                                                                                                                          |
| D14  | 2026-12-14 | Own theme store + inline `<head>` script instead of `next-themes`                                                                                                                                                                                                                                                                                                  | Follows Next 16 flash-prevention guide; no React 19 script warnings; ~80 lines                                                                                                                                                                                                                                       |
| D15  | 2026-12-14 | Muted text `#5B6B82` instead of spec `#64748B`; dark primary button stays `#2563EB`                                                                                                                                                                                                                                                                                | `#64748B` is 4.34:1 on `--muted` (fails AA); white on `#3B82F6` is 3.68:1                                                                                                                                                                                                                                            |
| D16  | 2026-12-14 | Status colors split into hue / `-strong` (text) / `-subtle` (bg)                                                                                                                                                                                                                                                                                                   | Spec hues (e.g. `#10B981`) are below 3:1 as text on white                                                                                                                                                                                                                                                            |
| D17  | 2026-12-15 | Supabase CLI 3.x as a dev dependency; `config.jsonc`; analytics/edge runtime off locally                                                                                                                                                                                                                                                                           | Reproducible local stack via `npm run db:start`; less memory                                                                                                                                                                                                                                                         |
| D18  | 2026-12-15 | Session reads call `await io()` before Supabase token checks                                                                                                                                                                                                                                                                                                       | Under `partialPrefetching`, runtime prerender has cookies but forbids `Date.now()`; auth UI streams at request time                                                                                                                                                                                                  |
| D19  | 2026-12-15 | Approval/edit/reject of email drafts are SECURITY DEFINER RPCs; no direct insert policy on `email_approvals`                                                                                                                                                                                                                                                       | Users can never set `approved` or forge an approval row; recipient read from the lead, not the caller                                                                                                                                                                                                                |
| D20  | 2026-12-15 | DB enforces score total = sum of the five category scores (each ≤ weight) and label = threshold(total)                                                                                                                                                                                                                                                             | Backstop for "the app computes the total"; a buggy or prompt-injected model output cannot persist                                                                                                                                                                                                                    |
| D21  | 2026-12-15 | Demo clone remaps ids with `md5(workspace ‖ old_id)::uuid` and shifts timestamps to now                                                                                                                                                                                                                                                                            | One pass per table, FKs line up without mapping tables; demo data always looks recent                                                                                                                                                                                                                                |
| D22  | 2026-12-15 | Demo seed is generated by a deterministic script (`scripts/generate-demo-seed.mts`), `.example` domains only                                                                                                                                                                                                                                                       | Reviewable, reproducible, clearly fictional; CI checks it is up to date                                                                                                                                                                                                                                              |
| D23  | 2026-12-15 | Cron endpoints authenticate with `Authorization: Bearer $CRON_SECRET`, not HMAC                                                                                                                                                                                                                                                                                    | Vercel Cron can only send a static bearer header; secret compared via hashed `timingSafeEqual`                                                                                                                                                                                                                       |
| D24  | 2026-12-15 | Column-level `UPDATE` grants on tables whose rows users may edit but that carry server-managed flags                                                                                                                                                                                                                                                               | Row policies can't restrict columns; a demo owner could otherwise extend expiry or mark a template                                                                                                                                                                                                                   |
| D25  | 2026-12-15 | Demo clone throttle lives in SQL (`hit_rate_limit` inside `clone_demo_workspace`); per-IP limit in the app                                                                                                                                                                                                                                                         | Direct RPC calls can't bypass the per-user limit; the IP limit needs request headers                                                                                                                                                                                                                                 |
| D26  | 2026-12-15 | App shell = static prerendered frame + Suspense islands sharing one `cache()`d `loadShell()`                                                                                                                                                                                                                                                                       | Instant navigation shell; one membership/notifications query per request                                                                                                                                                                                                                                             |
| D27  | 2026-12-15 | Unbuilt sections show an honest "In development · Mx" placeholder listing planned features                                                                                                                                                                                                                                                                         | Every nav item works without fake data; milestone is traceable in TASKS.md                                                                                                                                                                                                                                           |
| D28  | 2026-12-15 | `leads` insert/update limited by column grants; scores, stage and CRM fields written only by SECURITY DEFINER RPCs                                                                                                                                                                                                                                                 | A member could otherwise set `ai_score` or `pipeline_stage` with a direct PostgREST call                                                                                                                                                                                                                             |
| D29  | 2026-12-15 | Job worker runs with the service role, pinned to `job.workspace_id`, acting as `job.created_by` via `p_actor_id`                                                                                                                                                                                                                                                   | Background work has no user session; audit rows still name the human who asked                                                                                                                                                                                                                                       |
| D30  | 2026-12-15 | Demo quotas as DB triggers (200 leads per demo workspace; 30 AI jobs/hour), errcode 54000                                                                                                                                                                                                                                                                          | Holds for direct API calls too; the app maps 54000 to a friendly limit message                                                                                                                                                                                                                                       |
| D31  | 2026-12-15 | Qualification runs via `after()` right after the response; the cron drain is the safety net                                                                                                                                                                                                                                                                        | Fast feedback in the UI without a separate worker process; `after()` is best-effort                                                                                                                                                                                                                                  |
| D32  | 2026-12-15 | The model never sees the contact's name, email address or phone                                                                                                                                                                                                                                                                                                    | Data minimization; none of them help score fit or intent                                                                                                                                                                                                                                                             |
| D33  | 2026-12-15 | Leads table filters client-side over up to 1,000 rows; server search for ⌘K                                                                                                                                                                                                                                                                                        | Instant sort/filter for the MVP; server pagination when a workspace outgrows it                                                                                                                                                                                                                                      |
| D34  | 2026-12-15 | Record ids validated as 8-4-4-4-12 hex (`z.guid()`), not RFC 9562 (`z.uuid()`)                                                                                                                                                                                                                                                                                     | Demo clone ids from `md5(...)::uuid` (D21) are valid Postgres uuids without version bits                                                                                                                                                                                                                             |
| D35  | 2026-12-15 | Drafts use `{{first_name}}`/`{{sender_name}}` placeholders that the app fills after generation                                                                                                                                                                                                                                                                     | Extends D32 to drafting: no contact name reaches the provider; unfilled placeholders block approval                                                                                                                                                                                                                  |
| D36  | 2026-12-15 | Draft checks are advisory flags (unsupported numbers/claims/links/citations), checked against the inputs and the admin-written offering                                                                                                                                                                                                                            | Catches fabrication without blocking legitimate edits; only unfilled placeholders block                                                                                                                                                                                                                              |
| D37  | 2026-12-15 | `email_drafts` has no user write policies; all writes go through RPCs or the worker                                                                                                                                                                                                                                                                                | Approval state, version and hash can't be changed around the binding (supersedes D19's direct update path)                                                                                                                                                                                                           |
| D38  | 2026-12-15 | Send binding checked three times: `request_email_send` (status, version, hash, latest approval, current recipient), the worker again, and the worker recomputes the hash in code                                                                                                                                                                                   | A tampered row or stale job can't send something nobody approved                                                                                                                                                                                                                                                     |
| D39  | 2026-12-15 | Ambiguous send outcome → `delivery_unknown` + job `needs_review`; stale send jobs never requeued; a person resolves via `resolve_email_delivery`                                                                                                                                                                                                                   | Gmail has no idempotency key; a resend could duplicate an email to a real person                                                                                                                                                                                                                                     |
| D40  | 2026-12-15 | Live Gmail is opt-in (`EMAIL_DELIVERY=gmail`) with an allow-list; misconfigured → refuse, never fall back to simulated                                                                                                                                                                                                                                             | Development sends go only to test recipients; a user never sees a simulated send they expected to be real                                                                                                                                                                                                            |
| D41  | 2026-12-15 | `AI_MODEL_DRAFT` defaults to `claude-opus-5-5` (medium effort)                                                                                                                                                                                                                                                                                                     | Writing quality matters most here; volume is low (one draft per lead)                                                                                                                                                                                                                                                |
| D42  | 2026-12-15 | Send rate limit 20/hour/workspace (errcode 54000); users can't insert `email.send` jobs                                                                                                                                                                                                                                                                            | Prevents bulk or scripted sending; only the approval RPC enqueues a send                                                                                                                                                                                                                                             |
| D43  | 2026-12-16 | The workflow catalog is the source of truth, tested against `exec.step(...)` calls, the seed and DB constraints; n8n JSON parity is tested in M13                                                                                                                                                                                                                  | `n8n/workflows/` doesn't exist yet; a parity test against nothing would be fake                                                                                                                                                                                                                                      |
| D44  | 2026-12-16 | Nodes the app doesn't time (triggers, human approval) are shown with `recorded: false` and "Not timed per run", never with an invented status                                                                                                                                                                                                                      | The diagram shows the real structure without implying measurements that don't exist                                                                                                                                                                                                                                  |
| D45  | 2026-12-16 | Category identity = stripe + icon + text label from the categorical palette (chart-1/2/3/5, ai, neutrals); success/warning/danger only for run status                                                                                                                                                                                                              | Status colors stay unambiguous; categories never rely on color alone                                                                                                                                                                                                                                                 |
| D46  | 2026-12-16 | Diagrams are fully read-only (no drag/pan/zoom/select) with a snake layout sized to the container                                                                                                                                                                                                                                                                  | Spec forbids an editor; a fixed layout scrolls with the page and stays legible at 390 px                                                                                                                                                                                                                             |
| D47  | 2026-12-16 | Stats window: 30 days for rates and averages; history: latest 50 runs; run facts shown only from a key whitelist                                                                                                                                                                                                                                                   | Bounded queries; `detail` jsonb can't leak arbitrary data into the UI                                                                                                                                                                                                                                                |
| D48  | 2026-12-16 | Seed rows added after publication use a separate PRNG stream and id namespace                                                                                                                                                                                                                                                                                      | Adding sample data never reshuffles existing demo names, ids or scores that tests and screenshots rely on                                                                                                                                                                                                            |
| D49  | 2026-12-17 | Period comparisons only when stored data covers the whole previous period and both sides have 5+ observations (counts: previous; averages: both)                                                                                                                                                                                                                   | A partial or tiny previous period produces dramatic, meaningless percentages                                                                                                                                                                                                                                         |
| D50  | 2026-12-17 | Periods are whole calendar days in the workspace time zone; the previous period is cut at the same elapsed point (a partial today vs an equally partial day)                                                                                                                                                                                                       | Fair comparisons mid-day; day buckets match what users call "today"                                                                                                                                                                                                                                                  |
| D51  | 2026-12-17 | Dashboard numbers are pure functions over rows read per period (≤ 10,000 per query, flagged when reached), not SQL aggregates                                                                                                                                                                                                                                      | Each number is unit-testable with fixtures and traceable to one query; an RPC can replace the reads later without changing the math                                                                                                                                                                                  |
| D52  | 2026-12-17 | "Qualified" = Hot or Warm label; "Meetings booked" = confirmed or rescheduled appointments created in the period; the funnel counts the furthest stage reached from `pipeline_events`                                                                                                                                                                              | Definitions stated once in code and in the UI copy; lost leads still count for the stages they reached                                                                                                                                                                                                               |
| D53  | 2026-12-17 | Recharts only for the two time/bin column charts; split, sources and funnel are plain HTML bars; every chart has a table twin that is the accessible view                                                                                                                                                                                                          | Less client JS; values are readable without hover; no focusable content inside aria-hidden charts                                                                                                                                                                                                                    |
| D54  | 2026-12-17 | Category colors: chart-1 for single series, chart-1/2/3 + gray for the qualification split, gray as de-emphasis in the score histogram; status hues only for KPI direction                                                                                                                                                                                         | Keeps the CVD-validated order; status colors keep their meaning                                                                                                                                                                                                                                                      |
| D55  | 2026-12-17 | Stage moves send the stage the person saw; the RPC refuses with 40001 if it changed and the board refreshes                                                                                                                                                                                                                                                        | Two people on one board never silently overwrite each other's move                                                                                                                                                                                                                                                   |
| D56  | 2026-12-17 | `move_lead_stage` writes `pipeline_events` and `audit_logs` in one transaction                                                                                                                                                                                                                                                                                     | History can't be skipped by a caller, and the audit trail matches the timeline exactly                                                                                                                                                                                                                               |
| D57  | 2026-12-17 | Board moves: drag handle + keyboard (←/→ jump columns) + a "Move to…" menu; optimistic with Undo; only Lost asks for a reason                                                                                                                                                                                                                                      | Drag alone fails keyboard, screen-reader and touch users; Undo is cheaper than a confirm on every move                                                                                                                                                                                                               |
| D58  | 2026-12-17 | @dnd-kit/core 6.3.1 (stable) rather than the 0.x @dnd-kit/react rewrite                                                                                                                                                                                                                                                                                            | Stable API with keyboard sensor and live-region announcements; the new package is still pre-1.0                                                                                                                                                                                                                      |
| D59  | 2026-12-17 | Cards sort by score (then time in stage); no manual order within a column                                                                                                                                                                                                                                                                                          | Order inside a column carried no business meaning in the spec; avoids a rank column and reorder writes                                                                                                                                                                                                               |
| D60  | 2026-12-17 | Landing copy lives in `src/lib/marketing/content.ts` with a build status per feature; unbuilt items show "In development", and a unit test fails if their milestone is marked done in TASKS.md                                                                                                                                                                     | The page describes the product honestly while it is being built, and can't go stale silently when a milestone ships                                                                                                                                                                                                  |
| D61  | 2026-12-17 | Product previews are drawn with the app's own components (badges, score breakdown, workflow categories) over fictional sample data run through the real scoring code, inert, with a caption saying so                                                                                                                                                              | Stays correct in both themes and after UI changes (screenshots would go stale); no invented metrics presented as real                                                                                                                                                                                                |
| D62  | 2026-12-17 | No third-party logos: integrations use Lucide icons plus a trademark/no-affiliation note in the footer                                                                                                                                                                                                                                                             | Spec forbids invented client logos; vendor marks carry trademark rules a portfolio site doesn't need                                                                                                                                                                                                                 |
| D63  | 2026-12-17 | The workflow explainer autoplays with CSS only (no Motion): pauses on hover/focus, off-screen, after a click, or with a Pause button; no autoplay with reduced motion; all panels share one grid cell                                                                                                                                                              | Keeps the landing static and light (Lighthouse mobile perf 92, a11y 100); WCAG 2.2.2 pause control; fixed height means no layout shift                                                                                                                                                                               |
| D64  | 2026-12-17 | SSRF checks run inside the socket's DNS lookup (`lookup` option, `agent: false`) instead of resolving first and fetching after; IP literals and every redirect hop are re-validated                                                                                                                                                                                | Resolve-then-fetch leaves a DNS-rebinding gap; checking the addresses the socket will actually use closes it without a proxy                                                                                                                                                                                         |
| D65  | 2026-12-17 | Research is a step of qualification (not its own job): fresh research is reused for 30 days, a refresh is an explicit person's action, failures never block scoring                                                                                                                                                                                                | One run, one execution timeline; research cost stays bounded; a site being down must not stop a lead from being scored                                                                                                                                                                                               |
| D66  | 2026-12-17 | Research writes go only through `record_company_research` (service role); members lost INSERT on `research_sources`; runs are append-only in `company_research`                                                                                                                                                                                                    | Nothing a member types can pose as a fetched page; findings, sources and company enrichment land in one transaction                                                                                                                                                                                                  |
| D67  | 2026-12-17 | The model cites page ids, not URLs; the app maps ids to the URLs it fetched and drops uncited items                                                                                                                                                                                                                                                                | A page cannot make the model cite or link an address that was never fetched                                                                                                                                                                                                                                          |
| D68  | 2026-12-17 | Simulated research exists only for `.example` domains, generated from the company record; real domains are skipped unless live fetching is enabled                                                                                                                                                                                                                 | Never presents invented facts about a real company; the demo still shows the whole flow, including a prompt-injection fixture                                                                                                                                                                                        |
| D69  | 2026-12-17 | Agent chat streams NDJSON from a route handler running a manual tool loop, not the SDK tool runner or Managed Agents                                                                                                                                                                                                                                               | Every call must be authorized with the person's role and logged before its result reaches the model; the loop stays inside the app                                                                                                                                                                                   |
| D70  | 2026-12-17 | The simulated agent is a keyword planner that uses the real tools and loop, not canned answers                                                                                                                                                                                                                                                                     | Demo answers come from the visitor's own workspace data; tests exercise the same validation, logging and usage paths as live                                                                                                                                                                                         |
| D71  | 2026-12-17 | Agent tool calls are append-only and outlive the conversation (`on delete set null`); admins can read everyone's                                                                                                                                                                                                                                                   | People can delete their chats without erasing the record of what the agent did on their behalf                                                                                                                                                                                                                       |
| D72  | 2026-12-18 | n8n calls the app once per job (`/api/internal/n8n/jobs/run`), not once per step                                                                                                                                                                                                                                                                                   | A job's steps share in-memory results (AI output, research); per-step callbacks would persist intermediate state for no gain. The app still records each step, so the trail is the same                                                                                                                              |
| D73  | 2026-12-18 | Lead webhook keys are derived per workspace (HMAC of `LEAD_WEBHOOK_SECRET` and the workspace id), never stored; admins reveal them in Settings (audited)                                                                                                                                                                                                           | No secret column; a leaked key reaches one workspace; rotating the master rotates all                                                                                                                                                                                                                                |
| D74  | 2026-12-18 | Hand-off to n8n falls back to the app's worker when n8n doesn't answer 2xx in 5 s; demo workspaces always run in the app                                                                                                                                                                                                                                           | A stopped n8n never strands a job; `claim_job` keeps a job to one run; the public demo never depends on a private n8n                                                                                                                                                                                                |
| D75  | 2026-12-18 | n8n JSON ships for A, B, D and D2 now; C, E, F and G come with the milestones that build their app side                                                                                                                                                                                                                                                            | A workflow calling app steps that don't exist yet would only fail (and would invent an API)                                                                                                                                                                                                                          |
| D76  | 2026-12-18 | Code nodes sign and verify with `node:crypto` and `$env.LEADPILOT_*` (compose allows both); n8n verifies the app's signature by re-serializing the parsed JSON body                                                                                                                                                                                                | n8n has no built-in HMAC check for webhooks and Code nodes can't read credentials; the app sends compact JSON, so the round trip is exact. Trade-off documented in n8n/README.md                                                                                                                                     |
| D77  | 2026-12-18 | HubSpot contacts are found by reading the contact by email (`idProperty=email`), then updated, or created; a 409 on create re-reads and updates                                                                                                                                                                                                                    | Email is HubSpot's unique contact key; a direct read avoids the search index (eventually consistent, 5 req/s), so a repeat sync never duplicates. A stored id is tried first; a deleted one falls back to email                                                                                                      |
| D78  | 2026-12-18 | Only mapped, non-empty properties are sent (email, first/last name, job title, phone, company, website); companies are matched by domain only                                                                                                                                                                                                                      | A sync never clears or overwrites what people keep in HubSpot; matching companies by name would merge or duplicate them                                                                                                                                                                                              |
| D79  | 2026-12-18 | CRM sync runs live only when `HUBSPOT_ACCESS_TOKEN` is set and the workspace isn't a demo; otherwise simulated, stored as status `simulated` with `sim-` ids the live adapter ignores                                                                                                                                                                              | Never shown as synced when it wasn't; switching to live later starts clean                                                                                                                                                                                                                                           |
| D80  | 2026-12-18 | Hot and Warm qualifications queue a sync (`request_crm_sync`, service role) that starts right away as a follow-up job; needs-review leads wait for a person                                                                                                                                                                                                        | Workflow C's trigger, without a second click; follow-ups go through the same dispatcher, so n8n can sequence them too                                                                                                                                                                                                |
| D81  | 2026-12-19 | Double booking is prevented by the database: `request_appointment` inserts a `proposed` row under the exclusion constraint, after a per-workspace advisory lock                                                                                                                                                                                                    | The lock turns concurrent overlapping requests into a clean 23P01 ("slot taken") instead of a deadlock (found by the concurrency test); one booking always wins                                                                                                                                                      |
| D82  | 2026-12-19 | Booking = a person picks a free slot and confirms it on a review screen; that confirmation is the approval, and the worker re-checks the calendar's free/busy right before creating the event                                                                                                                                                                      | Satisfies "no calendar event without explicit approval"; the slot list is advisory, the recheck and the constraint are authoritative                                                                                                                                                                                 |
| D83  | 2026-12-19 | Calendar events get our own id (`lp` + appointment uuid, valid base32hex); a 409 duplicate on create counts as created; any unclear create (network, timeout, 5xx, stale lock) → `needs_review`, never retried                                                                                                                                                     | A repeated create can't make a second event, and an unknown outcome is decided by a person, as with email sends (D39)                                                                                                                                                                                                |
| D84  | 2026-12-19 | Google Calendar is opt-in (`CALENDAR_SYNC=google` + Google credentials + `GOOGLE_CALENDAR_ID`); demo workspaces always simulate; the lead is invited (`sendUpdates=all`) only if their email domain is on `EMAIL_ALLOWED_RECIPIENT_DOMAINS`                                                                                                                        | No real invitations go to fictional or unintended recipients; a misconfigured live mode fails loudly instead of silently simulating                                                                                                                                                                                  |
| D85  | 2026-12-19 | Slots: Monday–Friday 9:00–17:00 in the workspace time zone, 30-minute steps, durations 15/30/45/60, at least 15 minutes ahead; all times are shown with the zone name                                                                                                                                                                                              | Simple, predictable rules; DST-safe wall-time → instant conversion (`zonedInstant`) is unit-tested                                                                                                                                                                                                                   |
| D86  | 2026-12-19 | Demo clones shift meetings by whole days (weekend → Monday) while other rows keep the exact shift; the seed places meetings in business hours                                                                                                                                                                                                                      | Demo meetings stay at believable times instead of 3 AM or Saturdays                                                                                                                                                                                                                                                  |
| D87  | 2026-12-19 | Gmail ingestion reads one label of one mailbox into one workspace (`GMAIL_INGEST_WORKSPACE_ID`), read-only (`gmail.readonly`); demo workspaces read a fixed fictional sample inbox; any other workspace shows "off" and never gets sample leads                                                                                                                    | A server-wide Google credential must not leak a real mailbox into other sign-ups; fake leads never appear in a real workspace                                                                                                                                                                                        |
| D88  | 2026-12-19 | A message is recorded once per workspace+provider+message id (`inbound_messages`, `insert … on conflict do nothing`) in the same transaction that creates its lead; the job skips already-recorded ids before reading or calling the AI                                                                                                                            | Re-ingesting is a no-op (no lead, no AI spend), also under concurrency; the message log shows why each email was or wasn't a lead                                                                                                                                                                                    |
| D89  | 2026-12-19 | AI extraction (`extract/v1`, task `extraction`, `AI_MODEL_QUALIFY`) only decides "is this an inquiry" and copies fields; the address always comes from the From header and any value not found verbatim in the email is dropped                                                                                                                                    | Unknown stays unknown; a prompt-injected email can't change the sender or invent a budget; the email body is wrapped as untrusted                                                                                                                                                                                    |
| D90  | 2026-12-19 | Gmail leads queue qualification like webhook leads (workflow B); CSV imports don't: a person qualifies them                                                                                                                                                                                                                                                        | A CSV can hold hundreds of rows; bulk AI spend should be a deliberate choice                                                                                                                                                                                                                                         |
| D91  | 2026-12-19 | CSV: parsed and validated per row with the manual form's schema (preview first, nothing written), then validated again on the server and imported by `import_csv_leads` (sales_operator); existing emails are left alone, so a re-import creates nothing; limits 500 rows / 512 KB, demo 10 imports/hour; one `lead.import` audit row per import                   | Row-level errors before anything is written; the client preview is never trusted; the limits keep it a list import under the server-action body limit                                                                                                                                                                |
| D92  | 2026-12-19 | Seeded demo meetings use offset time slots for past and future meetings                                                                                                                                                                                                                                                                                            | Found in M16: a clone made on a weekend moved the first past and first future meeting (both 9:00) onto the same Monday and broke the exclusion constraint; checked for every weekday shift                                                                                                                           |
| D93  | 2026-12-19 | Integration status is derived, not stored: configuration first (demo → Demo mode; missing setting → Configuration required; configured but switched off → Disconnected), then the last live test (passed → Connected, failed → Error, none → Disconnected). The `integrations` row only stores test results, written by the worker; members can no longer write it | A stale row can never show a removed credential as Connected; one function feeds the integration center and the dashboard                                                                                                                                                                                            |
| D94  | 2026-12-19 | "Last successful sync" comes from recorded activity (runs per workflow, `driver='n8n'` runs, AI usage events), live rows only when the integration is live; otherwise labeled "Last simulated run"                                                                                                                                                                 | No extra bookkeeping in every adapter, and simulated activity is never presented as a real sync                                                                                                                                                                                                                      |
| D95  | 2026-12-19 | Connection tests are one read-only request per provider, run as a background job (`integration.test`, one attempt, admins, 30/hour); messages are built from status codes and fixed text, never from env values or response bodies                                                                                                                                 | Testing must never send, create or write anything; provider error bodies can echo credentials                                                                                                                                                                                                                        |
| D96  | 2026-12-19 | Activity log merges `audit_logs` (admins only, as RLS already decides) with `workflow_executions` (all members) by time with a shared `before` cursor; step details stay on the run page                                                                                                                                                                           | Reuses existing policies instead of a new view; runs carry their own step timeline                                                                                                                                                                                                                                   |
| D97  | 2026-12-19 | One retry policy for every job type: transient failures retry only for idempotent types (shared list in TS and SQL, a test keeps them equal); backoff gets jitter from the upper half of the doubling ceiling                                                                                                                                                      | Replaces a per-handler flag that could drift; jitter spreads jobs that failed together without retrying sooner than half the ceiling                                                                                                                                                                                 |
| D98  | 2026-12-19 | Workflow G is a per-workspace `recovery.sweep` job queued by the existing cron only when there are unchecked failures; each failure is looked at once and a dead idempotent job gets one extra attempt 15 minutes later                                                                                                                                            | No empty runs every 10 minutes; one automatic second chance, never a loop; sends and bookings always go to a person                                                                                                                                                                                                  |
| D99  | 2026-12-19 | Members may insert only `lead.qualify`, `ai.email_draft` and `gmail.ingest` jobs directly (allow-list instead of a deny-list)                                                                                                                                                                                                                                      | Found in M18: the deny-list let an operator queue `calendar.create` or `crm.sync` with a hand-written payload                                                                                                                                                                                                        |
| D100 | 2026-12-19 | Per-IP limits on the auth forms and the lead webhook (before signature work); AI runs limited for every workspace, not only demos; old receipts and rate windows pruned by the cleanup cron                                                                                                                                                                        | Bounds abuse and cost on public endpoints; receipts beyond the signature window protect nothing                                                                                                                                                                                                                      |
| D101 | 2026-12-20 | Services are integration-tested with a person who belongs to two workspaces                                                                                                                                                                                                                                                                                        | RLS allows both, so only each service's own `workspace_id` filter keeps the active workspace separate; `rls.test.ts` can't catch a missing one                                                                                                                                                                       |
| D102 | 2026-12-20 | Live AI adapters are tested with the real SDK over a fake `fetch`; any 4xx other than 408, 409 and 429 is permanent                                                                                                                                                                                                                                                | Real request bodies and parsing without a key or cost; an unknown model or an oversized request fails the same way every time                                                                                                                                                                                        |
| D103 | 2026-12-20 | Accessibility is an E2E gate: axe (WCAG 2.2 A/AA and best practices) on every page and the main dialogs, both themes and four viewports, plus keyboard paths, visible focus and reduced motion                                                                                                                                                                     | A one-off audit goes stale with the next page; open Radix menus are checked on their own because they hide the page behind a focus trap                                                                                                                                                                              |
| D104 | 2026-12-20 | `useReturnFocus` in the dialog, alert dialog and sheet primitives                                                                                                                                                                                                                                                                                                  | Radix gives the focus back only to a `Trigger`; dialogs opened from state left keyboard users at the top of the page. Covers openers that are gone by then (menu items, the palette)                                                                                                                                 |
| D105 | 2026-12-20 | Error pages use Next's `retry` instead of `reset`; unknown URLs under `/app` go through a catch-all page that calls `notFound()`                                                                                                                                                                                                                                   | `reset` re-renders without fetching again, so a failed load failed again; without the catch-all, Next shows the root 404 and the user loses the app shell                                                                                                                                                            |
| D106 | 2026-12-20 | The workflow diagram's box is sized in CSS (container queries) and its viewport is computed, not `fitView`                                                                                                                                                                                                                                                         | The server's HTML already has the final height, and `fitView` could measure too early and leave the diagram off-center                                                                                                                                                                                               |
| D107 | 2026-12-20 | A fixed CSP from `next.config.ts` that keeps `'unsafe-inline'` for scripts, instead of nonces or the experimental SRI option                                                                                                                                                                                                                                       | Prerendered pages have no per-request nonce, and Next.js documents nonces as incompatible with partial prerendering; SRI doesn't cover Next's inline scripts. It still blocks other origins for scripts, requests, frames and forms; injected markup is prevented by React escaping and by never rendering user HTML |
| D108 | 2026-12-20 | Zod stays out of client modules (test-enforced); Recharts loads in its own chunk behind a box of fixed height                                                                                                                                                                                                                                                      | Forms validate in server actions, so the browser paid about 35 KB for nothing; Recharts draws only in the browser anyway, so lazy loading loses no server HTML                                                                                                                                                       |
| D109 | 2026-12-20 | `vercel.json` schedules both crons daily; the 5-minute sweep is set up in Supabase Cron (or by editing the schedule on Vercel Pro)                                                                                                                                                                                                                                 | A more frequent Vercel cron makes the deployment fail on the free plan; actions already run right after the click, so only retries and Gmail checks wait for the sweep                                                                                                                                               |
