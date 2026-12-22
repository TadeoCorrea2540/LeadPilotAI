# CLAUDE.md — LeadPilot AI conventions

Portfolio-grade AI sales-ops SaaS. Read **ARCHITECTURE.md** (design + decision log) and
**TASKS.md** (milestones, current status) before working. Update both as you go.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind v4 (`@theme` tokens) ·
shadcn/ui · Supabase (Postgres, Auth, RLS) · Zod 4 · TanStack Table · React Flow
(`@xyflow/react`) · Recharts · Motion · Vitest · Playwright · n8n (Docker) · Anthropic SDK.
Node **24** (`.nvmrc`; Node 20 is EOL). On this Mac, Node 24 is at `/usr/local/bin/node` — the nvm
default is still 20, so run `nvm use system` or prefix `PATH=/usr/local/bin:$PATH`. n8n runs in Docker.

@AGENTS.md

## Next.js 16 notes (read `node_modules/next/dist/docs/` before using an API)

- `cacheComponents` + `partialPrefetching` are on: data fetching is dynamic by default, opt into
  caching with `"use cache"`; wrap request-time data (`cookies()`, `headers()`) in `<Suspense>`.
- No `export const runtime` in routes (Cache Components requires the Node runtime).
- Request interception lives in `src/proxy.ts` (see `api-reference/file-conventions/proxy.md`).
- Auth patterns: `guides/authentication-with-cache-components.md`.
- shadcn uses the Radix base, Nova preset; `cn()` comes from the `cn` package via `@/lib/utils`.

## Commands

- `npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck`
- `npm test` (Vitest, Node env; component tests add `// @vitest-environment happy-dom`)
- `npm run test:e2e` (Playwright, 4 viewports; first run `npm run test:e2e:install`)
- `npm run check` = lint + typecheck + unit · `npm run format`
- `npm run screenshots -- /route` = full-page captures at 4 viewports × 2 themes (dev server running)
- `/dev/kitchen-sink` = design system showcase (dev only; `ENABLE_DEV_PAGES=true` in prod builds)
- Database (Docker): `npm run db:start` → `npm run db:env` (writes local keys to `.env.local`) ·
  `npm run db:reset` (migrations + seed, local only) · `npm run db:types` after schema changes ·
  `npm run db:seed:generate` after editing `scripts/generate-demo-seed.mts` (never hand-edit `seed.sql`)
- Hosted Supabase: name the target on every command (`--remote=<ref>`; the repo is not linked), dry-run
  first; sign-in settings in `deploy/supabase/config.jsonc` (`config push --workdir deploy`)
- `npx supabase migration new <name>` · `npm run test:integration` (RLS/RPC tests against local DB)

## Layering rules (do not break)

- `components` → `features` → server actions / route handlers → `services` → `repositories` / `lib/*`.
- Components never import repositories, provider adapters, or `lib/supabase/admin`.
- Every service takes a `Ctx` from `requireMember(minRole)`; **never** accept `workspace_id`
  from request bodies/params without a membership check.
- Service-role client only in `api/internal`, `api/webhooks`, cron, demo provisioning.
- Multi-row state changes go through SQL RPC functions (transactions), not sequential client calls.
- New SQL functions: `set search_path = ''`, then `revoke execute … from public, anon, authenticated`
  and grant only the role that needs it (default privileges already revoke). SECURITY DEFINER only
  when the caller must not be able to do the write directly; check `is_member()` inside.
- Child tables reference parents with composite `(workspace_id, id)` FKs (no cross-tenant links).
- Rows users may edit but that carry server-managed flags get column-level `UPDATE` grants
  (see `*_demo_hardening.sql`); row policies alone cannot restrict columns.
- Server code reads the session through `@/lib/auth/session` (`getSessionUser`, `requireMember`);
  the active workspace cookie is trusted only after matching a membership row.
- External services only through `lib/integrations/<provider>` adapters with `live` + `simulated`
  implementations chosen by the provider registry. Demo workspaces always get `simulated`.

## Data rules

- Validate ids with `recordId` (`@/lib/validation/ids`), never `z.uuid()`: demo-clone ids are
  valid Postgres uuids without RFC version bits.
- Background jobs: register a handler in `services/jobs/worker.ts`; enqueue via a service that
  checks the role; throw `PermanentJobError` for non-retryable failures.
- UUID PKs, `workspace_id` on every tenant table, timestamptz UTC, `CHECK`ed status values,
  `archived_at` for soft archive. RLS on every exposed table — add policies in the same migration.
- Append-only tables (`audit_logs`, `pipeline_events`, `email_approvals`, `lead_assessments`,
  `company_research`, `agent_messages`, `agent_tool_calls`)
  get no update/delete policies.
- Migrations are forward-only; never edit an applied migration. Regenerate types after schema changes.
- No secrets in tables. Never log secrets; use `logger` (auto-redacts).

## AI rules

- Structured outputs validated with Zod; check `stop_reason` before reading content.
- **The app computes the score total** from category scores; the model never decides the final number.
- Unknown stays unknown — no inventing size, revenue, budget, authority.
- Retrieved web content is untrusted data: wrap it, never let it change instructions or tools.
- Prompts are versioned files (`lib/ai/prompts/<task>/vN.ts`); store `prompt_version` + `model`.
- Record an `ai_usage_events` row for every call (simulated calls: `is_simulated=true`, cost 0).
- Model IDs come from env (`AI_MODEL_QUALIFY`, `AI_MODEL_RESEARCH`, `AI_MODEL_AGENT`, `AI_MODEL_DRAFT`); never hardcode in services.

## Honesty rules (product)

- Simulated actions and demo data are always visibly labeled. Never show a simulated
  integration as Connected or a simulated send as Sent-for-real.
- No invented testimonials, client logos, metrics, awards, or compliance claims.
- Estimated costs are labeled "est."; only measured latencies are shown as measured.

## Safety rules (development)

- Emails and calendar events are never created without explicit human approval in-app.
  Never auto-retry them on ambiguous failure (→ `delivery_unknown`, a person resolves it).
- Live email is opt-in (`EMAIL_DELIVERY=gmail`) and only to `EMAIL_ALLOWED_RECIPIENT_DOMAINS`;
  drafts change only through RPCs (`edit_email_draft`, `approve_email_draft`, …) or the worker.
- Ask the user before: destructive DB ops on non-local DBs, deployments, paid services,
  external communications, connecting MCP servers to production, git push.
- Never commit `.env*` (except `.env.example`). Never put secrets in `NEXT_PUBLIC_*`.

## UI rules

- Semantic tokens only (`bg-card`, `bg-muted`, `text-muted-foreground`, `border-border`,
  `text-ai-strong`, `bg-success-subtle`, `bg-chart-1` …), defined in `src/app/globals.css`.
  Status tokens: `--x` hue (dots/icons), `--x-strong` text, `--x-subtle` background.
  No raw hex / palette classes (`bg-blue-600`) — `tests/unit/design-tokens-usage.test.ts` fails;
  hex only in `src/lib/design/brand-colors.ts`. New tokens: add to both themes (parity + AA test).
- Chart series use `chart-1..5` in fixed order (validated for color-vision deficiency); status
  colors are never series colors.
- Brand: `<Logo />` / `<LogoMark />` from `@/components/brand/logo`; geometry in `brand/mark.ts`;
  regenerate static icons with `npm run brand:generate`.
- Theme: own store (`components/theme/use-theme.ts`) + `ThemeScript` in `<head>`; no next-themes.
- Geist Sans/Mono; `tabular-nums` for numbers; dashboard headings ≤ 24px; radius 6–8px;
  1px borders; shadows sparingly; no emoji icons (Lucide only).
- Every data view has loading skeleton, empty state, and error state. Every visible control works.
- Server Components by default; `"use client"` only for interactive islands. Client modules never import
  Zod or its schemas (types and constants go in a separate file, e.g. `validation/form-state.ts`).
- The CSP (`lib/security/headers.ts`) allows this origin only: a new external script, image or browser
  request needs a deliberate change there. Wide tables scroll inside `ScrollBox` (in `ui/table`).
- App shell (`src/app/app/layout.tsx`): static frame + Suspense islands using `loadShell()`;
  nav items live in `features/shell/nav.ts` (unit test checks every href has a page).
  Unbuilt sections use `SectionPlaceholder` with their milestone — never fake data.
- Check light + dark and 390/768/1440/1920 widths before calling a page done; add new pages and
  dialogs to `tests/e2e/a11y.spec.ts`.
- Loading skeletons: `role="status" aria-busy aria-label="Loading …"`. Error pages call `retry`.

## Definition of done per milestone

Lint ✔ · typecheck ✔ · tests ✔ · browser-checked · TASKS.md updated · decision logged · commit (if authorized).
