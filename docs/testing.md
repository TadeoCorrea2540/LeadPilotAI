# Testing

| Suite       | Command                    | Needs                                        |
| ----------- | -------------------------- | -------------------------------------------- |
| Unit        | `npm test`                 | nothing                                      |
| Integration | `npm run test:integration` | local Supabase (`db:start`, `db:env`)        |
| End to end  | `npm run test:e2e`         | local Supabase and a build (`npm run build`) |
| Coverage    | `npm run test:coverage`    | local Supabase (runs unit and integration)   |

CI runs all of them on every push to `main` and every pull request. No suite uses a real AI, HubSpot
or Google account: live adapters are tested against a fake HTTP layer, and the demo is always
simulated. Behavior against the real providers is **not** covered here.

Integration and E2E tests share one local database, so run one after the other.

## What the spec asks for, and where it is

**Unit** (`tests/unit`)

| Requirement                     | Tests                                                    |
| ------------------------------- | -------------------------------------------------------- |
| Lead scoring, thresholds        | `scoring`                                                |
| Structured AI output validation | `ai`, `anthropic-adapter`, `research`                    |
| Lead normalization, duplicates  | `leads-normalize`, `leads-csv`                           |
| Permission logic                | `permissions`                                            |
| Approval state transitions      | `email`, plus integration `rpc`, `email`, `services`     |
| Appointment availability        | `calendar-time`, plus integration `calendar`, `services` |

**Integration** (`tests/integration`)

| Requirement                  | Tests                                                               |
| ---------------------------- | ------------------------------------------------------------------- |
| Lead ingestion, webhook auth | `webhooks`, `ingestion`                                             |
| Database persistence         | `rpc`, `services`                                                   |
| Workspace isolation          | `rls` (every tenant table), `services` (a person in two workspaces) |
| AI provider adapters         | unit `anthropic-adapter` (fake HTTP), `qualification`, `agent`      |
| Workflow callbacks           | `webhooks` (n8n callback)                                           |
| HubSpot mock synchronization | `crm`, unit `hubspot`                                               |
| Gmail mock delivery          | `email`, unit `email`                                               |
| Calendar synchronization     | `calendar`, unit `calendar-google`                                  |
| Retry and failure handling   | `recovery`, unit `retry-policy`                                     |

**End to end** (`tests/e2e`, at 1440×900, 1920×1080, 768×1024 and 390×844)

| Requirement                              | Tests                                                                                                                                     |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The 12-step demo journey, light and dark | `journey`                                                                                                                                 |
| Unauthorized access                      | `negative`, `auth`                                                                                                                        |
| Invalid webhook credentials, duplicates  | `webhooks`                                                                                                                                |
| External API failures                    | `recovery`, `workflows`                                                                                                                   |
| Cross-workspace data access              | `negative`, `demo`                                                                                                                        |
| Email sending without approval           | `negative` (page and direct database API)                                                                                                 |
| Duplicate appointments                   | `negative` (two tabs, same time)                                                                                                          |
| Invalid AI responses                     | integration `qualification`, unit `anthropic-adapter` — not in the browser: the demo never calls a live model                             |
| Accessibility and keyboard               | `a11y`: axe on every page and the main dialogs, focus, reduced motion; unit `ui-states`                                                   |
| Security headers and CSP                 | `security-headers`: headers on pages, redirects and APIs; the app runs without violations; other origins refused; unit `security-headers` |

The journey also fails on horizontal overflow, a missing or repeated `h1`, or an uncaught page error.
