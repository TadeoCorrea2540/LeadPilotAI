# LeadPilot AI

AI-assisted lead qualification and sales-ops workspace: capture inbound leads, research and
score them with an explainable rubric, draft follow-ups that a human approves, sync to a CRM and
book meetings — with every automated step traceable.

**[Try the live demo](https://leadpilot-ai-sales.vercel.app/demo)**: no account needed, you get a private copy of fictional data.

> **Status:** portfolio project, in active development. See [TASKS.md](TASKS.md) for milestone
> progress and [ARCHITECTURE.md](ARCHITECTURE.md) for design and decisions. Demo data is
> fictional and all demo integrations are simulated.

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui ·
Supabase (Postgres, Auth, Row Level Security) · Zod · Vitest · Playwright · n8n · Anthropic API.

## Local development

Requirements: Node 24 (`.nvmrc`), Docker Desktop.

```bash
npm ci
npm run db:start      # local Supabase in Docker (first run downloads images)
npm run db:env        # writes the local Supabase URL and keys to .env.local
npm run db:reset      # applies migrations and loads the fictional demo template
npm run dev           # http://localhost:3000
```

Open `/demo` to explore a private copy of the fictional sample workspace, or sign up at
`/sign-up` (local email confirmation is off; emails go to Mailpit at http://127.0.0.1:54324).

Optional: run the automation workflows in a local n8n (`docker compose up -d n8n`) and send leads
to the signed lead webhook. Setup, import steps and the HTTP contract: [n8n/README.md](n8n/README.md).

## Tests

```bash
npm run check             # lint + typecheck + unit tests
npm run test:integration  # database, services and jobs against the local database
npm run test:e2e          # Playwright at 4 viewports (run `npm run build` first)
```

What each suite covers, and what it doesn't: [docs/testing.md](docs/testing.md).

## Deployment

Vercel and Supabase, with n8n optional on its own host. Steps, costs to know about and a checklist:
[docs/deployment.md](docs/deployment.md). The demo runs at
[leadpilot-ai-sales.vercel.app](https://leadpilot-ai-sales.vercel.app); new accounts are not open there yet (no email provider).

## Security notes

- Row Level Security on every table; tenant isolation is covered by integration tests for each table.
- A Content Security Policy limits the browser to this app's own origin.
- Secrets live only in server environment variables, never in the database or browser bundles.
- Emails and calendar events are never sent without an explicit in-app approval.
- Inbound webhooks and n8n callbacks are HMAC-signed, time-limited and idempotent; a repeated
  delivery returns the original answer instead of creating a second lead.
