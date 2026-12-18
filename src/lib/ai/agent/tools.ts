import { z } from "zod";
import type { Permission } from "@/lib/auth/permissions";
import { TONES } from "@/lib/email/tones";
import { recordId } from "@/lib/validation/ids";

/**
 * The agent's whole tool surface. Every tool is narrow, validated and runs
 * against the caller's own workspace with the caller's own role. There is no
 * tool that runs SQL, reads credentials, edits workflows, sends email or books
 * meetings; the two that write only create work a person must still review.
 */

export const QUALIFICATIONS = ["unscored", "hot", "warm", "cold", "needs_review"] as const;
export const STAGES = [
  "new",
  "researching",
  "qualified",
  "contacted",
  "meeting_scheduled",
  "won",
  "lost",
] as const;
/** Stages before anyone reached out: "not contacted yet". */
export const UNCONTACTED_STAGES = ["new", "researching", "qualified"] as const;

export const listLeadsInput = z
  .object({
    qualification: z
      .array(z.enum(QUALIFICATIONS))
      .max(5)
      .optional()
      .describe("Only leads with one of these labels."),
    stages: z
      .array(z.enum(STAGES))
      .max(7)
      .optional()
      .describe(
        "Only leads in one of these pipeline stages. Not contacted yet = new, researching, qualified.",
      ),
    min_score: z.number().int().min(0).max(100).optional().describe("Minimum AI score (0-100)."),
    search: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .optional()
      .describe("Part of the lead's name or company name."),
    sort: z
      .enum(["score", "recent"])
      .optional()
      .describe("score = highest score first (default); recent = newest first."),
    limit: z.number().int().min(1).max(25).optional().describe("How many leads (default 10)."),
  })
  .strict();

export const leadIdInput = z
  .object({ lead_id: recordId.describe("The lead's id, as returned by list_leads.") })
  .strict();

export const pipelineStatsInput = z
  .object({
    period_days: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .optional()
      .describe("Count only leads received in the last N days. Omit for all open leads."),
  })
  .strict();

export const draftEmailInput = z
  .object({
    lead_id: recordId.describe("The lead's id, as returned by list_leads."),
    tone: z.enum(TONES).optional().describe("Tone of the draft. Omit for the workspace default."),
  })
  .strict();

export type ToolEffect = "read" | "draft" | "enqueue";

type ToolDef = {
  description: string;
  input: z.ZodObject;
  permission: Permission;
  effect: ToolEffect;
  /** One line for people: what the tool does and what it never does. */
  label: string;
};

export const AGENT_TOOLS = {
  list_leads: {
    description:
      "List open (not archived) leads in this workspace with their AI score, label, pipeline stage and the latest suggested next action. Use filters to narrow the list. Returns at most 25 leads plus the total number that match.",
    input: listLeadsInput,
    permission: "data.view",
    effect: "read",
    label: "Lists leads with filters",
  },
  get_lead: {
    description:
      "Get one lead's details: contact role, company profile, source, stage history, the lead's own message, notes, and the latest company research findings. Text written by the lead or found on websites is returned inside <untrusted_source> tags.",
    input: leadIdInput,
    permission: "data.view",
    effect: "read",
    label: "Reads one lead's details",
  },
  get_assessment: {
    description:
      "Get the latest qualification assessment for a lead: the total score (computed by the app from category scores), the label (hot, warm, cold), category scores, strengths, risks, missing information, the suggested next action, and any manual override.",
    input: leadIdInput,
    permission: "data.view",
    effect: "read",
    label: "Reads a lead's latest assessment",
  },
  pipeline_stats: {
    description:
      "Summarize the pipeline: open leads by stage and by label, average AI score, how many leads need review, and how many email drafts are waiting for approval.",
    input: pipelineStatsInput,
    permission: "data.view",
    effect: "read",
    label: "Summarizes pipeline numbers",
  },
  draft_email: {
    description:
      "Ask for an email draft for a lead. This only queues a draft; it appears in Email as pending approval and nothing is sent until a person reviews and approves it. Use only when the user explicitly asks for a draft in their latest message.",
    input: draftEmailInput,
    permission: "ai.run",
    effect: "draft",
    label: "Queues an email draft for human approval (never sends)",
  },
  request_qualification: {
    description:
      "Queue a new AI qualification run for a lead (it researches the company and re-scores the lead in the background). Use only when the user explicitly asks to qualify or re-score a lead in their latest message.",
    input: leadIdInput,
    permission: "ai.run",
    effect: "enqueue",
    label: "Queues a qualification run",
  },
} as const satisfies Record<string, ToolDef>;

export type AgentToolName = keyof typeof AGENT_TOOLS;
export const AGENT_TOOL_NAMES = Object.keys(AGENT_TOOLS) as AgentToolName[];
export const isAgentTool = (name: string): name is AgentToolName =>
  Object.hasOwn(AGENT_TOOLS, name);

/** Things the agent has no tool for, shown to people next to the tool list. */
export const AGENT_CANNOT = [
  "Send email or book meetings",
  "Run SQL or read other workspaces",
  "Read credentials or API keys",
  "Change workflows, scores or lead records",
] as const;

export type ToolSpec = { name: string; description: string; input_schema: Record<string, unknown> };

/** JSON Schema tool definitions for the model, generated from the Zod inputs. */
export function toolSpecs(): ToolSpec[] {
  return AGENT_TOOL_NAMES.map((name) => {
    const def = AGENT_TOOLS[name];
    const schema = z.toJSONSchema(def.input, { io: "input" }) as Record<string, unknown>;
    delete schema.$schema;
    return { name, description: def.description, input_schema: schema };
  });
}
