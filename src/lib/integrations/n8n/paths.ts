/**
 * n8n webhook path per job type. Each importable workflow in `n8n/workflows/`
 * listens on one of these (a unit test checks they match).
 */
export const N8N_JOB_WEBHOOKS = {
  "lead.qualify": "leadpilot-b-qualify",
  "ai.email_draft": "leadpilot-d-draft",
  "email.send": "leadpilot-d2-send",
  "crm.sync": "leadpilot-c-crm",
  "calendar.create": "leadpilot-e-schedule",
  "gmail.ingest": "leadpilot-f-gmail",
  "recovery.sweep": "leadpilot-g-recovery",
} as const satisfies Record<string, string>;

export type N8nJobType = keyof typeof N8N_JOB_WEBHOOKS;

export const isN8nJobType = (type: string): type is N8nJobType =>
  Object.hasOwn(N8N_JOB_WEBHOOKS, type);

/** Where lead sources post to n8n workflow A (which forwards to the app). */
export const N8N_LEAD_WEBHOOK = "leadpilot-a-lead";
