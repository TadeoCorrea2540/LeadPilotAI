# Deployment

How to put LeadPilot AI online: the app on **Vercel**, the database and sign-in on **Supabase**, and
optionally **n8n** on its own host.

> Steps 1–4 have been done once: the demo runs at <https://leadpilot-ai-sales.vercel.app> (2026-12-25), on free plans, with
> every integration simulated. Not done yet: the site address and email in Supabase (so no new
> accounts), and steps 5–6, which follow the providers' documentation as of December 2026. Plans and limits change: check the linked pages before relying on them.

```
Browser ──► Vercel (Next.js) ──► Supabase (Postgres, Auth)
              ▲   │
              │   ├──► Claude · HubSpot · Google   (optional, server side only)
              │   └──► n8n host (optional)
              └── Supabase Cron, every 5 minutes
```

The browser only talks to the app. Keys stay in Vercel's server environment.

**The smallest useful deployment** is steps 1–5 with no provider keys: the full demo, with every
integration simulated and labeled so. Add providers later, one at a time (step 6).

## Costs to know about first

| Service  | Free plan                                                                                                                                | Why you might need a paid one                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Vercel   | Works. [Cron jobs run at most once a day](https://vercel.com/docs/cron-jobs/usage-and-pricing); functions run up to 300 s                | Commercial use (check Vercel's terms), more frequent Vercel crons                            |
| Supabase | Works. [Paused after 1 week without activity](https://supabase.com/pricing); 2 active projects                                           | A demo that must always be up; backups                                                       |
| Email    | Supabase's built-in sender is [2 messages an hour and only to pre-authorized addresses](https://supabase.com/docs/guides/auth/auth-smtp) | Not usable for real sign-ups: connect an SMTP provider. The demo needs no email              |
| n8n      | Not needed. The app runs every job itself (`ORCHESTRATOR_DRIVER=inline`)                                                                 | Only to show the workflows running in n8n; needs an always-on host                           |
| Claude   | Not needed. `AI_PROVIDER=fixture` returns labeled sample results                                                                         | Real AI is billed per use. Limits: 300 runs an hour per workspace, and demos stay on samples |

## 1. Supabase project

1. Create a project in the region closest to your users. Keep the database password in a password manager.
2. Apply the schema. Look at the dry run before the real one:

   ```bash
   npx supabase login
   npx supabase db push --remote=PROJECT_REF --include-seed --dry-run
   npx supabase db push --remote=PROJECT_REF --include-seed
   ```

   `--include-seed` loads `supabase/seed.sql`: one template workspace with fictional data that every
   demo is copied from. It creates no users or passwords. **Without it `/demo` cannot start.** Include
   it the first time only.

3. Apply the sign-in settings in [`deploy/supabase/config.jsonc`](../deploy/supabase/config.jsonc)
   (anonymous sign-ins and their rate limit, password rules, email confirmation). Only what that file
   declares is changed:

   ```bash
   npx supabase config diff --workdir deploy --remote=PROJECT_REF
   npx supabase config push --workdir deploy --remote=PROJECT_REF
   ```

   What it sets, and what is left to do in **Authentication**:

   - **URL configuration:** site URL `https://YOUR_DOMAIN`, redirect URL `https://YOUR_DOMAIN/**`.
     Confirmation and password-reset links fail without them.
   - **Providers:** turn on **anonymous sign-ins** (the demo uses them) and keep email confirmation on.
   - **Passwords:** at least 8 characters, letters and digits (the app checks the same).
   - **Rate limits:** raise the anonymous one
     ([30 an hour per IP by default](https://supabase.com/docs/guides/auth/auth-anonymous)). Sign-ins
     happen on the server, so Supabase sees Vercel's addresses, not each visitor's. The app applies its
     own limit per visitor (`DEMO_STARTS_PER_IP_PER_HOUR`, `AUTH_ATTEMPTS_PER_IP_PER_HOUR`).
   - **SMTP:** your own provider, if people will sign up.

   Don't push `supabase/config.jsonc`: it describes the local stack (localhost URLs, no email
   confirmation). Always pass `--workdir deploy`.

4. From **Settings → API keys** you need the project URL, the publishable key (`sb_publishable_…`) and
   a secret key (`sb_secret_…`).

## 2. Vercel project

1. Import the GitHub repository. Framework, build command and Node version (24, from `package.json`)
   are detected.
2. Set the function region next to the Supabase region: every page makes several database calls.
3. Add the environment variables **for Production only**:

   | Variable                               | Value                                                                                           |
   | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
   | `NEXT_PUBLIC_SITE_URL`                 | `https://YOUR_DOMAIN`, no trailing slash                                                        |
   | `PRIVACY_CONTACT_EMAIL`                | Optional: public address shown on `/privacy`. Read at build time, so redeploy after changing it |
   | `NEXT_PUBLIC_SUPABASE_URL`             | Project URL                                                                                     |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key                                                                                 |
   | `SUPABASE_SECRET_KEY`                  | Secret key. Mark it sensitive; it bypasses Row Level Security                                   |
   | `CRON_SECRET`                          | `openssl rand -hex 32`                                                                          |
   | `LEAD_WEBHOOK_SECRET`                  | `openssl rand -hex 32`, only if leads will arrive through webhooks                              |

   Everything else has a safe default: sample AI, simulated email, calendar and CRM. The full list with
   explanations is in [`.env.example`](../.env.example).

   `NEXT_PUBLIC_*` values are fixed **at build time**: redeploy after changing one. The `https://` in
   `NEXT_PUBLIC_SITE_URL` also turns on HSTS and `upgrade-insecure-requests`.

4. Previews: give them their own Supabase project, or no Supabase variables at all. Never production's:
   a preview runs unreviewed code with a key that bypasses Row Level Security.

## 3. First deploy

Deploy, then go through the [checklist](#checklist). If the project is connected to GitHub, every push
to `main` goes live. The current one is not: a person decides when, from a clean copy of the commit CI
approved, so no local file is uploaded:

```bash
git clone --branch main https://github.com/TadeoCorrea2540/LeadPilotAI.git /tmp/leadpilot-deploy
cd /tmp/leadpilot-deploy
npx vercel link --yes --project leadpilot-ai
npx vercel deploy --prod
```

A new `*.vercel.app` address can answer 404 for a few seconds. Later deploys: apply the migrations first, then the
code. Write each migration so the version still running keeps working (add first, remove in a later
release).

## 4. Scheduled work

| Endpoint                     | What it does                                                                     | How often       |
| ---------------------------- | -------------------------------------------------------------------------------- | --------------- |
| `/api/internal/cron/jobs`    | Retries due jobs, frees stuck ones, queues recovery passes and Gmail checks      | Every 5 minutes |
| `/api/internal/cron/cleanup` | Deletes expired demo workspaces, old webhook receipts and old rate-limit windows | Daily           |

`vercel.json` schedules both **once a day**, because a more frequent schedule makes the deployment fail
on Vercel's free plan. Actions run right after a person clicks, without waiting for this; what waits for
the schedule is retries and Gmail checks. For those, either:

- **Vercel Pro:** change the `jobs` schedule in `vercel.json` to `*/5 * * * *`; or
- **any plan, with Supabase Cron:** run this in the SQL editor, with your domain and the `CRON_SECRET`
  from step 2. The secret goes to Supabase Vault, not into the job's definition.

  ```sql
  create extension if not exists pg_cron;
  create extension if not exists pg_net;

  select vault.create_secret('YOUR_CRON_SECRET', 'leadpilot_cron_secret');

  select cron.schedule('leadpilot-jobs', '*/5 * * * *', $$
    select net.http_get(
      url := 'https://YOUR_DOMAIN/api/internal/cron/jobs',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                      where name = 'leadpilot_cron_secret')),
      timeout_milliseconds := 60000
    );
  $$);
  ```

  See the answers with `select status_code, content from net._http_response order by id desc limit 5;`
  and stop it with `select cron.unschedule('leadpilot-jobs');`. Don't put this in a migration: it holds a
  secret and a production address.

Running both schedules is safe: a job is claimed by one run only. A wrong secret answers 401, a missing
`CRON_SECRET` 503.

## 5. n8n (optional)

A deployed app **cannot reach n8n on your computer**. To run the workflows in n8n you need an always-on
host with HTTPS: n8n Cloud, or a small server with Docker and a reverse proxy.

Two requirements narrow the choice: the workflows' Code nodes need `NODE_FUNCTION_ALLOW_BUILTIN=crypto`
and `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, so the host must let you set environment variables. Check this
before paying for a managed plan.

`docker-compose.yml` is for local use. On a server, change:

| Variable                                                     | Value                                                                                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `N8N_HOST`, `N8N_PROTOCOL`                                   | Your n8n domain, `https`                                                                                                                                     |
| `N8N_WEBHOOK_URL` and `N8N_PROXY_HOPS=1`                     | [Public address behind a reverse proxy](https://docs.n8n.io/hosting/configuration/configuration-examples/webhook-url/). `WEBHOOK_URL` is its deprecated name |
| `N8N_SECURE_COOKIE`                                          | Remove it: `false` is for local HTTP only                                                                                                                    |
| `N8N_ENCRYPTION_KEY`                                         | Set it once and back it up: without it, saved credentials can't be read                                                                                      |
| `LEADPILOT_APP_URL`                                          | `https://YOUR_DOMAIN`                                                                                                                                        |
| `LEADPILOT_APP_TO_N8N_SECRET`, `LEADPILOT_N8N_TO_APP_SECRET` | The same values as `APP_TO_N8N_SECRET` and `N8N_TO_APP_SECRET` in Vercel                                                                                     |

Import and publish the workflows as in [`n8n/README.md`](../n8n/README.md). Then, in Vercel, set
`ORCHESTRATOR_DRIVER=n8n`, `N8N_WEBHOOK_BASE_URL=https://YOUR_N8N_DOMAIN/webhook` and the two secrets.
If n8n doesn't answer within 5 seconds the app runs the job itself. Demo workspaces never use n8n.

n8n's Sustainable Use License covers internal use; review it before selling a service built on it.

## 6. Real providers (optional)

Add one at a time, and press **Test connection** in Integrations after each. Tests only read.

| Provider        | Variables                                                                                       | Before you turn it on                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Claude          | `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`                                                    | Billed per use. Set a spend limit in the Claude Console. Leave `DEMO_ALLOW_LIVE_AI=false` on a public demo |
| HubSpot         | `HUBSPOT_ACCESS_TOKEN`                                                                          | Hot and Warm leads of non-demo workspaces are written to that account                                      |
| Gmail (reading) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GMAIL_INGEST_WORKSPACE_ID` | A dedicated mailbox, read-only scope, one label, one workspace                                             |
| Gmail (sending) | the above, `EMAIL_DELIVERY=gmail`, `EMAIL_ALLOWED_RECIPIENT_DOMAINS`                            | Real email. Each message still needs approval in the app; other domains are refused                        |
| Google Calendar | the Google credentials, `CALENDAR_SYNC=google`, `GOOGLE_CALENDAR_ID`                            | Creates real events after a person confirms the time                                                       |

What each one does and its permissions: [`docs/integrations.md`](integrations.md).

## Checklist

Before:

- [ ] CI is green on the commit you deploy
- [ ] `git log -p | grep -E 'sk-ant-|sb_secret_'` finds no real key
- [ ] `CRON_SECRET` and the other secrets are new, not the local ones
- [ ] `ENABLE_DEV_PAGES` is unset

After:

- [ ] `curl -I https://YOUR_DOMAIN` shows `content-security-policy` and `strict-transport-security`
- [ ] `/demo` opens a workspace with sample leads (if not: seed, anonymous sign-ins)
- [ ] Qualify a lead, draft an email, approve it: labeled simulated, and visible in Activity
- [ ] Sign up with a real address: the link in the email opens your domain, not localhost
- [ ] Integrations shows no provider as Connected that you didn't configure
- [ ] `/api/internal/cron/jobs` answers 401 without the secret, and 200 in the scheduler's log
- [ ] A signed-out visit to `/app` goes to sign-in
- [ ] `/privacy` is true for this deployment: region, hosting provider, connections turned on
- [ ] A test account can delete itself in Settings
- [ ] Supabase's Security Advisor has no errors

## When something goes wrong

- **Bad release:** use Vercel's instant rollback. The database doesn't roll back: fix it with a new
  migration, never by editing an applied one.
- **Leaked secret:** replace it in Vercel and redeploy. A new `LEAD_WEBHOOK_SECRET` changes every
  workspace's webhook key; a new `CRON_SECRET` must also be updated in Supabase Vault.
- **Logs:** one JSON line per event in Vercel's function logs, with secrets removed and emails masked.
- **Emails "Delivery unknown" or meetings "Needs review":** never sent again automatically. A person
  checks the mailbox or calendar and marks the result.

## Known limits

- The Content Security Policy allows inline scripts: pages are prerendered, so there is no per-request
  nonce (decision D107). It still blocks scripts, requests and frames from other origins.
- There is no error-tracking service or uptime monitor; logs are the only signal.
- One Google account and one HubSpot account per deployment, not per workspace.
- The app has not been load-tested.
