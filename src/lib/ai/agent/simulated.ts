import { toolResultData } from "./history";
import { UNCONTACTED_STAGES, type AgentToolName } from "./tools";
import type {
  AssessmentData,
  LeadData,
  LeadSummary,
  ListLeadsData,
  PipelineStatsData,
  QueuedData,
} from "./data";
import {
  isText,
  isToolResult,
  isToolUse,
  type AgentMessage,
  type AgentModel,
  type AgentTurnRequest,
  type AgentTurnResult,
  type ContentBlock,
} from "./types";

/**
 * Simulated agent for demo workspaces and installs without an AI key. It is a
 * small keyword planner, not a language model: it recognizes a fixed set of
 * question types, calls the same tools through the same loop as the live
 * agent, and writes its answer only from what those tools returned.
 */

export type Intent =
  "draft" | "explain" | "qualify" | "uncontacted" | "prioritize" | "summarize" | "details" | "help";

const STOPWORDS = new Set(
  (
    "why was is were did does do the a an this that lead leads lead's classified classify as scored score scores " +
    "marked labeled labelled rated considered cold warm hot so low high get got draft write compose prepare " +
    "email e-mail message follow-up followup follow up outreach to for please can could would you re-score rescore " +
    "requalify re-qualify qualify qualification run again new tell me about who what show details detail of on " +
    "with from at and i my our it be will need needs review ask request start create make explain reason reasons " +
    "professional friendly concise consultative tone in know we us give"
  ).split(" "),
);

/** What the question asks for, and the lead name or company it mentions (if any). */
export function classifyQuestion(text: string): { intent: Intent; subject: string } {
  const q = text.toLowerCase();
  const subject = text
    .replace(/[?!.,:;"“”()]/g, " ")
    .replace(/'s\b/g, "")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w.toLowerCase()))
    .join(" ")
    .trim();

  let intent: Intent = "help";
  if (
    /\b(draft|write|compose|prepare)\b/.test(q) &&
    /\b(e-?mail|message|follow[- ]?up|outreach)\b/.test(q)
  )
    intent = "draft";
  else if (/\bwhy\b|\bexplain\b|\breasons?\b/.test(q)) intent = "explain";
  else if (/\b(re-?qualify|re-?score|qualify|qualification|score again)\b/.test(q))
    intent = "qualify";
  else if (
    /not (yet )?(been )?contacted|uncontacted|haven'?t (yet )?(been )?(contacted|reached)|without contact/.test(
      q,
    )
  )
    intent = "uncontacted";
  else if (
    /\bprioriti[sz]e|\bpriorit(y|ies)\b|\bfocus\b|\btoday\b|\btop\b|\bbest\b|\bhottest\b/.test(q)
  )
    intent = "prioritize";
  else if (
    /\bsummar|\bopportunit|\bpipeline\b|\bstat(s|istics)?\b|\bhow many\b|\boverview\b|\bpromising\b/.test(
      q,
    )
  )
    intent = "summarize";
  else if (/\btell me about\b|\bwho is\b|\bdetails?\b|\bwhat do (we|you) know\b|\babout\b/.test(q))
    intent = "details";
  return { intent, subject };
}

type Step = { name: string; input: Record<string, unknown>; data: unknown; error: string | null };
type Call = { name: AgentToolName; input: Record<string, unknown> };
type Plan = { calls: Call[] } | { text: string };

const STAGE_NAMES: Record<string, string> = {
  new: "New",
  researching: "Researching",
  qualified: "Qualified",
  contacted: "Contacted",
  meeting_scheduled: "Meeting scheduled",
  won: "Won",
  lost: "Lost",
};
const stageName = (s: string) => STAGE_NAMES[s] ?? s;
const OPEN_STAGES = ["new", "researching", "qualified", "contacted", "meeting_scheduled"];

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function leadLine(l: LeadSummary): string {
  const who = l.company ? `**${l.name}** (${l.company})` : `**${l.name}**`;
  const score =
    l.score === null
      ? "not scored yet"
      : `score ${l.score}${l.score_simulated ? " (simulated)" : ""}${l.score_overridden ? " (manual override)" : ""}, ${l.label}`;
  const next = l.next_action ? ` Next: ${l.next_action}` : "";
  return `- ${who}: ${score}, stage ${stageName(l.stage)}.${next}`;
}

const HELP = `I'm the simulated agent, so I answer a fixed set of questions using this workspace's data:
- "Which leads should I prioritize today?"
- "Show me leads with high scores that have not been contacted."
- "Why was <lead name> classified as cold?"
- "Summarize the most promising opportunities."
- "Tell me about <lead name>."
- "Draft an email to <lead name>." (queues a draft for approval; nothing is sent)
- "Re-qualify <lead name>." (queues a new qualification run)`;

/** The lead this conversation last talked about (for "this lead"). */
function lastLeadInHistory(messages: AgentMessage[]): string | null {
  const calls = new Map<string, { name: string; input: Record<string, unknown> }>();
  let found: string | null = null;
  for (const m of messages) {
    for (const b of m.content) {
      if (isToolUse(b))
        calls.set(b.id, { name: b.name, input: (b.input ?? {}) as Record<string, unknown> });
      if (isToolResult(b) && !b.is_error) {
        const call = calls.get(b.tool_use_id);
        const id = call?.input.lead_id;
        if (typeof id === "string") found = id;
        const data = toolResultData(b.content) as ListLeadsData | null;
        if (call?.name === "list_leads" && data?.leads?.length === 1) found = data.leads[0]!.id;
      }
    }
  }
  return found;
}

/** Picks the lead a search was looking for: an exact name match, or the only result. */
function resolveLead(subject: string, data: ListLeadsData): LeadSummary | LeadSummary[] {
  const exact = data.leads.filter(
    (l) => norm(l.name) === norm(subject) || (l.company && norm(l.company) === norm(subject)),
  );
  if (exact.length === 1) return exact[0]!;
  if (data.leads.length === 1) return data.leads[0]!;
  return exact.length > 1 ? exact : data.leads;
}

const ACTION_TOOL: Partial<Record<Intent, AgentToolName>> = {
  explain: "get_assessment",
  draft: "draft_email",
  qualify: "request_qualification",
  details: "get_lead",
};

function planLeadAction(
  intent: Intent,
  subject: string,
  steps: Step[],
  history: AgentMessage[],
): Plan {
  const tool = ACTION_TOOL[intent]!;
  const action = steps.find((s) => s.name === tool);
  if (action)
    return { text: action.error ? couldNot(action.error) : answerFor(intent, action.data) };

  const search = steps.find((s) => s.name === "list_leads");
  if (!search) {
    if (subject.length >= 2)
      return { calls: [{ name: "list_leads", input: { search: subject, limit: 5 } }] };
    const recent = lastLeadInHistory(history);
    if (recent) return { calls: [{ name: tool, input: { lead_id: recent } }] };
    return { text: "Which lead do you mean? Give me the lead's name or company." };
  }
  if (search.error) return { text: couldNot(search.error) };
  const data = search.data as ListLeadsData;
  if (!data.leads.length)
    return { text: `I couldn't find an open lead matching "${subject}" in this workspace.` };
  const match = resolveLead(subject, data);
  if (Array.isArray(match)) {
    return {
      text: `More than one lead matches "${subject}". Which one do you mean?\n${match.map((l) => `- **${l.name}**${l.company ? ` (${l.company})` : ""}`).join("\n")}`,
    };
  }
  return { calls: [{ name: tool, input: { lead_id: match.id } }] };
}

const couldNot = (error: string) => `I couldn't complete that: ${error}`;

function answerFor(intent: Intent, data: unknown): string {
  if (intent === "explain") return explainAnswer(data as AssessmentData);
  if (intent === "details") return detailsAnswer(data as LeadData);
  const q = data as QueuedData;
  if (intent === "draft") {
    return q.status === "already_queued"
      ? `A draft for **${q.lead.name}** is already being written. It will appear in Email as pending approval.`
      : `I queued an email draft for **${q.lead.name}**. It will appear in Email as **pending approval**; nothing is sent until a person reviews and approves it.`;
  }
  return q.status === "already_queued"
    ? `A qualification run for **${q.lead.name}** is already queued.`
    : `I queued a new qualification run for **${q.lead.name}**. It researches the company and re-scores the lead in the background; the result shows on the lead's page.`;
}

function explainAnswer(d: AssessmentData): string {
  const a = d.assessment;
  const who = `**${d.lead.name}**${d.lead.company ? ` (${d.lead.company})` : ""}`;
  if (!a) return `${who} has not been assessed yet, so there is no score to explain.`;
  const lines: string[] = [];
  const sim = a.is_simulated
    ? " This assessment came from the simulated provider (sample output)."
    : "";
  if (a.kind === "override") {
    lines.push(
      `${who} is **${a.label}** at ${a.total_score} because a person overrode the score${a.override_reason ? `: "${a.override_reason}"` : "."}`,
    );
    if (d.ai_assessment_before_override)
      lines.push(
        `The AI assessment before the override was ${d.ai_assessment_before_override.total_score} (${d.ai_assessment_before_override.label}).`,
      );
    return lines.join(" ");
  }
  lines.push(
    `${who} scored **${a.total_score}/100**, which is **${a.label}** (cold is below 60, warm 60 to 79, hot 80 or more).${sim}`,
  );
  if (a.summary) lines.push(a.summary);
  const weak = [...a.categories]
    .sort((x, y) => x.score / x.max - y.score / y.max)
    .slice(0, 3)
    .map(
      (c) =>
        `- ${c.label}: ${c.score}/${c.max}${c.unknowns.length ? ` (unknown: ${c.unknowns[0]})` : ""}`,
    );
  if (weak.length) lines.push(`Lowest categories:\n${weak.join("\n")}`);
  if (a.risks.length)
    lines.push(
      `Risks:\n${a.risks
        .slice(0, 3)
        .map((r) => `- ${r}`)
        .join("\n")}`,
    );
  if (a.missing_info.length)
    lines.push(
      `Missing information:\n${a.missing_info
        .slice(0, 3)
        .map((r) => `- ${r}`)
        .join("\n")}`,
    );
  if (a.needs_review) lines.push("This assessment is flagged for human review.");
  if (a.next_action) lines.push(`Suggested next action: ${a.next_action}`);
  return lines.join("\n\n");
}

function detailsAnswer(d: LeadData): string {
  const lines = [
    `**${d.name}**${d.title ? `, ${d.title}` : ""}${d.company ? ` at **${d.company.name}**` : ""}.`,
    `Stage ${stageName(d.stage)}, ${d.score === null ? "not scored yet" : `score ${d.score} (${d.label})`}. Source: ${d.source}. Urgency: ${d.urgency}. Budget: ${d.budget ?? "unknown"}.`,
  ];
  if (d.company) {
    const facts = [
      d.company.industry && `industry ${d.company.industry}`,
      d.company.size && `size ${d.company.size}`,
      d.company.location && `based in ${d.company.location}`,
    ].filter(Boolean);
    lines.push(facts.length ? `Company: ${facts.join(", ")}.` : "Company details are unknown.");
  }
  if (d.research)
    lines.push(
      `Latest company research: ${d.research.status}${d.research.is_simulated ? " (simulated)" : ""}.`,
    );
  if (d.drafts.length)
    lines.push(
      `Email drafts: ${d.drafts.map((x) => `"${x.subject}" (${x.status.replace(/_/g, " ")})`).join(", ")}.`,
    );
  return lines.join("\n\n");
}

function listAnswer(intro: string, empty: string, data: ListLeadsData): string {
  if (!data.leads.length) return empty;
  const more = data.total > data.returned ? `\n\n${data.total - data.returned} more match.` : "";
  const simulated = data.leads.some((l) => l.score_simulated)
    ? "\n\nScores marked simulated came from the simulated provider (sample data)."
    : "";
  return `${intro}\n${data.leads.map(leadLine).join("\n")}${more}${simulated}`;
}

function summaryAnswer(stats: PipelineStatsData, top: ListLeadsData | null): string {
  const label = (k: string) => stats.by_label[k] ?? 0;
  const lines = [
    `**${stats.open_leads} open leads**: ${label("hot")} hot, ${label("warm")} warm, ${label("cold")} cold, ${label("needs_review")} needing review and ${label("unscored")} not scored yet.${stats.average_score !== null ? ` Average score ${stats.average_score}.` : ""}`,
    `By stage: ${OPEN_STAGES.map((s) => `${stageName(s)} ${stats.by_stage[s] ?? 0}`).join(", ")}.`,
  ];
  if (stats.drafts_pending_approval)
    lines.push(`${stats.drafts_pending_approval} email drafts are waiting for approval.`);
  if (top?.leads.length) lines.push(`Most promising:\n${top.leads.map(leadLine).join("\n")}`);
  if (stats.simulated_scores)
    lines.push("Some scores came from the simulated provider (sample data).");
  return lines.join("\n\n");
}

/** Decides the next step for a question given the tool results so far. */
export function planTurn(question: string, steps: Step[], history: AgentMessage[]): Plan {
  const { intent, subject } = classifyQuestion(question);
  const failed = steps.find((s) => s.error);
  switch (intent) {
    case "draft":
    case "explain":
    case "qualify":
    case "details":
      return planLeadAction(intent, subject, steps, history);
    case "uncontacted": {
      if (!steps.length)
        return {
          calls: [
            {
              name: "list_leads",
              input: { stages: [...UNCONTACTED_STAGES], min_score: 60, sort: "score", limit: 10 },
            },
          ],
        };
      if (failed) return { text: couldNot(failed.error!) };
      return {
        text: listAnswer(
          "Leads scoring 60 or more (warm or hot) that nobody has contacted yet (stage New, Researching or Qualified):",
          "No open lead scoring 60 or more is waiting for first contact.",
          steps[0]!.data as ListLeadsData,
        ),
      };
    }
    case "prioritize": {
      if (!steps.length)
        return {
          calls: [
            {
              name: "list_leads",
              input: {
                qualification: ["hot", "warm"],
                stages: ["new", "researching", "qualified", "contacted"],
                sort: "score",
                limit: 5,
              },
            },
          ],
        };
      if (failed) return { text: couldNot(failed.error!) };
      return {
        text: listAnswer(
          "Start with these open hot and warm leads, highest score first:",
          "There are no open hot or warm leads right now. Leads that need review or are not scored yet are the next place to look.",
          steps[0]!.data as ListLeadsData,
        ),
      };
    }
    case "summarize": {
      if (!steps.length)
        return {
          calls: [
            { name: "pipeline_stats", input: {} },
            {
              name: "list_leads",
              input: { qualification: ["hot"], stages: OPEN_STAGES, sort: "score", limit: 5 },
            },
          ],
        };
      if (failed) return { text: couldNot(failed.error!) };
      const stats = steps.find((s) => s.name === "pipeline_stats")!.data as PipelineStatsData;
      const top = (steps.find((s) => s.name === "list_leads")?.data ??
        null) as ListLeadsData | null;
      return { text: summaryAnswer(stats, top) };
    }
    default:
      return { text: HELP };
  }
}

/** The question this turn answers and the tool steps taken for it so far. */
function currentTurn(messages: AgentMessage[]): {
  question: string;
  steps: Step[];
  history: AgentMessage[];
} {
  let qi = -1;
  let question = "";
  for (let i = messages.length - 1; i >= 0 && qi < 0; i--) {
    const m = messages[i]!;
    if (m.role !== "user") continue;
    const text = m.content.filter(isText).at(-1);
    if (text) {
      qi = i;
      question = text.text;
    }
  }
  const calls = new Map<string, { name: string; input: Record<string, unknown> }>();
  const steps: Step[] = [];
  for (const m of messages.slice(qi + 1)) {
    for (const b of m.content) {
      if (isToolUse(b))
        calls.set(b.id, { name: b.name, input: (b.input ?? {}) as Record<string, unknown> });
      if (isToolResult(b)) {
        const call = calls.get(b.tool_use_id);
        if (!call) continue;
        steps.push({
          ...call,
          data: b.is_error ? null : toolResultData(b.content),
          error: b.is_error ? b.content : null,
        });
      }
    }
  }
  return { question, steps, history: messages.slice(0, Math.max(qi, 0)) };
}

const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_SIMULATED_STEPS = 4;

export function createSimulatedAgent(opts: { chunkDelayMs?: number } = {}): AgentModel {
  const delay = opts.chunkDelayMs ?? 0;
  return {
    name: "fixture",
    simulated: true,
    async turn(req: AgentTurnRequest): Promise<AgentTurnResult> {
      const started = performance.now();
      const { question, steps, history } = currentTurn(req.messages);
      let plan = planTurn(question, steps, history);
      if ("calls" in plan && steps.length >= MAX_SIMULATED_STEPS) plan = { text: HELP };

      let content: ContentBlock[];
      if ("calls" in plan) {
        content = plan.calls.map((c) => ({
          type: "tool_use",
          id: `toolu_sim_${crypto.randomUUID().replace(/-/g, "")}`,
          name: c.name,
          input: c.input,
        }));
      } else {
        // Stream the answer a few words at a time, like a live model.
        const words = plan.text.split(/(?<=\s)/);
        for (let i = 0; i < words.length; i += 4) {
          if (req.signal?.aborted) break;
          req.onText(words.slice(i, i + 4).join(""));
          if (delay) await sleep(delay);
        }
        content = [{ type: "text", text: plan.text }];
      }
      return {
        content,
        stopReason: "calls" in plan ? "tool_use" : "end_turn",
        usage: {
          inputTokens: estimateTokens(req.system + JSON.stringify(req.messages)),
          outputTokens: estimateTokens(JSON.stringify(content)),
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        model: "fixture:agent",
        latencyMs: Math.round(performance.now() - started),
      };
    },
  };
}
