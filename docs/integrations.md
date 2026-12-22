# Integrations setup

LeadPilot AI talks to external services only from the server, with credentials kept in
environment variables (`.env.local` locally, the host's secret store in production). Nothing here
is a self-service OAuth flow: per the MVP scope, live credentials are configured server-side for
**one dedicated development workspace and test accounts**. Demo workspaces never contact any of
these services; every result there is simulated and labeled.

The **Integrations** page (`/app/integrations`) shows each service in one of five states:

| State                      | Meaning                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Demo mode**              | Demo workspace: simulated, nothing contacted.                                                                 |
| **Configuration required** | A required setting is missing (the card lists the setting names, never values). The app simulates instead.    |
| **Disconnected**           | Credentials are set but the integration is switched off, or it is on and hasn't passed a connection test yet. |
| **Connected**              | Configured, switched on, and the last live connection test passed.                                            |
| **Error**                  | Configured and switched on, but the last live connection test failed (the card shows the sanitized reason).   |

Configuration is read first: if a credential is removed after a passing test, the card reads
**Configuration required**, never Connected. **Test connection** (admins) runs one read-only check;
it never sends an email, creates an event or writes to a CRM. Every test is recorded in the
activity log.

## AI provider (Claude)

| Setting                                                                     | Value                                                    |
| --------------------------------------------------------------------------- | -------------------------------------------------------- |
| `AI_PROVIDER`                                                               | `anthropic` (`fixture` = labeled sample outputs, no API) |
| `ANTHROPIC_API_KEY`                                                         | A key from the Claude Console                            |
| `AI_MODEL_QUALIFY`, `AI_MODEL_RESEARCH`, `AI_MODEL_AGENT`, `AI_MODEL_DRAFT` | Model IDs (defaults in `.env.example`)                   |
| `DEMO_ALLOW_LIVE_AI`                                                        | Leave `false`: demo workspaces stay on fixtures          |

Connection test: retrieves `AI_MODEL_QUALIFY` from the Models API (`GET /v1/models/{id}`), which
confirms the key and the model without generating tokens. `AI_PROVIDER=openai` is not implemented
and shows as Configuration required.

## Gmail

One Google account (a dedicated test account) is used for both sending and reading.

| Setting                                                            | Value                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | OAuth client and a refresh token for the test account               |
| `EMAIL_DELIVERY`                                                   | `gmail` to send approved emails; `simulated` otherwise              |
| `EMAIL_ALLOWED_RECIPIENT_DOMAINS`                                  | Required when sending: comma-separated domains live email may go to |
| `GMAIL_INGEST_WORKSPACE_ID`                                        | The one workspace whose inbox checks read the label (empty = off)   |
| `GMAIL_INGEST_LABEL`                                               | The label read for new leads (default `leadpilot-inbound`)          |

Scopes: `https://www.googleapis.com/auth/gmail.send` for sending,
`https://www.googleapis.com/auth/gmail.readonly` for reading the label.

Connection test: exchanges the refresh token, checks the granted scopes against what is switched
on, and, when reading is on, looks up the label. Nothing is sent.

## Google Calendar

| Setting              | Value                                                        |
| -------------------- | ------------------------------------------------------------ |
| Google credentials   | As for Gmail (same account)                                  |
| `GOOGLE_CALENDAR_ID` | The calendar meetings are booked in (e.g. `primary`)         |
| `CALENDAR_SYNC`      | `google` to book for real; `simulated` keeps them in the app |

Scope: `https://www.googleapis.com/auth/calendar`. Connection test: exchanges the token and reads
the calendar (`calendars.get`, shown with its time zone). No event is created.

## HubSpot

| Setting                | Value                                                     |
| ---------------------- | --------------------------------------------------------- |
| `HUBSPOT_ACCESS_TOKEN` | A private app token from a HubSpot developer test account |

Scopes: `crm.objects.contacts.read`, `crm.objects.contacts.write`, `crm.objects.companies.read`,
`crm.objects.companies.write`. Connection test: `GET /crm/v3/objects/contacts?limit=1`
(401 = invalid token, 403 = missing scope). Nothing is written.

## n8n

| Setting                                  | Value                                                    |
| ---------------------------------------- | -------------------------------------------------------- |
| `ORCHESTRATOR_DRIVER`                    | `n8n` to hand jobs to n8n; `inline` = the app runs them  |
| `N8N_WEBHOOK_BASE_URL`                   | e.g. `http://localhost:5678/webhook`                     |
| `APP_TO_N8N_SECRET`, `N8N_TO_APP_SECRET` | HMAC keys (32+ characters) shared with n8n's credentials |

Workflow import and the signed contract: [`n8n/README.md`](../n8n/README.md). Workflow B runs one
n8n node per step (load, research, AI, score, save); the others call the app once per job. Connection test:
`GET /healthz` on the n8n instance (the origin of `N8N_WEBHOOK_BASE_URL`), which answers 200 when
n8n's server is reachable.

## Website form

Needs `LEAD_WEBHOOK_SECRET` (it checks the page tokens) and `NEXT_PUBLIC_SITE_URL` set to the
public address, which the link and the embed code use. An admin creates the form in Settings →
Website form and pastes the embed code into their site; the link works on its own too. Messages go
through the same ingestion as the lead webhook, so with `ORCHESTRATOR_DRIVER=n8n` n8n qualifies them
like any other lead. Turn on "Company website" and ask for a work email so the research has a domain to read, and "When do you want to start?" to fill the lead's urgency. Profile fit compares companies with Settings → Ideal customer. Nothing to set up in n8n: workflow A is only for senders that sign requests
themselves.

## What is never shown

Settings are named but their values are never returned to the browser, logged, or stored in the
database. Connection test messages are built from HTTP status codes and fixed text, not from
provider response bodies.
