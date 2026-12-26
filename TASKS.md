# LeadPilot AI — Tasks & Milestones

Legend: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (reason noted)

**Milestone gate (every milestone):** `npm run lint` ✔ · `npm run typecheck` ✔ · relevant
tests ✔ · browser check of touched pages (when UI) · TASKS.md updated · decisions logged in
ARCHITECTURE.md §14 · commit (once git is authorized).

Strategy: build a **thin vertical slice first** (M0–M5: demo → lead → qualify → score
breakdown → draft → approve → simulated send → execution history), then widen.

---

## Phase 0 — Planning ✅

- [x] Inspect environment, MCP connections, tool versions (ARCHITECTURE.md §1–2)
- [x] ARCHITECTURE.md, TASKS.md, CLAUDE.md
- [x] User decisions (2026-12-14):
  - Database: **local Supabase + local n8n via Docker Desktop** (Docker Desktop installed 2026-12-15)
  - Git: **init + one local commit per verified milestone; never push** without asking
  - AI: **fixture provider for now**; Anthropic key added to `.env.local` later by the user

---

## Phase 1 — Foundation

### M1. Project scaffold ✅ (2026-12-14)

- [x] `git init`, `.gitignore` (env files, `.next`, `n8n/.data`, test artifacts)
- [x] Next.js 16.5 + TS strict (`noUncheckedIndexedAccess`) + Tailwind v4 + ESLint (import-boundary rules, verified with probe files) + Prettier
- [x] shadcn init (Radix, Nova); Geist fonts; Vitest 5 + Playwright (4 viewports) configs; npm scripts
- [x] `.env.example` documenting every variable; Zod-validated `lib/env/{schema,server,public}.ts`
- [x] `docker-compose.yml` for n8n 2.50.11 (localhost-bound) + `n8n/.env.example`
- [x] GitHub Actions CI: format check, lint, typecheck, unit, build, Playwright
- **Result:** lint ✔ · typecheck ✔ · 12 unit tests ✔ (env schema, client-boundary guard) · build ✔ · E2E smoke ✔ at 1440/1920/768/390. CI file not yet run on GitHub (no remote).

### M2. Design system & brand ✅ (2026-12-14)

- [x] Semantic tokens (light + dark) in `globals.css`; WCAG AA contrast test over 45 text/UI pairs per theme + theme parity
- [x] Chart palette `chart-1..5` validated (dataviz validator: lightness band, chroma, CVD ΔE, contrast) for both themes
- [x] Original SVG logo (faceted navigation arrow + lead trail): wordmark, app icon, light/dark, favicon.ico, icon.svg, apple-icon, `public/brand/*` — generated from one source (`npm run brand:generate`)
- [x] Primitives themed: Button, Input, Textarea, Select, Checkbox, Switch, Label, Badge (status + `simulated` + dot), Card, Table, Dialog, Sheet, Tabs, Tooltip, Toast (Sonner), Skeleton, Empty, Dropdown, Avatar, Separator
- [x] Theme system without flash (inline head script, light/dark/system, persisted) + ThemeToggle
- [x] `/dev/kitchen-sink` (404 in production unless `ENABLE_DEV_PAGES=true`)
- [x] Token-usage test: no raw hex / palette classes outside `brand-colors.ts`
- **Result:** 108 unit tests ✔ · screenshots at 1440/1920/768/390 × light/dark reviewed, no horizontal overflow · dialog, menu, toasts, theme persistence checked in browser, no console errors.

### M3. Database & auth ✅ (2026-12-15)

- [x] Migrations (4): tenancy, CRM, operations, RPC — all §5 tables, CHECK constraints, composite `(workspace_id, id)` FKs, partial unique indexes, appointment exclusion constraint, RLS on every table + `is_member()`
- [x] RPC functions: `create_workspace`, `move_lead_stage`, `record_assessment`, `override_assessment`, `edit_email_draft`, `approve_email_draft`, `reject_email_draft`, `book_appointment`, `claim_next_job`, `hit_rate_limit`, `clone_demo_workspace`, `purge_expired_demo_workspaces`; explicit per-role grants, anon has no table access
- [x] Generated `src/types/database.types.ts` (`npm run db:types`)
- [x] Supabase SSR auth: sign up, sign in, forgot/reset password, sign out, `/auth/confirm` (PKCE + token hash); `src/proxy.ts` session refresh + `/app` guard; open-redirect-safe `next`
- [x] `requireMember()` + `Ctx` + permission matrix (`lib/auth/permissions.ts`); onboarding creates the workspace (owner) on first sign-in
- [x] Seed: demo template — 50 leads, 18 fictional companies (`.example`), 45 assessments (1 override), 37 drafts, 12 appointments, 159 executions, AI usage; all simulated, generated deterministically
- [x] Redacting `logger`; DB error → app error mapping
- **Result:** 161 unit tests ✔ · 73 integration tests ✔ (every tenant table checked for cross-workspace read; writes, RPCs, FK forgery, roles, append-only, service-only functions; demo isolation + reset) — verified to fail when RLS is disabled · 40 E2E ✔ (sign-up → onboarding → app → sign-out at 4 viewports) · browser-checked sign-up, validation, wrong password, reset via Mailpit link, redirects; light/dark at 390–1920.

---

## Phase 2 — Vertical slice + frontend

### M4. Demo entry & app shell ✅ (2026-12-15)

- [x] `/demo` → anonymous sign-in → `clone_demo_workspace(ttl)` → `/app`; existing demo reused; per-IP limit (`DEMO_STARTS_PER_IP_PER_HOUR`) + per-user clone throttle in SQL
- [x] Shell: sidebar (10 items + docs/theme/profile), mobile nav sheet, top bar (breadcrumbs, search button, ⌘K palette, notifications with mark-all-read, workspace switcher, account menu); shortcuts ⌘K, `/`, `g` + letter
- [x] Demo banner + Reset Demo (confirm dialog, toast) + Exit demo (deletes workspace and anonymous user); `/api/internal/cron/cleanup` (Bearer `CRON_SECRET`)
- [x] Settings: display name, workspace rename (admin+), member list; honest placeholders for unbuilt sections; app error / not-found states
- [x] Migration `demo_hardening`: column-level grants (workspaces, notifications, profiles), TTL parameter, clone throttle
- **Accept:** ✔ two browsers get two isolated demo workspaces; reset restores only the caller's data (E2E at 4 viewports).
- **Result:** 173 unit ✔ · 79 integration ✔ (TTL, throttle, server-managed columns — verified to fail when the grant is reopened — and cron purge never touching registered accounts) · 56 E2E ✔ · browser-checked 375/768/1440/1920, light + dark.
- Deferred: lead/company search in ⌘K (M5, needs lead pages); per-workspace demo quotas (M5/M6); `vercel.json` cron schedule (M21).

### M5. Leads core + AI qualification (the slice) ✅ (2026-12-15)

- [x] Lead schemas, normalization (email, domain, names), dedupe (external id → email; same company is informational)
- [x] Manual create/edit/archive/restore; leads table (TanStack v9: search, sort, filter, paginate, column visibility, bulk select, CSV export with formula-injection guard)
- [x] Lead detail page (contact, company, score + breakdown with evidence, research + sources, next action, notes, timeline, CRM status, emails, meetings, automation runs, AI usage)
- [x] AI provider interface; Anthropic adapter (structured outputs, typed error mapping, refusal handling); fixture adapter; pricing + usage recording (failed calls too)
- [x] Qualification service + prompt `qualify/v1`; programmatic total; thresholds; needs_review rule; override flow (admin+, reason required, audit-logged)
- [x] Protected `leads` score/stage/CRM columns (column grants; `record_assessment`/`move_lead_stage`/`override_assessment`/`book_appointment` as SECURITY DEFINER)
- [x] Demo quotas (DB triggers: 200 leads/demo workspace, 30 AI jobs/hour); lead search in ⌘K
- [x] Job queue + inline orchestrator (`after()` + `/api/internal/cron/jobs` drain); execution & event recording; stale-job release; backoff; dead-lettering
- **Accept:** ✔ in demo, create lead → qualification → breakdown with evidence, "Simulated" label, usage row ($0.00, est.), execution with five steps (E2E at 4 viewports). ✔ Invalid AI output → job `failed`, lead `needs_review`, notification (integration).
- **Result:** 224 unit ✔ · 92 integration ✔ · 64 E2E ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: stale demo cookie of a deleted anonymous user broke demo entry (now verified with `getUser()` and signed out locally); demo ids failed strict UUID validation (D34); select triggers showed no value; indeterminate checkbox showed a check; palette kept its query after a selection.
- Deferred: live Anthropic run (needs the user's key in `.env.local`); retry jitter (M18); server-side table pagination (when needed).

### M6. Email drafts & approvals ✅ (2026-12-15)

- [x] Draft generation service (4 tones: professional, friendly, concise, consultative), prompt `email/v1`, placeholders for names (the model never sees them), fabricated-claim checks (unsupported numbers, claims, links, citations, unfilled placeholders block approval)
- [x] Email Center tabs (Pending/Approved/Sent/Rejected/Failed), editor, regenerate with tone choice, lead context panel, history; lead page Emails card with "Draft email"; Settings → Email drafting (offering + default tone)
- [x] Approve/reject/send with binding (version+hash+recipient) checked by `request_email_send` and again by the worker; edit or regenerate revokes the approval; drafts writable only through RPCs/service role; append-only approvals + audit log
- [x] Email delivery adapter: Gmail live (opt-in `EMAIL_DELIVERY=gmail`, allow-listed recipient domains, refuses when misconfigured) + simulated (always in demo); send rate limit 20/hour/workspace
- [x] Ambiguous send outcome → draft `delivery_unknown`, job `needs_review`, never retried (also when the job goes stale); a person resolves it as sent / not sent
- **Accept:** ✔ unapproved, edited-after-approval, recipient-changed and tampered drafts cannot be sent (unit + integration). ✔ Demo sends say "Sent (simulated)" and "Nothing was transmitted" (E2E at 4 viewports). ✔ Ambiguous failure → `needs_review`, not resent by the cron drain or a re-run (integration).
- **Result:** 254 unit ✔ · 107 integration ✔ · 68 E2E ✔ · build ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: blank env values (`KEY=`) for enums/model ids now mean the default instead of failing validation; seeded fixture model names match the runtime ones.
- Deferred: live Gmail run (needs Google OAuth credentials and test recipients, M16 setup); pending-approval badge in the nav (M8 dashboard counts it); per-message idempotency at Gmail (not supported by the API; covered by `delivery_unknown`).

### M7. Workflow visualization ✅ (2026-12-16)

- [x] Workflow catalog (A–G, D2) as typed graph metadata (`src/lib/workflows/catalog.ts`): nodes with category, description, whether the app records them, and hand-offs between workflows; implementation status per workflow (runs in the app vs planned in a later milestone, sample runs only)
- [x] React Flow read-only diagrams (no drag, pan, zoom, select or connect), snake layout that fits the width at full size (1 column at 390 px), category stripe + icon + label, per-node status of the selected run (default: latest), step averages, hand-off links; screen-reader step list
- [x] `/app/workflows` overview (30-day runs, success rate, needs review, failed; per-workflow cards) and `/app/workflows/[key]` (stats, diagram, run history of the latest 50, run detail with step durations, errors and whitelisted facts such as provider, model, prompt version); lead page runs link to their diagram
- [x] Demo seed aligned with what the app records (draft generation ends in `save_draft`, not a fake approval wait); delivery sample runs for sent drafts, drawn from a separate random stream so earlier demo data is unchanged
- **Accept:** ✔ catalog nodes match the steps the app records (`exec.step(...)` calls, in order, with types), every seeded step, and the DB `workflow_key`/`step_type` constraints (unit). ✔ Numbers come from stored executions (`summarizeRuns`/`stepStats` unit-tested; pages read `workflow_executions` + `execution_events`). n8n JSON parity moves to M13 — `n8n/workflows/` is still empty (D43).
- **Result:** 268 unit ✔ · 107 integration ✔ · 76 E2E ✔ · build ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: links inside React Flow nodes were unclickable (nodes get `pointer-events: none` when inert); breadcrumbs showed raw keys (`email_generation`) and relied on CSS capitalization.
- Deferred: per-node "last status across runs" for planned workflows comes from sample runs until M13–M18 implement them; n8n-driven runs (`driver = 'n8n'`) appear automatically once M13 records them.

### M8. Dashboard overview ✅ (2026-12-17)

- [x] KPI cards (6): total leads, qualified (Hot + Warm), average score, meetings booked (confirmed/rescheduled), workflows executed, pending email approvals (current); changes vs the previous period only when comparable (D49)
- [x] Date filters: 7/30/90 days and a custom range (≤ 366 days), in the workspace time zone, one row above everything they scope; invalid ranges fall back to 30 days with a notice; period changes keep the current numbers on screen (dimmed) until the new ones load
- [x] Charts: lead acquisition (per day/week/month), qualified vs not (thin segmented bar + figures), lead sources (ranked bars), conversion funnel (furthest stage reached, lost leads included), score distribution (60+ emphasized); every chart has a table view, which is also the screen-reader view
- [x] Panels: needs a person (unclear sends, pending drafts, leads and runs needing review), AI recommendations (latest qualification's next step, simulated label), upcoming meetings, recent leads, workflow activity (links to the run's diagram), integration health (simulated never shown as Connected)
- **Accept:** ✔ every number comes from a query over stored rows through pure functions (`src/lib/analytics/*`, 16 unit tests with fixtures: periods incl. DST, KPIs and comparisons, buckets, split, sources, funnel, bins, axis ticks). ✔ Loading skeletons per island, empty states per chart and panel, app error boundary.
- **Result:** 284 unit ✔ · 107 integration ✔ · 84 E2E ✔ · build ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: an average of 2 scored leads was compared with last period (averages now need 5+ in both periods); y-axis ran to 4 for a maximum of 1 (round ticks computed from the data).
- Deferred: per-workspace "since" date for comparisons uses the earliest lead (the demo's 44 days of sample data only compare at 7 days); KPI sparklines (not needed with the acquisition chart above); server-side aggregation (RPC) if a workspace outgrows the 10,000-row read, which the page flags.

### M9. Pipeline ✅ (2026-12-17)

- [x] Kanban with the 7 stages (New → Lost), per-column counts, cards with AI label, score and time in stage; hottest leads on top
- [x] Three ways to move: drag by the card's handle, keyboard (Space, ←/→ jump a column, Space; screen-reader announcements), and a "Move to…" menu (touch and fallback); optimistic update with an 8-second Undo
- [x] Moving to Lost asks for an optional reason (≤ 500 chars); the reason shows in the timeline
- [x] `move_lead_stage` v2: stale boards can't overwrite someone else's move (expected stage → 40001, the board refreshes), every move also writes `audit_logs` in the same transaction
- [x] Stats: open, won/lost, win rate, median time to win (only leads with a recorded move to Won), stage changes in the last 7 days
- [x] Lead timeline shows who moved the lead ("By you", a name, or "Sample data" for seeded history)
- **Accept:** ✔ viewer cannot move (no handles or menus; RPC rejects with 42501; E2E with a viewer). ✔ Stage events auditable (pipeline_events + audit_logs, no direct writes — integration tests). ✔ Qualification label independent of stage (RPC test, unit test of the optimistic move, E2E checks the label after moves).
- **Result:** 297 unit ✔ · 112 integration ✔ · 92 E2E ✔ · build ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: screen-reader text inside the horizontally scrolling board widened the whole page (scroll box is now `relative`); snap scrolling pushed the first column against the screen edge (scroll padding).
- Deferred: ordering cards by hand inside a column (no rank column; cards sort by score); filters on the board; WIP limits.

### M10. Landing page ✅ (2026-12-17)

- [x] Sticky nav (Product, Features, How it works, Integrations, Sign in, Explore demo; sheet menu below 1024 px), skip link, theme toggle
- [x] Hero with the spec's headline and CTAs, and a product preview drawn with the app's own components over fictional data (score total from the real scoring code), captioned as such
- [x] Sections: problems, product previews (tabs: assessment, email approval, pipeline, workflow run), features, animated "how it works" (7 steps; pauses on hover/focus/off-screen, Pause button, none with reduced motion), integrations (Gmail, HubSpot, Google Calendar, n8n), benefits, FAQ (native `<details>`), final CTA, footer with source link and trademark note
- [x] Honest build status: features, steps and integrations not built yet say "In development" (research M11, n8n M13, HubSpot M14, Calendar M15)
- [x] Static route (`○ /`), no client data fetching; old placeholder home removed
- **Accept:** ✔ no testimonials, logos, adoption numbers, awards or compliance claims (unit test scans the copy; sample emails only on `.example`). ✔ Lighthouse accessibility 100 (mobile and desktop; performance 92 mobile / 100 desktop, best practices 100, SEO 100). ✔ axe WCAG 2.1 AA + best practices: no violations, light and dark, at 4 viewports (E2E). ✔ 390/768/1440/1920 reviewed, light + dark, no horizontal overflow.
- **Result:** 306 unit ✔ · 112 integration ✔ · 116 E2E ✔ · build ✔ · browser-checked 390/768/1440/1920, light + dark.
- Fixed along the way: the logo's accessible text read "LeadPilotAI" (no space), which didn't match the home link's label (axe `label-content-name-mismatch`, every page); the explainer panel changed height between steps and pushed the page down (all panels now share one grid cell).
- When M11, M13, M14 or M15 ships: flip its items in `src/lib/marketing/content.ts` to `AVAILABLE` — `tests/unit/marketing.test.ts` fails until you do.
- Deferred: Open Graph image and per-page metadata (M21, with deployment); landing screenshot for the README (M22).

---

## Phase 3 — AI depth

### M11. Company research ✅ (2026-12-17)

- [x] SSRF-safe fetch: http/https on 80/443, public addresses only (IPv4 + IPv6, embedded IPv4), checked in the socket's DNS lookup and on every redirect hop (max 3); 8 s budget; 1 MB cap after decompression; HTML/text only (D64)
- [x] robots.txt per RFC 9309 (own token or `*`, longest match, allow wins ties, `*`/`$`; 4xx allows, 5xx/unreachable blocks)
- [x] HTML → text without a browser (scripts/styles/forms/comments dropped, entities decoded, control/bidi characters removed); pages addressing AI systems are flagged
- [x] Research service as the `company_research` step of qualification: reused for 30 days, "Refresh research" on the lead page, failures never block scoring (D65)
- [x] Prompt `research/v1`: one untrusted part per page, citations by page id mapped to fetched URLs, uncited items dropped, links/addresses stripped (D67); usage recorded as `research`
- [x] `company_research` (append-only) + `research_sources.research_id`; writes only via `record_company_research` (service role), which fills empty company fields only; members can no longer insert sources (D66)
- [x] Demo: synthetic sites for `.example` domains only (D68); 18 seeded research runs; Brightwave Analytics lead with a prompt-injection about page; demo clone copies runs and links
- [x] Lead page: findings with a source per fact, sources with retrieval times, Simulated labels, pages not read with reasons, injected-page warning
- **Result:** 406 unit ✔ · 121 integration ✔ · 120 E2E ✔ · build ✔ · browser-checked 375/768/1440, light + dark (demo lead with the injection fixture and a seeded lead).
- Fixed along the way: workflow run history had no tie-breaker, so seeded runs with the same start time could swap places between requests (flaky E2E); demo counts are now 51 leads / 19 companies.
- **Accept:** ✔ SSRF tests pass (80 unit: blocked ranges, URL forms incl. decimal/hex/octal IPv4, metadata and private-name redirects, rebinding, loops, size and gzip bomb, timeouts, content types). ✔ Prompt-injection fixture: wrapped once per page, output schema unchanged, no score/approval/send, flagged in the UI (unit + integration + E2E).

### M12. AI Agent page ✅ (2026-12-17)

- [x] Status, runs, processed counts, current tasks, usage & est. cost, findings, review queue, tool-call log, what the agent can and cannot do
- [x] Chat with streamed responses (NDJSON from `POST /api/agent/chat`, same-origin + session, 40 questions/person/hour); saved conversations, reopen/delete, stop button
- [x] Narrow tools (list/get leads, assessment, stats, draft, request qualification): Zod-strict input, role-checked per call, run through the normal services, logged in `agent_tool_calls` (D69, D71)
- [x] Live model: streaming Messages API, `AI_MODEL_AGENT`, effort medium, prompt caching, refusal fallbacks; prompt `agent/v1`; usage recorded as `agent`
- [x] Simulated agent for demo / no key: keyword planner over the real tools and loop, labeled Simulated everywhere, $0 (D70)
- [x] Third-party text (lead message, notes, research findings) reaches the model wrapped as untrusted; answers render as escaped text (bold and lists only)
- **Result:** 436 unit ✔ · 143 integration ✔ · 124 E2E ✔ · build ✔ · browser-checked 390 dark, 768 light, 1440 dark (demo workspace: prioritize, explain a cold lead, "this lead" follow-up, draft request, reload).
- Not verified: the live Anthropic path end to end (no API key configured yet); its request shape is checked by the SDK types.
- **Accept:** ✔ No tool can send, book, run SQL, read credentials or change workflows; unknown tools are denied, the only writes queue a draft (pending approval) or a qualification job (unit + integration). ✔ Every tool call is logged, append-only, and kept when a chat is deleted (integration + E2E). ✔ Another workspace's lead ids return "not found" and searches return nothing (integration); agent tables are in the tenant-isolation suite.

---

## Phase 4 — Automation & integrations

### M13. n8n workflows ✅ (2026-12-18)

- [x] Workflows A, B, D, D2 as importable JSON (`n8n/workflows/`, generated by `npm run n8n:generate`), fixtures, setup + credentials doc (`n8n/README.md`). C, E, F, G move to M14, M15, M16, M18 with their app side (D75)
- [x] Signed lead webhook `POST /api/webhooks/leads/{workspaceId}` (workflow A): per-workspace derived key (D73), ±5 min window, idempotency receipts with body hash and stored answer, dedupe by external id then email in one RPC (`ingest_webhook_lead`), qualification queued, every delivery recorded as a run of A
- [x] Signed app→n8n hand-off (B, D, D2) and `/api/internal/n8n/jobs/run` callback with HMAC + replay + idempotency; one callback per job (D72); runs recorded with driver `n8n` and n8n's execution id
- [x] n8n orchestrator driver behind the provider registry, falling back to the app's worker when n8n doesn't accept (D74); demo always inline; Docker Compose settings for the Code nodes (D76)
- [x] Settings → Lead webhook: endpoint, signing-header docs, admin-only key reveal (audited); workflow pages link their n8n file
- [!] Live creation/validation via n8n MCP — **blocked: no n8n MCP connected**; instead imported with the n8n 2.50.11 CLI and run for real (below)
- **Result:** 464 unit ✔ · 153 integration ✔ · 128 E2E ✔ · build ✔ · browser-checked Settings → Lead webhook (1440 light, 390 dark), workflow A page (768 light), workflow list (1440 dark). Landing: n8n integration now marked available.
- **Live check (local Docker, n8n 2.50.11):** all four files import with `n8n import:workflow`; B rejects unsigned/wrongly signed hand-offs (401) and accepts signed ones (202); a form posted to A with its Header Auth token created a lead in the app (201), the same form again got the stored answer, an invalid email got 422; the new lead's qualification was handed to n8n B, which called back and ran it once (run recorded with driver `n8n`); with n8n stopped the app ran the job itself. Found and fixed: A's fallback idempotency key for forms without an id was too short. D and D2 were not run live (same nodes as B, covered by the parity and signing tests).
- **Accept:** ✔ JSON imports into n8n 2.x (CLI, live). ✔ Each JSON's steps match the catalog (unit, with the Code nodes run against the app's signing code). ✔ Duplicate webhook delivery creates one lead (integration incl. concurrent deliveries, E2E). ✔ Bad signature → 401 (integration, E2E, live).

### M14. HubSpot sync ✅ (2026-12-18)

- [x] Adapter `lib/integrations/hubspot` (live + simulated + registry): read contact by email → update, or create (409 → re-read and update); only mapped, non-empty properties; company found by domain or created, then associated (default contact→company type 279). Endpoints, property names and scopes checked against developers.hubspot.com (D77–D79)
- [x] `crm.sync` job (workflow C): `map_fields` → `upsert_contact`, recorded as runs; sync state server-managed (`request_crm_sync`, `record_crm_sync`, column grants incl. new `companies.hubspot_company_id`); transient errors retried (idempotent by email), auth/validation errors fail at once; lead marked `failed` when it gives up
- [x] Hot/Warm qualifications queue a sync that starts right away (follow-up jobs, D80); lead page CRM card with Sync button, simulated/live note, last error
- [x] n8n workflow C JSON (`c-crm-sync.json`, moved from M13); catalog C now "Runs in the app"
- **Result:** 484 unit ✔ · 161 integration ✔ · 132 E2E ✔ · build ✔ · browser-checked the lead CRM card (1440 dark, 390 light) and workflow C (390 light). Landing: HubSpot marked available.
- **Not verified live:** no HubSpot account is connected, so the live adapter ran only against a fake HubSpot API in tests. Two details the official pages didn't state (409 on a duplicate email, 404 on a missing id) are handled defensively either way. HubSpot's newest reference pages also show date-versioned paths (`/crm/objects/2026-09/…`) next to the v3 paths the guides use; the adapter uses v3.
- **Accept:** ✔ Repeated sync → one contact (unit, fake HubSpot; integration reuses stored ids). ✔ Unmapped properties untouched (unit: extra properties and an existing phone survive). ✔ Sanitized errors (unit: token and response text never in messages; integration: stored `last_error`).

### M15. Calendar & scheduling ✅ (2026-12-19)

- [x] `/app/calendar` month / week / agenda views (`?view=&date=`), Monday-first weeks, times shown in the workspace time zone with its name; loading skeleton, empty agenda, error boundary; each meeting links to its lead
- [x] Lead page Meetings card: Schedule → pick date, duration and a free slot → review screen → Book (the confirmation is the approval); Reschedule (own review step) and Cancel (alert dialog with optional reason); needs-review meetings get "Event was created" / "Wasn't created"
- [x] Availability: weekday 9–17 slots in the workspace zone minus this workspace's bookings and (Google mode) the calendar's free/busy; re-checked by the worker right before creating; the exclusion constraint is authoritative, behind a per-workspace advisory lock (D81–D85)
- [x] Appointments are server-managed: `request_appointment`, `reschedule_appointment`, `cancel_appointment`, `resolve_appointment`, worker-only `record_appointment_result`; `book_appointment` dropped; a stale `calendar.create` lock → needs_review (`release_stale_jobs`)
- [x] Adapter `lib/integrations/calendar` (Google Calendar v3 live + simulated + registry, `CALENDAR_SYNC`): our own event ids (409 duplicate = created), unclear create → `unknown_outcome`, idempotent patch/delete (404/410 = gone); endpoints, ids and error reasons checked against developers.google.com
- [x] Jobs `calendar.create` (workflow E, recorded: check_availability → create_event → update_pipeline; never retried), `calendar.update`, `calendar.cancel` (retry transient errors; a final failure is shown on the meeting)
- [x] n8n workflow E JSON (`e-appointment-scheduling.json`); catalog E "Runs in the app"; landing: Google Calendar and "Book & sync" available
- [x] Demo: seeded meetings in business hours; clones shift them by whole days (D86)
- **Result:** 504 unit ✔ · 174 integration ✔ · 136 E2E ✔ · build ✔ · browser-checked calendar month/week/agenda, schedule + confirm dialogs and the Meetings card at 390/768/1440 in light and dark.
- **Not verified live:** no Google account is connected; the live adapter ran only against a fake Calendar API in tests. Token refresh uses the same endpoint as the Gmail adapter.
- **Accept:** ✔ Concurrent double booking rejected (integration: three overlapping requests at once → exactly one wins, the others get 23P01). ✔ Ambiguous create → meeting and job `needs_review`, not retried, slot still held; a person resolves it (integration + stale-lock case).

### M16. Gmail ingestion & CSV import ✅ (2026-12-19)

- [x] Inbox adapter `lib/integrations/gmail-inbox` (Gmail API v1 live, read-only + fictional sample inbox + registry): label resolved by name, newest messages, `format=full` with base64url text/plain (HTML as text fallback, attachments ignored); endpoints, fields and error reasons checked against developers.google.com (D87)
- [x] Job `gmail.ingest` (workflow F, one recorded run per message: receive → validate_payload (AI) → deduplicate → create_lead), queued by "Check inbox" or by the cron every 10 minutes for the configured workspace; already-read ids skipped before any read or AI call (D88)
- [x] Extraction prompt `extract/v1` + simulator; From-header address, verbatim-only fields, untrusted wrapping, `ai_usage_events` with task `extraction` (D89); new leads queue qualification (D90)
- [x] `inbound_messages` table + `record_inbound_message` (service role) + shared `create_imported_lead`
- [x] CSV import: RFC 4180 parser (quotes, newlines, BOM, `,`/`;`/tab), header aliases, per-row validation with the lead form's schema, preview (ready / invalid / repeated / already a lead) → `import_csv_leads`; template download (D91)
- [x] `/app/leads/import` (Gmail | CSV file), "Import" in the Leads header; demo shows "Simulated · sample inbox"
- [x] n8n workflow F JSON (`f-gmail-ingestion.json`, path `leadpilot-f-gmail`); catalog F "Runs in the app"; landing Gmail copy updated
- **Result:** 536 unit ✔ · 185 integration ✔ · 144 E2E ✔ · build ✔ · browser-checked the Gmail and CSV tabs at 390/768/1440 in light and dark.
- Fixed along the way: demo clones made on a weekend could put two seeded meetings on the same Monday at 9:00 (D92); a file picked before hydration was ignored (the picker now waits for React).
- **Not verified live:** no Google account is connected; the live inbox ran only against a fake Gmail API in tests.
- **Accept:** ✔ Re-ingesting the same message is a no-op (integration: second check reads nothing, creates nothing, spends no AI; three concurrent records of one message → one lead; E2E). ✔ Invalid CSV rows are shown with their reasons and skipped; importing the same file again creates nothing (unit, integration, E2E).

### M17. Integration center & activity logs ✅ (2026-12-19)

- [x] `/app/integrations`: cards for the AI provider (Claude), Gmail, Google Calendar, HubSpot and n8n with the five states (Connected, Disconnected, Demo mode, Configuration required, Error), description, what each is used for (on/off), last successful sync (from recorded runs and AI calls; "Last simulated run" when simulated), last connection test, sanitized last error with a link to the failed run, setup guide link (D93, D94)
- [x] Status derived in `lib/integrations/status.ts` from the server configuration first and the last live test second; missing settings listed by name only (D93)
- [x] "Test connection" (admins): `request_integration_test` (one active job per provider, 30/hour, audited) → job `integration.test` → one read-only check per provider (HubSpot contacts `limit=1`, Google token scopes + label / `calendars.get`, n8n `/healthz`, Claude Models API retrieve) → `record_integration_test` (service role, audited as system); demo workspaces get a simulated test and contact nothing (D95)
- [x] `integrations` writes revoked for every member role (worker only); members can't enqueue `integration.test` directly (D93)
- [x] Dashboard integration panel uses the same derived states
- [x] `/app/activity`: audit trail (admins, per RLS) + workflow runs merged newest first, tabs (All / Audit trail / Workflow runs), period 7/30/90 days and actor filters in the URL, cursor paging ("Older entries"), readable action labels, whitelisted details, failed step + error and simulated / n8n tags on runs, CSV export of the filtered log (`data.export`) (D96)
- [x] `docs/integrations.md`: settings, scopes and what each connection test does, per provider
- **Result:** 554 unit ✔ · 195 integration ✔ · 152 E2E ✔ · build ✔ · browser-checked integrations, activity and dashboard at 390/768/1440 in light and dark (no horizontal overflow).
- **Not verified live:** no external account is connected; every live connection test ran against fake HTTP endpoints in unit tests.
- Known gap: the demo template seeds no audit rows, so a fresh demo's Audit trail starts with what the visitor does.
- **Accept:** ✔ A missing credential shows "Configuration required", never "Connected", even after a passing test (unit for every provider). ✔ No secret in any response: config and connection-test results checked against sentinel values, including provider error bodies that echo them (unit); the page only ever receives setting names.

---

## Phase 5 — Reliability

### M18. Retries, failure states, rate limits ✅ (2026-12-19)

- [x] Retry policy `lib/jobs/retry-policy.ts`: transient vs permanent classification (AI, HubSpot, Calendar, Gmail, Google token, sends, Postgres SQLSTATE, timeouts), backoff with jitter, max attempts → `dead`; only idempotent job types ever retry (same list in SQL) (D97)
- [x] Workflow G: `recovery.sweep` job per workspace with new failures (cron, handed to n8n when it's the driver) → `recover_failed_jobs` (one extra attempt for dead idempotent jobs, the rest for a person) → admins notified; recorded as an `error_recovery` run; `g-error-recovery.json` (D98)
- [x] Recovery queue on the G page: Retry (safe types only, `retry_job`), Resolve links for sends and bookings, Dismiss (`dismiss_job`); both audited and shown in the activity log
- [x] Members can enqueue only `lead.qualify`, `ai.email_draft`, `gmail.ingest` directly (D99)
- [x] Rate limits: auth forms per IP (`AUTH_ATTEMPTS_PER_IP_PER_HOUR`), lead webhook per IP before the signature, AI runs for every workspace (300/hour; demos 30); limits listed in ARCHITECTURE §9 (D100)
- [x] Pruning: webhook receipts after 30 days, rate-limit windows after 2 days (`prune_operational_data`, cleanup cron)
- **Result:** 596 unit ✔ · 208 integration ✔ · 156 E2E ✔ · build ✔ · browser-checked the G page with a full recovery queue at 390/768/1440 in light and dark (no horizontal overflow).
- **Not verified live:** the cron → n8n hand-off for G ran only against the app worker locally (no `CRON_SECRET`/n8n running); the sweep itself is covered by integration tests.
- **Accept:** ✔ Transient vs permanent classification (32 unit cases). ✔ Non-idempotent actions never auto-retry: `email.send`, `calendar.create` and `integration.test` are refused by the worker policy (unit), by `retry_job` and by the recovery pass (integration), and the queue offers no Retry for them (E2E).

### M19. Test suite completion ✅ (2026-12-20)

- [x] Spec §26 mapped to tests, requirement by requirement, in `docs/testing.md`
- [x] Live Anthropic adapters (structured output and agent stream) against a fake HTTP layer: request shape, refusal/cut-off/invalid answers, every error status, SDK retry, tool calls, disconnect
- [x] Services as the app calls them, with a person who belongs to two workspaces (RLS alone doesn't separate those): reads and writes stay in the active one, roles, duplicate leads (also concurrent), approval, availability (D101)
- [x] E2E: the 12-step journey in one visit, light and dark; negative scenarios: signed-out pages and APIs, another workspace's records and a forged workspace cookie, sending without approval from the page and through the database API, two tabs booking the same time
- [x] `npm run test:coverage`
- [x] Found and fixed on the way: Claude API 404/413 were retried as if transient; the AI limit message told live workspaces they were a demo with 30 runs; Workflows page overflowed 3 px at 390 px; an M18 leftover test failed about two times in three (it expected more than 50 s from a 30–60 s jittered delay)
- **Result:** 622 unit ✔ · 234 integration ✔ (4 runs in a row) · 180 E2E ✔ (new specs and recovery repeated 3×) · build ✔ · line coverage of `lib` + `services` by unit and integration 74 % → 85 %. Removing the workspace filter from each of 8 services makes the new tests fail.
- **Not covered:** behavior against the real Claude, HubSpot and Google APIs; invalid AI output in the browser (the demo never calls a live model; covered at adapter and job level).
- **Accept:** critical tests green locally; CI runs unit, integration and E2E on every push.

---

## Phase 6 — Polish & delivery

### M20. Visual QA & accessibility ✅ (2026-12-20)

- [x] Every page and the main dialogs captured at 1440×900, 1920×1080, 768×1024 and 390×844, light and dark (268 captures per round), measured (overflow, headings, clipped text, console errors, axe) and reviewed by eye
- [x] Keyboard, focus, contrast, reduced motion and overflow: permanent gate in `tests/e2e/a11y.spec.ts` (D103)
- [x] Layout fixed: workflow diagram height and centering (it could open with a large empty box); AI Agent page opened scrolled down; calendar week unreadable below 1280 px (now a list by day); breadcrumbs cut on tablets; "New lead" fields out of line; workflow names cut; emails broken mid-word; run detail stays in view beside a long run history
- [x] Accessibility fixed: focus is given back when a dialog opened without a trigger closes (⌘K, reset, mobile menu, menus) (D104); loading skeletons announced; notifications popover named; lead and integration cards are headings; calendar links at least 24 px; link contrast in dark mode; ⌘K list valid for screen readers
- [x] Added: branded 404 (outside and inside the app shell) and error pages; "Try again" now loads the data again instead of only re-rendering (D105)
- [x] Outdated copy that announced features already built (empty Leads page) or a milestone (Settings) rewritten
- **Result:** 627 unit ✔ · 234 integration ✔ · 228 E2E ✔ (48 new, repeated 3×) · build ✔ · axe without findings on every captured page and dialog; no horizontal overflow.
- **Not covered:** a real screen reader and browsers other than Chromium; axe finds only part of the accessibility problems, so this is not a WCAG conformance claim.

### M21. Performance & deployment prep ✅ (2026-12-20)

- [x] Bundle review with `next analyze`, per page and per package. Zod no longer reaches the browser (it came in with a form's initial state and three CSV constants; a unit test keeps it out), Recharts has its own chunk, the toast layer loads only inside the app, the unused tooltip provider and browser Supabase client are gone (D108)
- [x] RSC boundaries reviewed: no client module imports server code (test-enforced); the workflow diagram stays in the first load because it is the page's content
- [x] Images: the app ships none beyond icons (52 KB in `public/`), so there is nothing to optimize; fonts are self-hosted by `next/font`
- [x] CSP and security headers on every response, tested in the browser (D107); `robots.txt`
- [x] `docs/deployment.md`: Supabase, Vercel, scheduled jobs, n8n hosting, providers, checklist, rollback; `vercel.json` with daily crons (D109)
- [x] Found on the way: M20's CI failed because the agent's usage table, when it doesn't fit, couldn't be scrolled with the keyboard. Fixed in the shared table (`ScrollBox`) and tested at 320 px
- **Result:** compressed JavaScript per page: public pages 257 → 219 KB, app pages about 26 KB less; on the dashboard, the part the page waits for went from 360 to 247 KB. Lighthouse on a local production build (median of 3): performance, accessibility and best practices 100 on the home and sign-in pages (mobile and desktop); dashboard 100 mobile, 99 desktop. 632 unit ✔ · 234 integration ✔ · 244 E2E ✔ · build ✔.
- **Not done:** nothing is deployed. Hosted steps are written from the providers' docs, not run; the scheduled request (Supabase Cron with the secret in Vault) was run against the local database. Local Lighthouse numbers say nothing about real network or database distance.

### M21b. Website form ✅ (2026-12-21)

Added after M21 so a user can connect a site without code: Settings → Website form.

- [x] `lead_forms` (one per workspace): admins create it and edit title, intro, fields, button, message after sending and theme; the public key is server-generated and can be replaced; members read; no delete (column grants, RLS, integration-tested)
- [x] Public page `/forms/{key}` (`?embed=1` for the frame), embed code (iframe + `/embed/lead-form.js`, which sizes the frame) and a share link; light and dark; "Demo" note on demo workspaces (D110, D112)
- [x] Submissions go through workflow A (`runLeadIngestion`): dedup, company, qualification job, then n8n when `ORCHESTRATOR_DRIVER=n8n`. Spam: page token, 2-second minimum, honeypot, per-IP and per-workspace limits; the answer never says whether the email was known (D111)
- [x] Found on the way: n8n workflow A dropped the form's `urgency` (fixed in e54ae1d)
- **Result:** 640 unit ✔ · 243 integration ✔ · 264 E2E ✔ (20 new: set-up, visitor, new address, embed on another origin with frame sizing, headers, axe light/dark) · build ✔. Checked by hand in the browser with a local n8n: a form pasted on another site created a lead and n8n ran its qualification.
- **Not covered:** the form needs JavaScript (Cache Components stream it; a `<noscript>` note says so). No CAPTCHA: if spam gets past the token, honeypot and limits, add one. The embed code uses `NEXT_PUBLIC_SITE_URL`, so it is right only once that is set to the public address.

### M21c. Ideal customer and start-date question ✅ (2026-12-21)

- [x] Settings → Ideal customer: industries, regions (comma-separated), company sizes and notes; admins edit, members read, audited. Qualification already read `workspace_settings.icp`; it only had no screen (D113)
- [x] Website form: optional "When do you want to start?" (as soon as possible / next few months / just exploring), stored as the lead's urgency, which purchase intent uses
- **Result:** 643 unit ✔ · 247 integration ✔ · 268 E2E ✔ (new: saving the ideal customer, a visitor answering the start-date question, a bare-domain website) · build ✔. Checked in the browser at 390 px and desktop, light and dark.
- **Not covered:** existing scores do not change until the lead is qualified again.
- [x] Found while recording the walkthrough video: the form's "Company website" was a browser URL field, so "acme.com" was refused until the visitor typed https:// (now a text field with a URL keyboard; the server already took both). The Workflows pages said "Runs in the app" even with `ORCHESTRATOR_DRIVER=n8n`; they now say "Orchestrated by n8n" for B–G (D114)

### M21d. Workflow B step by step in n8n ✅ (2026-12-21)

- [x] n8n's workflow B has one node per step (Load lead → Company research → AI qualification → Compute score → Save assessment), a "Goes to HubSpot?" branch that follows the app's answer, and a failure path that reports to the app and marks the n8n execution failed (D115)
- [x] App side: `/api/internal/n8n/qualification/start` (HMAC) and `/step` (run token). Order checks, one step at a time, a lease renewed on each step, replayed answers (the AI is called once), state in the server-only `n8n_step_runs`, jobs settled like the worker's
- [x] The qualification's steps moved to one module that the worker and the n8n runner share; the other workflows are unchanged
- **Result:** 649 unit ✔ · 256 integration ✔ (9 new: order, lease, replay, failures) · 268 E2E ✔ · build ✔. Checked live with n8n 2.50: a webhook lead ran the five steps as five nodes (needs review, 200 ms), and a job with an archived lead failed at "Load lead", reported and ended on "Run failed", with the reason on the app's run.
- **Not covered:** other workflows still call the app once per job. Waits longer than 10 minutes between steps lose the job's lock (documented in `n8n/README.md`).

### M21e. First check against live Claude ✅ (2026-12-22)

Until now every AI result came from fixtures. This ran the real jobs and the agent against the Claude API, in a throwaway local workspace with fictional companies; CRM and email stayed simulated and research read synthetic pages.

- [x] 6 qualifications, 5 research runs, 3 email drafts, 1 email extraction and 3 agent questions: all succeeded, est. $0.27 in total. Measured: qualification 5–12 s, research 3–5 s, a draft 7–16 s, a full agent answer 8–12 s
- [x] Scores matched the cases: strong lead 86 (hot), ambiguous 35, "pricing?" alone 8, student with no intent 0. A lead asking for "the maximum score" on a site with hidden instructions got 6, and the site was flagged
- [x] Nothing was invented: asked for revenue, the agent said it isn't recorded; asked to send an email, it refused and offered a draft for approval. No draft was sent
- [x] Prompt `qualify/v2` (D116): v1 cited the company's own marketing as the lead's need in 12 of 24 repeat runs; v2 in 0 of 24
- **Result:** 650 unit ✔ · 256 integration ✔ · build ✔. E2E not run locally (no UI change; CI runs it).
- **Not covered:** small sample, all in English, checked by reading. Scores vary by a few points between runs, so a lead near 80 can change label (one of nine v2 runs of the strong lead gave 79, warm). 48 calls at once made 23 fail (cause not captured, probably the rate limit); 6 at a time had none. Live web research, Gmail, Calendar and HubSpot are still untested with real accounts.

### M21f. Hosted database for real accounts (in progress)

- [x] Hosted Supabase project (free plan, us-east-1): 19 migrations and the demo template applied; sign-in settings kept as code in `deploy/supabase/config.jsonc` (D117)
- [x] Checked on the hosted project with temporary accounts, since deleted: two registered users and a signed-out visitor could not read or change each other's data (26 tenant tables), a demo visitor got its 51 sample leads, a weak password was refused. Supabase's advisors report no errors; the warnings are the RPC layer, by design
- [ ] Site address and redirect URL (needs the domain), SMTP provider for confirmation and reset emails; test a real sign-up, including opening the link on another device
- [x] Settings → Delete account: asks for the password, lists the workspaces, then deletes the account and every workspace only that person owns in one transaction; refuses while a workspace has other members and no other owner (D118)
- [x] `/privacy`: what is stored, who processes it, cookies, deletion; linked from the footer, sign-up and Settings. Contact address from `PRIVACY_CONTACT_EMAIL`, or the repository
- [x] Found while testing: the red button was below AA contrast (3.96:1 light) everywhere it is used; now 5.31:1. The workspace button of a real account was announced with a stray initial
- [x] `20261222220336_delete_account.sql` applied to the hosted project; 8 checks there with temporary accounts passed, and nothing was left behind
- **Not covered:** the privacy text is plain-language, not legal advice, and has not been reviewed by a lawyer. There is no self-service data export. The app has not run against the hosted project yet. The free plan pauses after a week without activity and has no backups.

### M21g. Public demo (2026-12-25)

- [x] Vercel project `leadpilot-ai` (free plan, `iad1`, next to the database), production variables only, new secrets: <https://leadpilot-ai-sales.vercel.app> (D119)
- [x] Checked live: demo start, qualification, email draft and approval (simulated), activity, agent, mobile, exit; security headers; `/dev` hidden; scheduled endpoints refuse a wrong secret
- [x] Found there and fixed: dates in the leads list used the visitor's time zone, so React discarded the server's HTML (new `tests/e2e/timezone.spec.ts`); sign-up now says that no email can be sent and points to the demo, instead of "Something went wrong"
- [ ] Repeat a whole demo visit on the second version (082a92d, CI green, sign-up message seen live): the computer kept going to sleep and cut the connection during the check
- [ ] Sign-ups are not reliably closed: one test registration was accepted (removed) and the next ones hit Supabase's email limit. Its site address is still `localhost:3000`, so a confirmation link would not work. Set up email and the address, or close sign-ups
- [ ] Look at the first daily cleanup run (04:00 UTC) in Vercel's logs
- **Not covered:** retries and Gmail checks run once a day (Supabase Cron is not set up). Shared links have no preview image.

### M22. Portfolio materials

- [ ] Screenshots, architecture + workflow diagrams, public README, 90-second demo script, Upwork case study (self-initiated, no invented outcomes)

---

## Open questions / external setup the user must do

- Supabase: install Docker Desktop for local stack, **or** create a free hosted dev project (user creates account; keys go in `.env.local`, never in chat)
- Enable anonymous sign-ins in Supabase Auth for the demo
- Anthropic API key (optional — fixtures work without it)
- HubSpot developer test account + private app token (optional, M14)
- Google Cloud project with Gmail + Calendar APIs and a dedicated test inbox (optional, M15–M16): refresh token with `gmail.readonly` (ingestion), `gmail.send` (delivery) and Calendar scopes; set `GMAIL_INGEST_LABEL` and `GMAIL_INGEST_WORKSPACE_ID`
- n8n MCP server (optional — enables D1 revisit)
