/**
 * The automation workflows as typed graph metadata, for the Workflows page.
 *
 * Nodes with `recorded: true` are steps the workflow writes to
 * `execution_events` under that exact `step_key` and `step_type`, so the page
 * can show each node's real status. Unit tests compare these lists with the
 * `exec.step(...)` calls in the code and with the demo seed. The other nodes
 * (triggers, human approval, hand-offs) frame the flow but are not timed.
 */

export type WorkflowKey =
  | "lead_ingestion"
  | "research_qualification"
  | "crm_sync"
  | "email_generation"
  | "email_delivery"
  | "appointment_scheduling"
  | "gmail_ingestion"
  | "error_recovery";

/** Same values as `execution_events.step_type`. */
export type StepType =
  | "trigger"
  | "validation"
  | "ai"
  | "integration"
  | "database"
  | "decision"
  | "notification"
  | "wait";

/** What a node does, shown as its color, icon and type label. */
export type NodeCategory =
  | "trigger"
  | "ai"
  | "validation"
  | "database"
  | "decision"
  | "integration"
  | "approval"
  | "notification";

export type WorkflowNode = {
  /** The recorded `step_key` when `recorded`, otherwise a local id. */
  id: string;
  label: string;
  category: NodeCategory;
  description: string;
  recorded: boolean;
  /** Recorded step type (defaults from the category). */
  stepType?: StepType;
  /** Hand-off to another workflow. */
  next?: WorkflowKey;
};

export type Implementation =
  { kind: "app"; note: string } | { kind: "planned"; milestone: string; note: string };

export type WorkflowDefinition = {
  key: WorkflowKey;
  /** Letter used in the architecture docs (A–G, D2). */
  code: string;
  name: string;
  summary: string;
  trigger: string;
  sideEffects: string;
  implementation: Implementation;
  /**
   * Importable n8n definition (in `n8n/workflows/`). With ORCHESTRATOR_DRIVER=n8n,
   * n8n sequences the run and calls the app for the steps.
   */
  n8nFile?: string;
  /** In order. Edges connect each node to the next. */
  nodes: WorkflowNode[];
};

/**
 * Whether n8n runs this workflow under the given ORCHESTRATOR_DRIVER. Lead
 * ingestion (A) always runs in the app: its n8n workflow is only an optional
 * front door for senders that post to n8n first.
 */
export function orchestratedByN8n(
  workflow: Pick<WorkflowDefinition, "key" | "implementation" | "n8nFile">,
  driver: "inline" | "n8n",
): boolean {
  return (
    driver === "n8n" &&
    workflow.implementation.kind === "app" &&
    workflow.n8nFile !== undefined &&
    workflow.key !== "lead_ingestion"
  );
}

export const CATEGORY_STEP_TYPE: Record<NodeCategory, StepType> = {
  trigger: "trigger",
  ai: "ai",
  validation: "validation",
  database: "database",
  decision: "decision",
  integration: "integration",
  approval: "wait",
  notification: "notification",
};

export const stepTypeOf = (node: WorkflowNode): StepType =>
  node.stepType ?? CATEGORY_STEP_TYPE[node.category];

export const WORKFLOWS: readonly WorkflowDefinition[] = [
  {
    key: "lead_ingestion",
    code: "A",
    name: "Lead ingestion",
    summary: "Receives a lead from a form or signed webhook, checks it and creates the record.",
    trigger: "Signed webhook or web form",
    sideEffects: "None outside the app",
    implementation: {
      kind: "app",
      note: "Signed webhook per workspace (Settings → Lead webhook), or through n8n.",
    },
    n8nFile: "a-lead-ingestion.json",
    nodes: [
      {
        id: "receive",
        label: "Receive lead",
        category: "trigger",
        description: "Webhook or form submission, signature checked.",
        recorded: true,
      },
      {
        id: "validate_payload",
        label: "Validate payload",
        category: "validation",
        description: "Required fields, email format, normalized names.",
        recorded: true,
      },
      {
        id: "deduplicate",
        label: "Check duplicates",
        category: "database",
        description: "Matches by external id, then by email.",
        recorded: true,
      },
      {
        id: "create_lead",
        label: "Create lead",
        category: "database",
        description: "Saves the lead and queues qualification.",
        recorded: true,
      },
      {
        id: "handoff_qualification",
        label: "Research & qualification",
        category: "trigger",
        description: "Continues in workflow B.",
        recorded: false,
        next: "research_qualification",
      },
    ],
  },
  {
    key: "research_qualification",
    code: "B",
    name: "Research & qualification",
    summary: "Scores a lead in five categories with cited evidence; the app computes the total.",
    trigger: "New lead, the Qualify button, or a retry",
    sideEffects: "AI provider and company research",
    implementation: {
      kind: "app",
      note: "Runs in the app worker, or one step per n8n node.",
    },
    n8nFile: "b-research-qualification.json",
    nodes: [
      {
        id: "qualification_job",
        label: "Qualification job",
        category: "trigger",
        description: "Queued when a lead arrives or someone asks to qualify it.",
        recorded: false,
      },
      {
        id: "load_lead",
        label: "Load lead",
        category: "database",
        description: "Lead, company record and your ideal customer profile.",
        recorded: true,
      },
      {
        id: "company_research",
        label: "Company research",
        category: "integration",
        description: "Public pages about the company, treated as untrusted data.",
        recorded: true,
      },
      {
        id: "ai_qualification",
        label: "AI qualification",
        category: "ai",
        description: "Structured scores per category, each with evidence.",
        recorded: true,
      },
      {
        id: "compute_score",
        label: "Compute score",
        category: "decision",
        description: "The app adds the total; low confidence goes to review.",
        recorded: true,
      },
      {
        id: "save_assessment",
        label: "Save assessment",
        category: "database",
        description: "Stores the assessment and updates the lead's label.",
        recorded: true,
      },
    ],
  },
  {
    key: "crm_sync",
    code: "C",
    name: "HubSpot sync",
    summary: "Creates or updates the HubSpot contact for a qualified lead, without duplicates.",
    trigger: "A Hot or Warm qualification, or the Sync button",
    sideEffects: "HubSpot contact upsert (mapped properties only)",
    implementation: {
      kind: "app",
      note: "Runs in the app worker, or sequenced by n8n. Simulated unless a HubSpot token is configured.",
    },
    n8nFile: "c-crm-sync.json",
    nodes: [
      {
        id: "qualified_lead",
        label: "Qualified lead",
        category: "trigger",
        description: "A lead reaches Hot or Warm.",
        recorded: false,
      },
      {
        id: "map_fields",
        label: "Map fields",
        category: "validation",
        description: "Only approved lead attributes are mapped.",
        recorded: true,
      },
      {
        id: "upsert_contact",
        label: "Upsert contact",
        category: "integration",
        description: "Find by email, then create or update mapped fields.",
        recorded: true,
      },
    ],
  },
  {
    key: "email_generation",
    code: "D",
    name: "Email draft generation",
    summary: "Writes a personalized first reply and checks it for unsupported claims. Never sends.",
    trigger: "Someone clicks Draft email or Regenerate",
    sideEffects: "AI provider",
    implementation: { kind: "app", note: "Runs in the app worker, or sequenced by n8n." },
    n8nFile: "d-email-draft.json",
    nodes: [
      {
        id: "draft_request",
        label: "Draft request",
        category: "trigger",
        description: "A person picks a tone and asks for a draft.",
        recorded: false,
      },
      {
        id: "load_context",
        label: "Load context",
        category: "database",
        description: "Lead form, company, research, assessment and your offering.",
        recorded: true,
      },
      {
        id: "generate_draft",
        label: "Generate draft",
        category: "ai",
        description: "Subject and body; names stay placeholders.",
        recorded: true,
      },
      {
        id: "validate_draft",
        label: "Check the draft",
        category: "validation",
        description: "Flags numbers, claims and links the inputs don't support.",
        recorded: true,
      },
      {
        id: "save_draft",
        label: "Save draft",
        category: "database",
        description: "New version, pending approval; old approval revoked.",
        recorded: true,
      },
      {
        id: "human_approval",
        label: "Human approval",
        category: "approval",
        description: "A person approves this version and recipient.",
        recorded: false,
        next: "email_delivery",
      },
    ],
  },
  {
    key: "email_delivery",
    code: "D2",
    name: "Email delivery",
    summary:
      "Sends one approved email. Simulated in demo; never retried when the outcome is unclear.",
    trigger: "Send, after approval of the exact version and recipient",
    sideEffects: "Gmail send (simulated in demo)",
    implementation: { kind: "app", note: "Runs in the app worker, or sequenced by n8n." },
    n8nFile: "d2-email-delivery.json",
    nodes: [
      {
        id: "send_request",
        label: "Send request",
        category: "approval",
        description: "Only an approved version can be queued, at most 20 per hour.",
        recorded: false,
      },
      {
        id: "verify_approval",
        label: "Verify approval",
        category: "validation",
        description: "Version, content hash and recipient must match the approval.",
        recorded: true,
      },
      {
        id: "send_email",
        label: "Send email",
        category: "integration",
        description: "Gmail or simulated. An unclear outcome goes to human review.",
        recorded: true,
      },
      {
        id: "record_delivery",
        label: "Record delivery",
        category: "database",
        description: "Marks the draft sent and moves the lead to Contacted.",
        recorded: true,
      },
    ],
  },
  {
    key: "appointment_scheduling",
    code: "E",
    name: "Appointment scheduling",
    summary: "Books a meeting after a person confirms a time, re-checking availability first.",
    trigger: "Someone confirms a meeting time with a lead",
    sideEffects:
      "Calendar free/busy and event creation (simulated unless Google Calendar is enabled)",
    implementation: {
      kind: "app",
      note: "Runs in the app worker, or sequenced by n8n. An unclear create result waits for a person; it is never retried on its own.",
    },
    n8nFile: "e-appointment-scheduling.json",
    nodes: [
      {
        id: "meeting_request",
        label: "Meeting request",
        category: "trigger",
        description: "A person asks to book time with the lead.",
        recorded: false,
      },
      {
        id: "confirm_time",
        label: "Confirm time",
        category: "approval",
        description: "A person picks a free slot (workspace time zone) and confirms.",
        recorded: false,
      },
      {
        id: "check_availability",
        label: "Check availability",
        category: "integration",
        description: "Re-checks the calendar for the slot right before booking.",
        recorded: true,
      },
      {
        id: "create_event",
        label: "Create event",
        category: "integration",
        description: "Creates the event once; an unclear result goes to a person.",
        recorded: true,
      },
      {
        id: "update_pipeline",
        label: "Update pipeline",
        category: "database",
        description: "Saves the event id; the lead moves to Meeting scheduled.",
        recorded: true,
      },
    ],
  },
  {
    key: "gmail_ingestion",
    code: "F",
    name: "Gmail ingestion",
    summary: "Turns messages in a dedicated Gmail label into leads, once each.",
    trigger: "Schedule or “Check inbox”: new messages in the configured label",
    sideEffects: "Gmail read-only (a fictional sample inbox in demo workspaces)",
    implementation: {
      kind: "app",
      note: "Runs in the app worker, or sequenced by n8n. Messages are recorded by id, so reading one again changes nothing.",
    },
    n8nFile: "f-gmail-ingestion.json",
    nodes: [
      {
        id: "receive",
        label: "Read message",
        category: "trigger",
        description: "Reads the dedicated label only, never the whole inbox.",
        recorded: true,
      },
      {
        id: "validate_payload",
        label: "Extract lead",
        category: "ai",
        description: "AI extracts the sender's details; unknowns stay empty.",
        recorded: true,
      },
      {
        id: "deduplicate",
        label: "Check duplicates",
        category: "database",
        description: "Skips messages already read, then matches leads by email.",
        recorded: true,
      },
      {
        id: "create_lead",
        label: "Create lead",
        category: "database",
        description: "Records the message once and creates the lead.",
        recorded: true,
      },
      {
        id: "handoff_qualification",
        label: "Research & qualification",
        category: "trigger",
        description: "Continues in workflow B.",
        recorded: false,
        next: "research_qualification",
      },
    ],
  },
  {
    key: "error_recovery",
    code: "G",
    name: "Error handling & recovery",
    summary: "Finds failed jobs, retries the safe ones once more and sends the rest to a person.",
    trigger: "Schedule: every 10 minutes when a workspace has new failures",
    sideEffects: "Requeues idempotent jobs only; never repeats a send or a booking",
    implementation: {
      kind: "app",
      note: "Runs in the app worker, or sequenced by n8n. Each failure is looked at once; sends and bookings always go to a person.",
    },
    n8nFile: "g-error-recovery.json",
    nodes: [
      {
        id: "schedule",
        label: "Schedule",
        category: "trigger",
        description: "Every 10 minutes, if there are new failures.",
        recorded: false,
      },
      {
        id: "detect_failed_jobs",
        label: "Find failed jobs",
        category: "database",
        description: "Failed or held jobs nobody has looked at yet.",
        recorded: true,
      },
      {
        id: "retry_safe_jobs",
        label: "Retry safe jobs",
        category: "database",
        description: "Idempotent jobs out of retries are queued once more.",
        recorded: true,
      },
      {
        id: "mark_needs_review",
        label: "Leave for a person",
        category: "decision",
        description: "Permanent failures, sends and bookings wait for a person.",
        recorded: true,
      },
      {
        id: "notify_admin",
        label: "Notify admins",
        category: "notification",
        description: "Tells the workspace's admins what needs a person.",
        recorded: true,
      },
    ],
  },
];

export const WORKFLOW_KEYS = WORKFLOWS.map((w) => w.key);

export function workflowOf(key: string): WorkflowDefinition | undefined {
  return WORKFLOWS.find((w) => w.key === key);
}

export const isWorkflowKey = (value: unknown): value is WorkflowKey =>
  typeof value === "string" && WORKFLOWS.some((w) => w.key === value);

export const workflowName = (key: string) => workflowOf(key)?.name ?? key.replace(/_/g, " ");

/** Label of a recorded step, falling back to a readable version of its key. */
export function stepLabel(workflowKey: string, stepKey: string): string {
  const node = workflowOf(workflowKey)?.nodes.find((n) => n.recorded && n.id === stepKey);
  return (
    node?.label ??
    stepKey
      .replace(/_/g, " ")
      .replace(/^\w/, (c) => c.toUpperCase())
      .replace(/\b(ai|crm)\b/gi, (w) => w.toUpperCase())
  );
}
