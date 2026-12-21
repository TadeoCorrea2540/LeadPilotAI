/**
 * Writes the importable n8n workflows in n8n/workflows/ (run: npm run n8n:generate).
 *
 * n8n only sequences: each workflow checks a signature, answers its caller and
 * calls the app, which runs, validates and records the actual steps. A node's
 * `notes` end with "LeadPilot steps: …", the catalog steps it covers;
 * tests/unit/n8n-workflows.test.ts checks those against src/lib/workflows/catalog.ts.
 *
 * Secrets never appear here: nodes read them from the n8n container's
 * environment ($env.LEADPILOT_*), see n8n/README.md. Ids are derived from
 * names so regenerating gives the same files.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

type Node = {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  notes?: string;
  notesInFlow?: boolean;
  webhookId?: string;
  retryOnFail?: boolean;
  maxTries?: number;
  waitBetweenTries?: number;
  onError?: string;
};

const stableId = (...parts: string[]) => {
  const h = createHash("sha256").update(parts.join("/")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const notes = (text: string, steps: string[] = []) =>
  `${text}\nLeadPilot steps: ${steps.length ? steps.join(", ") : "none"}`;

// ── Code node bodies (JavaScript run by n8n) ─────────────────────────────────

const VERIFY_APP_SIGNATURE = `// Checks that LeadPilot sent this request (HMAC-SHA256 with APP_TO_N8N_SECRET).
// The app signs timestamp + "." + JSON.stringify(body); parsing and
// re-serializing its compact JSON gives the same text back.
const crypto = require('crypto');
const item = $input.first().json;
const secret = String($env.LEADPILOT_APP_TO_N8N_SECRET || '');
const headers = item.headers || {};
const body = item.body || {};
const ts = String(headers['x-lp-timestamp'] || '');
const received = String(headers['x-lp-signature'] || '');
const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + JSON.stringify(body)).digest('hex');
const fresh = /^\\d{1,12}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) <= 300;
// Compare hashes so the check takes the same time whatever was received.
const same = crypto.timingSafeEqual(
  crypto.createHash('sha256').update(expected).digest(),
  crypto.createHash('sha256').update(received).digest(),
);
const valid = secret.length >= 32 && fresh && same;
return [{ json: {
  valid,
  job_id: valid ? String(body.job_id || '') : '',
  job_type: valid ? String(body.job_type || '') : '',
  correlation_id: valid ? (body.correlation_id || null) : null,
} }];`;

const SIGN_CALLBACK = `// Signs the callback that asks LeadPilot to run the job (N8N_TO_APP_SECRET).
// A retry of this node sends the same key, so the app answers it only once.
const crypto = require('crypto');
const item = $input.first().json;
const secret = String($env.LEADPILOT_N8N_TO_APP_SECRET || '');
const body = JSON.stringify({ job_id: item.job_id, n8n_execution_id: String($execution.id) });
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
return [{ json: { body, timestamp, signature, idempotencyKey: 'n8n:' + $execution.id + ':' + item.job_id } }];`;

const SIGN_LEAD = `// Builds the lead for LeadPilot and signs it with this workspace's webhook key
// (Settings → Lead webhook in the app). Unknown fields are dropped.
const crypto = require('crypto');
const input = $input.first().json.body || {};
const pick = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const lead = {
  external_id: pick(input.external_id) ?? pick(input.id),
  source: 'form',
  full_name: pick(input.full_name) ?? pick(input.name),
  email: pick(input.email),
  job_title: pick(input.job_title),
  phone: pick(input.phone),
  company_name: pick(input.company_name) ?? pick(input.company),
  website: pick(input.website),
  message: pick(input.message),
  budget: pick(input.budget),
  // Any other value is left out: LeadPilot would refuse the whole lead.
  urgency: ['low', 'medium', 'high'].find((u) => u === String(input.urgency).toLowerCase()),
};
const body = JSON.stringify(lead);
const key = String($env.LEADPILOT_LEAD_WEBHOOK_KEY || '');
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = 'sha256=' + crypto.createHmac('sha256', key).update(timestamp + '.' + body).digest('hex');
// A resent form with the same external id gets the first answer back.
const idempotencyKey = lead.external_id
  ? 'form:' + String(lead.external_id).replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 150)
  : 'n8n-execution:' + $execution.id;
return [{ json: { body, timestamp, signature, idempotencyKey } }];`;

// ── Node builders ────────────────────────────────────────────────────────────

const webhook = (
  wf: string,
  name: string,
  path: string,
  note: string,
  extra: Record<string, unknown> = {},
): Node => ({
  id: stableId(wf, name),
  name,
  type: "n8n-nodes-base.webhook",
  typeVersion: 2.1,
  position: [0, 0],
  webhookId: stableId(wf, name, "webhook"),
  parameters: { httpMethod: "POST", path, responseMode: "responseNode", options: {}, ...extra },
  notes: note,
  notesInFlow: true,
});

const code = (wf: string, name: string, jsCode: string, note: string): Node => ({
  id: stableId(wf, name),
  name,
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [0, 0],
  parameters: { jsCode },
  notes: note,
});

const ifValid = (wf: string): Node => ({
  id: stableId(wf, "Signature valid?"),
  name: "Signature valid?",
  type: "n8n-nodes-base.if",
  typeVersion: 2.2,
  position: [0, 0],
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [
        {
          id: stableId(wf, "Signature valid?", "condition"),
          leftValue: "={{ $json.valid }}",
          rightValue: "",
          operator: { type: "boolean", operation: "true", singleValue: true },
        },
      ],
      combinator: "and",
    },
    options: {},
  },
  notes: notes("Unsigned or stale requests stop here."),
});

const respond = (
  wf: string,
  name: string,
  code: number | string,
  body: string,
  note: string,
): Node => ({
  id: stableId(wf, name),
  name,
  type: "n8n-nodes-base.respondToWebhook",
  typeVersion: 1.1,
  position: [0, 0],
  parameters: { respondWith: "json", responseBody: body, options: { responseCode: code } },
  notes: note,
});

const signedPost = (
  wf: string,
  name: string,
  url: string,
  note: string,
  passThrough = false,
): Node => ({
  id: stableId(wf, name),
  name,
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [0, 0],
  parameters: {
    method: "POST",
    url,
    sendHeaders: true,
    headerParameters: {
      parameters: [
        { name: "x-lp-timestamp", value: "={{ $json.timestamp }}" },
        { name: "x-lp-signature", value: "={{ $json.signature }}" },
        { name: "x-lp-idempotency-key", value: "={{ $json.idempotencyKey }}" },
      ],
    },
    sendBody: true,
    contentType: "raw",
    rawContentType: "application/json",
    body: "={{ $json.body }}",
    options: {
      timeout: 300000,
      ...(passThrough ? { response: { response: { fullResponse: true, neverError: true } } } : {}),
    },
  },
  notes: note,
  notesInFlow: true,
  // Safe to retry: the same idempotency key returns the first answer.
  retryOnFail: true,
  maxTries: 3,
  waitBetweenTries: 5000,
});

type Edge = [from: string, to: string, output?: number];

function workflow(file: string, name: string, description: string, nodes: Node[], edges: Edge[]) {
  // Left-to-right layout; the second output of an IF goes below.
  const column = new Map<string, number>([[nodes[0]!.name, 0]]);
  const row = new Map<string, number>([[nodes[0]!.name, 0]]);
  for (const [from, to, output = 0] of edges) {
    column.set(to, (column.get(from) ?? 0) + 1);
    row.set(to, (row.get(from) ?? 0) + output);
  }
  for (const node of nodes) {
    node.position = [(column.get(node.name) ?? 0) * 240, (row.get(node.name) ?? 0) * 200];
  }
  const connections: Record<string, { main: { node: string; type: "main"; index: 0 }[][] }> = {};
  for (const [from, to, output = 0] of edges) {
    const main = (connections[from] ??= { main: [] }).main;
    while (main.length <= output) main.push([]);
    main[output]!.push({ node: to, type: "main", index: 0 });
  }
  const json = {
    name,
    nodes,
    connections,
    active: false,
    settings: {
      executionOrder: "v1",
      saveManualExecutions: true,
      callerPolicy: "workflowsFromSameOwner",
    },
    pinData: {},
    meta: { leadpilot: { description, generatedBy: "scripts/generate-n8n-workflows.mts" } },
    tags: [],
  };
  writeFileSync(join("n8n/workflows", file), `${JSON.stringify(json, null, 2)}\n`);
}

const APP = "={{ $env.LEADPILOT_APP_URL }}";
const RUN_JOB = `${APP}/api/internal/n8n/jobs/run`;

/** B, D and D2 share a shape: signed job webhook → check → accept → run in the app. */
function jobWorkflow(opts: {
  file: string;
  wf: string;
  name: string;
  description: string;
  path: string;
  trigger: { name: string; note: string; step: string | string[] };
  run: { note: string; steps: string[] };
  after?: Node;
}) {
  const { wf } = opts;
  const nodes = [
    webhook(wf, opts.trigger.name, opts.path, notes(opts.trigger.note, [opts.trigger.step].flat())),
    code(
      wf,
      "Verify signature",
      VERIFY_APP_SIGNATURE,
      notes("HMAC-SHA256 with APP_TO_N8N_SECRET, ±5 minutes."),
    ),
    ifValid(wf),
    respond(
      wf,
      "Accept",
      202,
      '={{ { "accepted": true, "job_id": $json.job_id } }}',
      notes("Tells the app n8n took the job."),
    ),
    respond(
      wf,
      "Reject",
      401,
      '={{ { "error": "unauthorized" } }}',
      notes("Bad or missing signature."),
    ),
    code(
      wf,
      "Sign callback",
      SIGN_CALLBACK,
      notes("Signs the run request with N8N_TO_APP_SECRET."),
    ),
    signedPost(wf, "Run in LeadPilot", RUN_JOB, notes(opts.run.note, opts.run.steps)),
    ...(opts.after ? [opts.after] : []),
  ];
  const edges: Edge[] = [
    [opts.trigger.name, "Verify signature"],
    ["Verify signature", "Signature valid?"],
    ["Signature valid?", "Accept", 0],
    ["Signature valid?", "Reject", 1],
    ["Accept", "Sign callback"],
    ["Sign callback", "Run in LeadPilot"],
    ...(opts.after ? [["Run in LeadPilot", opts.after.name] as Edge] : []),
  ];
  workflow(opts.file, opts.name, opts.description, nodes, edges);
}

// ── A. Lead ingestion ────────────────────────────────────────────────────────
{
  const wf = "a";
  workflow(
    "a-lead-ingestion.json",
    "LeadPilot · A · Lead ingestion",
    "Receives a lead from a form or tool (Header Auth) and forwards it to LeadPilot's signed lead webhook.",
    [
      webhook(
        wf,
        "Receive lead",
        "leadpilot-a-lead",
        notes("A form or tool posts a lead here. Protected with a Header Auth credential."),
        { authentication: "headerAuth" },
      ),
      code(
        wf,
        "Sign for LeadPilot",
        SIGN_LEAD,
        notes("Maps the fields and signs with the workspace's webhook key."),
      ),
      signedPost(
        wf,
        "Send to LeadPilot",
        `${APP}/api/webhooks/leads/{{ $env.LEADPILOT_WORKSPACE_ID }}`,
        notes(
          "LeadPilot checks the signature, validates, deduplicates, creates the lead and queues qualification.",
          ["receive", "validate_payload", "deduplicate", "create_lead", "handoff_qualification"],
        ),
        true,
      ),
      respond(
        wf,
        "Reply",
        "={{ $json.statusCode }}",
        "={{ $json.body }}",
        notes("Passes LeadPilot's answer back (201 created, 200 duplicate, 422 invalid)."),
      ),
    ],
    [
      ["Receive lead", "Sign for LeadPilot"],
      ["Sign for LeadPilot", "Send to LeadPilot"],
      ["Send to LeadPilot", "Reply"],
    ],
  );
}

// ── B. Research & qualification ──────────────────────────────────────────────
jobWorkflow({
  file: "b-research-qualification.json",
  wf: "b",
  name: "LeadPilot · B · Research & qualification",
  description:
    "Runs a queued qualification job: LeadPilot researches the company, scores the lead and saves it.",
  path: "leadpilot-b-qualify",
  trigger: {
    name: "Qualification job",
    note: "LeadPilot hands over a queued lead.qualify job.",
    step: "qualification_job",
  },
  run: {
    note: "LeadPilot loads the lead, researches the company, scores it with AI, computes the total and saves the assessment.",
    steps: [
      "load_lead",
      "company_research",
      "ai_qualification",
      "compute_score",
      "save_assessment",
    ],
  },
});

// ── C. HubSpot sync ──────────────────────────────────────────────────────────
jobWorkflow({
  file: "c-crm-sync.json",
  wf: "c",
  name: "LeadPilot · C · HubSpot sync",
  description:
    "Runs a queued CRM sync job: LeadPilot upserts the lead's HubSpot contact with mapped fields only.",
  path: "leadpilot-c-crm",
  trigger: {
    name: "Qualified lead",
    note: "LeadPilot hands over a crm.sync job (queued after a Hot or Warm qualification, or by a person).",
    step: "qualified_lead",
  },
  run: {
    note: "LeadPilot maps the approved lead fields and upserts the HubSpot contact by email (simulated unless HUBSPOT_ACCESS_TOKEN is set). The HubSpot token never leaves the app.",
    steps: ["map_fields", "upsert_contact"],
  },
});

// ── E. Appointment scheduling ────────────────────────────────────────────────
jobWorkflow({
  file: "e-appointment-scheduling.json",
  wf: "e",
  name: "LeadPilot · E · Appointment scheduling",
  description:
    "Runs a booking job after a person confirmed a free slot in LeadPilot. The event is created once; an unclear result waits for a person.",
  path: "leadpilot-e-schedule",
  trigger: {
    name: "Meeting request",
    note: "LeadPilot hands over a calendar.create job. A person already picked a free slot and confirmed it; the database holds the slot.",
    step: ["meeting_request", "confirm_time"],
  },
  run: {
    note: "LeadPilot re-checks the slot on the calendar, creates the event (simulated unless Google Calendar is enabled; never retried) and moves the lead to Meeting scheduled.",
    steps: ["check_availability", "create_event", "update_pipeline"],
  },
});

// ── F. Gmail ingestion ───────────────────────────────────────────────────────
jobWorkflow({
  file: "f-gmail-ingestion.json",
  wf: "f",
  name: "LeadPilot · F · Gmail ingestion",
  description:
    "Runs an inbox check (scheduled or “Check inbox”). Reads only the configured label; each message becomes a lead at most once.",
  path: "leadpilot-f-gmail",
  trigger: {
    name: "Inbox check",
    note: "LeadPilot hands over a gmail.ingest job, queued by its cron or by a person. n8n needs no Gmail credential: the app reads the label.",
    step: [],
  },
  run: {
    note: "LeadPilot reads new messages in the label (read-only), extracts each sender with AI, skips messages it already read and existing leads, creates the rest and queues qualification (workflow B).",
    steps: ["receive", "validate_payload", "deduplicate", "create_lead", "handoff_qualification"],
  },
});

// ── G. Error handling & recovery ─────────────────────────────────────────────
jobWorkflow({
  file: "g-error-recovery.json",
  wf: "g",
  name: "LeadPilot · G · Error handling & recovery",
  description:
    "Runs a recovery pass for one workspace: failed jobs are looked at once; idempotent ones are queued again, sends and bookings always go to a person.",
  path: "leadpilot-g-recovery",
  trigger: {
    name: "Recovery pass",
    note: "LeadPilot's job sweeper hands over a recovery.sweep job when a workspace has failures nobody has looked at (at most every 10 minutes).",
    step: "schedule",
  },
  run: {
    note: "LeadPilot finds the new failures, queues the safe ones once more (15 minutes later), leaves the rest in the recovery queue and notifies the workspace's admins. It never repeats an email send or a calendar booking.",
    steps: ["detect_failed_jobs", "retry_safe_jobs", "mark_needs_review", "notify_admin"],
  },
});

// ── D. Email draft generation ────────────────────────────────────────────────
jobWorkflow({
  file: "d-email-draft.json",
  wf: "d",
  name: "LeadPilot · D · Email draft generation",
  description:
    "Runs a queued draft job. The draft waits for a person to approve it; nothing is sent here.",
  path: "leadpilot-d-draft",
  trigger: {
    name: "Draft request",
    note: "LeadPilot hands over a queued ai.email_draft job.",
    step: "draft_request",
  },
  run: {
    note: "LeadPilot loads the context, drafts with AI, validates and saves the draft (never sends).",
    steps: ["load_context", "generate_draft", "validate_draft", "save_draft"],
  },
  after: {
    id: stableId("d", "Waits for approval"),
    name: "Waits for approval",
    type: "n8n-nodes-base.noOp",
    typeVersion: 1,
    position: [0, 0],
    parameters: {},
    notes: notes("A person approves the draft in LeadPilot's Email Center; that starts D2.", [
      "human_approval",
    ]),
    notesInFlow: true,
  },
});

// ── D2. Email delivery ───────────────────────────────────────────────────────
jobWorkflow({
  file: "d2-email-delivery.json",
  wf: "d2",
  name: "LeadPilot · D2 · Email delivery",
  description:
    "Runs a send job created by an approval. Sending happens in LeadPilot, at most once.",
  path: "leadpilot-d2-send",
  trigger: {
    name: "Send request",
    note: "LeadPilot hands over an email.send job (created only by an approval).",
    step: "send_request",
  },
  run: {
    note: "LeadPilot re-checks the approval, sends (simulated unless Gmail is enabled) and records delivery. Never retried on an unknown outcome.",
    steps: ["verify_approval", "send_email", "record_delivery"],
  },
});

console.log("Wrote n8n/workflows/*.json");
