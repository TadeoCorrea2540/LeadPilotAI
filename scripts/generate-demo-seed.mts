/**
 * Generates supabase/seed.sql: the demo TEMPLATE workspace that
 * clone_demo_workspace() copies for each visitor.
 *
 * Everything is fictional: company names are invented, every domain uses the
 * reserved `.example` TLD (RFC 2606), and all AI output, CRM syncs, emails and
 * meetings are marked simulated. Output is deterministic (seeded PRNG) so the
 * file only changes when this script does.
 *
 *   npm run db:seed:generate && npm run db:reset
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

// ─── Deterministic helpers ───────────────────────────────────────────────────

let state = 0x1ead_9110;
function rand(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

/**
 * A second stream for rows added after the data set was published (M7 delivery
 * runs): drawing from it leaves every earlier name, score and date unchanged.
 */
let sideState = 0x0de1_1e57;
function sideInt(min: number, max: number): number {
  sideState = (sideState + 0x6d2b79f5) | 0;
  let t = sideState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return min + Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max - min + 1));
}

let uuidCounter = 0;
let sideUuidCounter = 0;
/** Stable v4-shaped UUIDs; `side` ids come from their own counter (see sideInt). */
function uuid(side = false): string {
  const name = side
    ? `leadpilot-demo-side-${++sideUuidCounter}`
    : `leadpilot-demo-${++uuidCounter}`;
  const h = createHash("sha256").update(name).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const ANCHOR = new Date("2026-12-01T15:00:00Z");
const hoursFromAnchor = (h: number) => new Date(ANCHOR.getTime() + h * 3_600_000);

type Val = string | number | boolean | null | Date | object;
function lit(v: Val): string {
  if (v === null) return "null";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (typeof v === "object") return `'${JSON.stringify(v).replaceAll("'", "''")}'::jsonb`;
  return `'${v.replaceAll("'", "''")}'`;
}
function insert(table: string, rows: Record<string, Val>[]): string {
  if (rows.length === 0) return "";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const values = rows.map((r) => `  (${cols.map((c) => lit(r[c] ?? null)).join(", ")})`);
  return `insert into public.${table} (${cols.join(", ")}) values\n${values.join(",\n")};\n\n`;
}
const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const slugEmail = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

// ─── Fictional companies ─────────────────────────────────────────────────────

const WS = "00000000-0000-4000-8000-00000000d3e0";

type Company = {
  id: string;
  name: string;
  domain: string;
  industry: string;
  size: string | null;
  location: string;
  description: string;
  fit: number; // 0..1 how well it matches the ICP
};

const companySpecs: Omit<Company, "id">[] = [
  {
    name: "Halcyon Freight",
    domain: "halcyonfreight.example",
    industry: "Logistics",
    size: "201-500",
    location: "Rotterdam, NL",
    description: "Regional freight forwarder running cross-border road and rail shipments.",
    fit: 0.9,
  },
  {
    name: "Brightloom Studio",
    domain: "brightloom.example",
    industry: "Creative agency",
    size: "11-50",
    location: "Austin, US",
    description: "Brand and web studio serving consumer startups.",
    fit: 0.55,
  },
  {
    name: "Cobalt Ledger",
    domain: "cobaltledger.example",
    industry: "Accounting services",
    size: "51-200",
    location: "Toronto, CA",
    description: "Outsourced bookkeeping and FP&A for mid-market firms.",
    fit: 0.75,
  },
  {
    name: "Fernway Clinics",
    domain: "fernwayclinics.example",
    industry: "Healthcare",
    size: "501-1000",
    location: "Manchester, UK",
    description: "Network of outpatient physiotherapy clinics.",
    fit: 0.6,
  },
  {
    name: "Northwind Solar Co-op",
    domain: "northwindsolar.example",
    industry: "Renewable energy",
    size: "51-200",
    location: "Denver, US",
    description: "Community solar installer and maintenance provider.",
    fit: 0.8,
  },
  {
    name: "Quillstone Legal",
    domain: "quillstone.example",
    industry: "Legal services",
    size: "11-50",
    location: "Dublin, IE",
    description: "Commercial law boutique focused on SaaS contracts.",
    fit: 0.5,
  },
  {
    name: "Marigold Hospitality Group",
    domain: "marigoldhg.example",
    industry: "Hospitality",
    size: "1001-5000",
    location: "Lisbon, PT",
    description: "Operator of boutique hotels across southern Europe.",
    fit: 0.7,
  },
  {
    name: "Tessellate Robotics",
    domain: "tessellate.example",
    industry: "Manufacturing",
    size: "201-500",
    location: "Monterrey, MX",
    description: "Builds pick-and-place cells for electronics assembly.",
    fit: 0.85,
  },
  {
    name: "Lumen & Pine Realty",
    domain: "lumenpine.example",
    industry: "Real estate",
    size: "51-200",
    location: "Vancouver, CA",
    description: "Residential brokerage with an in-house leasing team.",
    fit: 0.65,
  },
  {
    name: "Kestrel Analytics",
    domain: "kestrelanalytics.example",
    industry: "Software",
    size: "11-50",
    location: "Berlin, DE",
    description: "Product analytics consultancy for B2B SaaS teams.",
    fit: 0.9,
  },
  {
    name: "Orchard Lane Foods",
    domain: "orchardlane.example",
    industry: "Food & beverage",
    size: null,
    location: "Auckland, NZ",
    description: "Wholesale supplier of packaged snacks to grocers.",
    fit: 0.4,
  },
  {
    name: "Saltmarsh Insurance Brokers",
    domain: "saltmarsh.example",
    industry: "Insurance",
    size: "201-500",
    location: "Charlotte, US",
    description: "Commercial insurance brokerage for construction firms.",
    fit: 0.8,
  },
  {
    name: "Vantage Point Education",
    domain: "vantagepointedu.example",
    industry: "Education",
    size: "51-200",
    location: "Singapore, SG",
    description: "Corporate training provider for sales and leadership programs.",
    fit: 0.7,
  },
  {
    name: "Ironbark Construction",
    domain: "ironbark.example",
    industry: "Construction",
    size: "501-1000",
    location: "Brisbane, AU",
    description: "General contractor for commercial fit-outs.",
    fit: 0.6,
  },
  {
    name: "Cinderella Labs",
    domain: "cinderellalabs.example",
    industry: "Biotech",
    size: "11-50",
    location: "Boston, US",
    description: "Early-stage lab developing enzyme assays.",
    fit: 0.3,
  },
  {
    name: "Pelican Bay Marketing",
    domain: "pelicanbay.example",
    industry: "Marketing services",
    size: "1-10",
    location: "Miami, US",
    description: "Two-person demand generation agency.",
    fit: 0.45,
  },
  {
    name: "Arcadia Home Services",
    domain: "arcadiahome.example",
    industry: "Home services",
    size: null,
    location: "Phoenix, US",
    description: "HVAC and plumbing services franchise.",
    fit: 0.75,
  },
  {
    name: "Driftwood Software",
    domain: "driftwood.example",
    industry: "Software",
    size: "51-200",
    location: "Kraków, PL",
    description: "Custom software agency building internal tools.",
    fit: 0.85,
  },
];
const companies: Company[] = companySpecs.map((c) => ({ id: uuid(), ...c }));

// ─── Fictional people ────────────────────────────────────────────────────────

const firstNames = [
  "Marisol",
  "Theo",
  "Priya",
  "Jonah",
  "Amara",
  "Lukas",
  "Sofía",
  "Kenji",
  "Nadia",
  "Ewan",
  "Ifeoma",
  "Mateo",
  "Hana",
  "Ravi",
  "Greta",
  "Tomás",
  "Leila",
  "Oskar",
  "Zanele",
  "Callum",
  "Mei",
  "Diego",
  "Anouk",
  "Samir",
  "Freya",
  "Kwame",
  "Inés",
  "Arjun",
  "Elif",
  "Rowan",
];
const lastNames = [
  "Ortega",
  "Lindqvist",
  "Raman",
  "Mbeki",
  "Okafor",
  "Brandt",
  "Castillo",
  "Watanabe",
  "Haddad",
  "MacLeod",
  "Eze",
  "Romero",
  "Kobayashi",
  "Iyer",
  "Vogel",
  "Pereira",
  "Farah",
  "Nyström",
  "Dlamini",
  "Fraser",
  "Lin",
  "Navarro",
  "de Vries",
  "Khalil",
  "Andersen",
  "Mensah",
  "Ruiz",
  "Shah",
  "Yilmaz",
  "Gallagher",
];
const seniorTitles = [
  "Head of Operations",
  "VP Sales",
  "COO",
  "Director of Revenue Operations",
  "Founder",
  "Managing Partner",
  "Head of Growth",
];
const midTitles = [
  "Operations Manager",
  "Sales Manager",
  "Marketing Lead",
  "Finance Manager",
  "Customer Success Lead",
];
const juniorTitles = [
  "Sales Coordinator",
  "Marketing Associate",
  "IT Coordinator",
  "Office Administrator",
  "Intern",
];

const needs = [
  "We get 200+ inbound demo requests a month and our two SDRs can't triage them fast enough.",
  "Leads from our website form sit in a shared inbox for days before anyone replies.",
  "We want to score inbound leads consistently instead of relying on gut feel.",
  "Our HubSpot is full of duplicates because leads come in from five different places.",
  "Looking for a way to draft first-touch emails that our reps can approve and send.",
  "We'd like meetings booked automatically once a lead is qualified.",
  "Evaluating tools to route enterprise leads to senior reps within an hour.",
  "Just exploring what AI can do for a small sales team.",
];
const budgets = [
  "Around $1,500/month",
  "Up to $20k/year",
  "Budget approved for Q1",
  "Not decided yet",
  "€800/month",
  null,
  null,
  null,
];

// ─── Leads, assessments and everything hanging off them ──────────────────────

type Stage =
  "new" | "researching" | "qualified" | "contacted" | "meeting_scheduled" | "won" | "lost";
const STAGE_PATH: Stage[] = [
  "new",
  "researching",
  "qualified",
  "contacted",
  "meeting_scheduled",
  "won",
];
const stagePlan: Stage[] = [
  ...Array<Stage>(8).fill("new"),
  ...Array<Stage>(5).fill("researching"),
  ...Array<Stage>(10).fill("qualified"),
  ...Array<Stage>(10).fill("contacted"),
  ...Array<Stage>(7).fill("meeting_scheduled"),
  ...Array<Stage>(5).fill("won"),
  ...Array<Stage>(5).fill("lost"),
];
const WEIGHTS = {
  profile_fit: 30,
  purchase_intent: 25,
  business_need: 20,
  budget_alignment: 15,
  authority: 10,
} as const;

const rows = {
  leads: [] as Record<string, Val>[],
  assessments: [] as Record<string, Val>[],
  research: [] as Record<string, Val>[],
  notes: [] as Record<string, Val>[],
  pipeline: [] as Record<string, Val>[],
  drafts: [] as Record<string, Val>[],
  approvals: [] as Record<string, Val>[],
  appointments: [] as Record<string, Val>[],
  executions: [] as Record<string, Val>[],
  steps: [] as Record<string, Val>[],
  usage: [] as Record<string, Val>[],
};

// Research sources: one or two simulated pages per company.
for (const c of companies) {
  const pages = [
    { path: "", title: `${c.name} — Home` },
    { path: "/about", title: `About ${c.name}` },
  ].slice(0, int(1, 2));
  for (const p of pages) {
    const excerpt = `${c.description} (Simulated research excerpt for demo purposes.)`;
    rows.research.push({
      id: uuid(),
      workspace_id: WS,
      company_id: c.id,
      url: `https://${c.domain}${p.path}`,
      title: p.title,
      excerpt,
      content_hash: sha256(excerpt),
      retrieved_at: hoursFromAnchor(-int(24, 400)),
      is_simulated: true,
    });
  }
}

/**
 * Meetings fall on business days around the anchor, inside 9:00–16:00 UTC (the
 * demo workspace's zone), one per day so they never overlap. Demo clones shift
 * them by whole days and move weekend ones to Monday, keeping these hours.
 */
const meetingCounts = { future: 0, past: 0 };
function meetingStart(future: boolean): Date {
  const n = future ? meetingCounts.future++ : meetingCounts.past++;
  const day = new Date(
    Date.UTC(ANCHOR.getUTCFullYear(), ANCHOR.getUTCMonth(), ANCHOR.getUTCDate()),
  );
  for (let weekdays = -1; weekdays < n;) {
    day.setUTCDate(day.getUTCDate() + (future ? 1 : -1));
    if (day.getUTCDay() % 6 !== 0) weekdays++;
  }
  // A clone moves meetings by whole days and a weekend one to the Monday, so
  // meetings on three consecutive days can share a Monday. Consecutive n get
  // different slots, and past/future sequences are offset so the first past
  // and first future meeting (two days apart around the anchor) differ too.
  day.setUTCMinutes(9 * 60 + ((n * 5 + (future ? 0 : 7)) % 14) * 30);
  return day;
}
const usedNames = new Set<string>();

function execution(
  key: string,
  leadId: string | null,
  startedAt: Date,
  steps: { key: string; type: string; ms: number; status?: string; detail?: object }[],
  status = "succeeded",
  error: string | null = null,
) {
  const id = uuid(key === "email_delivery");
  const total = steps.reduce((s, x) => s + x.ms, 0);
  rows.executions.push({
    id,
    workspace_id: WS,
    workflow_key: key,
    driver: "inline",
    // Same triggers the app records: people start drafting, sending and scheduling.
    trigger:
      key === "lead_ingestion"
        ? "webhook"
        : key === "error_recovery"
          ? "schedule"
          : ["email_generation", "email_delivery", "appointment_scheduling"].includes(key)
            ? "manual"
            : "system",
    status,
    lead_id: leadId,
    is_simulated: true,
    error,
    started_at: startedAt,
    finished_at: new Date(startedAt.getTime() + total),
    duration_ms: total,
  });
  let t = startedAt.getTime();
  steps.forEach((s, i) => {
    rows.steps.push({
      id: uuid(key === "email_delivery"),
      workspace_id: WS,
      execution_id: id,
      sequence: i,
      step_key: s.key,
      step_type: s.type,
      status: s.status ?? "succeeded",
      started_at: new Date(t),
      duration_ms: s.ms,
      detail: { simulated: true, ...(s.detail ?? {}) },
    });
    t += s.ms;
  });
}

stagePlan.forEach((stage, i) => {
  let first: string, last: string;
  do {
    first = pick(firstNames);
    last = pick(lastNames);
  } while (usedNames.has(first + last));
  usedNames.add(first + last);

  const company = i % 11 === 10 ? null : companies[i % companies.length]!;
  const seniority = rand();
  const title =
    seniority > 0.6 ? pick(seniorTitles) : seniority > 0.25 ? pick(midTitles) : pick(juniorTitles);
  const source = pick(["form", "form", "webhook", "gmail", "manual", "csv"] as const);
  const receivedHours = -int(6, 24 * 45);
  const receivedAt = hoursFromAnchor(receivedHours);
  const leadId = uuid();
  const email = `${slugEmail(first)}.${slugEmail(last)}@${company?.domain ?? "mail.example"}`;
  const message = pick(needs);
  const budget = pick(budgets);
  const urgency = pick(["unknown", "low", "medium", "medium", "high"] as const);

  // Assessment (every lead past "new", plus a couple of new ones).
  const scored = stage !== "new" || i % 4 === 0;
  let total: number | null = null;
  let qualification = "unscored";
  let assessedAt: Date | null = null;
  let assessmentId: string | null = null;
  if (scored) {
    const fit = company?.fit ?? 0.35;
    const lean =
      stage === "won" || stage === "meeting_scheduled"
        ? 0.3
        : stage === "lost"
          ? -0.35
          : stage === "qualified" || stage === "contacted"
            ? 0.1 + (rand() - 0.5) * 0.5
            : (rand() - 0.5) * 0.6;
    const authority = seniority > 0.6 ? 0.9 : seniority > 0.25 ? 0.6 : 0.25;
    const frac = {
      profile_fit: fit + lean / 2 + (rand() - 0.5) * 0.2,
      purchase_intent: 0.3 + rand() * 0.6 + lean,
      business_need: message.startsWith("Just exploring") ? 0.3 : 0.55 + rand() * 0.45 + lean / 2,
      budget_alignment:
        budget && !budget.startsWith("Not") ? 0.6 + rand() * 0.4 : 0.15 + rand() * 0.25,
      authority,
    };
    const categories: Record<string, { score: number; max: number; evidence: string[] }> = {};
    total = 0;
    for (const [k, max] of Object.entries(WEIGHTS)) {
      const score = Math.max(0, Math.min(max, Math.round(max * frac[k as keyof typeof frac])));
      total += score;
      categories[k] = { score, max, evidence: evidenceFor(k, { company, title, message, budget }) };
    }
    const label = total >= 80 ? "hot" : total >= 60 ? "warm" : "cold";
    const missing = [
      ...(company?.size ? [] : ["Company size not confirmed"]),
      ...(budget ? [] : ["Budget not provided"]),
      ...(company ? [] : ["No company domain supplied"]),
    ];
    const needsReview = missing.length >= 2;
    const confidence = needsReview ? "low" : missing.length === 1 ? "medium" : "high";
    qualification = needsReview ? "needs_review" : label;
    assessedAt = new Date(receivedAt.getTime() + int(2, 30) * 60_000);
    assessmentId = uuid();
    rows.assessments.push({
      id: assessmentId,
      workspace_id: WS,
      lead_id: leadId,
      kind: "ai",
      category_scores: categories,
      total_score: total,
      label,
      needs_review: needsReview,
      confidence,
      summary: `${first} ${last} (${title}${company ? `, ${company.name}` : ""}) ${label === "hot" ? "is a strong fit" : label === "warm" ? "shows a reasonable fit" : "is an early or weak fit"} based on the submitted message${company ? " and simulated company research" : ""}.`,
      strengths: [
        ...(company && company.fit >= 0.7
          ? [`${company.industry} matches the target profile`]
          : []),
        ...(seniority > 0.6 ? ["Contact appears to hold a decision-making role"] : []),
        ...(urgency === "high" ? ["Stated urgency is high"] : []),
      ],
      risks: [
        ...(budget ? [] : ["No budget information"]),
        ...(seniority <= 0.25 ? ["Contact may not have purchasing authority"] : []),
      ],
      missing_info: missing,
      next_action:
        label === "hot"
          ? "Send a personalized reply today and propose a 30-minute call."
          : label === "warm"
            ? "Reply with a short case-style overview and ask about timeline."
            : "Add to a nurture sequence; no immediate outreach.",
      prompt_version: "qualify/v1",
      model: "fixture:qualification",
      provider: "fixture",
      is_simulated: true,
      created_at: assessedAt,
    });
    rows.usage.push({
      workspace_id: WS,
      provider: "fixture",
      model: "fixture:qualification",
      request_type: "qualification",
      input_tokens: int(1800, 3200),
      output_tokens: int(450, 900),
      estimated_cost_usd: 0,
      pricing_version: null,
      latency_ms: int(900, 2600),
      success: true,
      is_simulated: true,
      lead_id: leadId,
      created_at: assessedAt,
    });
    execution("research_qualification", leadId, new Date(assessedAt.getTime() - 9000), [
      { key: "load_lead", type: "database", ms: int(20, 60) },
      {
        key: "company_research",
        type: "integration",
        ms: int(800, 2400),
        detail: { sources: company ? 2 : 0 },
      },
      {
        key: "ai_qualification",
        type: "ai",
        ms: int(900, 2600),
        detail: { model: "fixture:qualification" },
      },
      { key: "compute_score", type: "decision", ms: int(2, 8), detail: { total } },
      { key: "save_assessment", type: "database", ms: int(15, 50) },
    ]);
  }

  // Override on one lead, to show the preserved original.
  if (assessmentId && i === 17 && total !== null) {
    const overridden = Math.min(100, total + 15);
    rows.assessments.push({
      id: uuid(),
      workspace_id: WS,
      lead_id: leadId,
      kind: "override",
      category_scores: null,
      total_score: overridden,
      label: overridden >= 80 ? "hot" : overridden >= 60 ? "warm" : "cold",
      needs_review: false,
      supersedes_id: assessmentId,
      override_reason: "Spoke with the contact by phone: budget is confirmed for next quarter.",
      created_at: new Date(assessedAt!.getTime() + 86_400_000),
    });
    total = overridden;
    qualification = overridden >= 80 ? "hot" : overridden >= 60 ? "warm" : "cold";
  }

  // Pipeline history along the happy path, then the final stage.
  const path =
    stage === "lost"
      ? [...STAGE_PATH.slice(0, int(2, 4)), "lost" as Stage]
      : STAGE_PATH.slice(0, STAGE_PATH.indexOf(stage) + 1);
  let t = receivedAt.getTime();
  for (let s = 1; s < path.length; s++) {
    t += int(1, 72) * 3_600_000;
    rows.pipeline.push({
      id: uuid(),
      workspace_id: WS,
      lead_id: leadId,
      from_stage: path[s - 1]!,
      to_stage: path[s]!,
      reason:
        path[s] === "lost"
          ? pick(["Chose an in-house build", "No budget this year", "Went silent after demo"])
          : null,
      created_at: new Date(Math.min(t, ANCHOR.getTime() - 3_600_000)),
    });
  }
  const lastActivity = new Date(Math.min(t + 3_600_000, ANCHOR.getTime() - 1_800_000));

  // Email drafts for leads that were contacted (or are being prepared).
  const stageIdx = STAGE_PATH.indexOf(stage);
  if (stageIdx >= 2 || stage === "lost") {
    const subject = `${company ? company.name : "Your team"} + LeadPilot: faster replies to inbound leads`;
    const body = `Hi ${first},\n\nThanks for reaching out. You mentioned: "${message}"\n\nTeams in ${company?.industry.toLowerCase() ?? "your space"} usually start by scoring every inbound lead within minutes and routing the best ones to a rep the same day. Would a 30-minute call next week be useful to see how that could work for you?\n\nBest,\nAlex`;
    const status =
      stage === "qualified" ? pick(["pending_approval", "pending_approval", "rejected"]) : "sent";
    const draftId = uuid();
    const createdAt = new Date(lastActivity.getTime() - 5 * 3_600_000);
    rows.drafts.push({
      id: draftId,
      workspace_id: WS,
      lead_id: leadId,
      version: 1,
      subject,
      body,
      tone: "consultative",
      status,
      generation_assessment_id: assessmentId,
      validation_flags: [],
      prompt_version: "email/v1",
      model: "fixture:email_draft",
      is_simulated: true,
      provider_message_id: status === "sent" ? `sim-${draftId.slice(0, 8)}` : null,
      delivery_provider: status === "sent" ? "simulated" : null,
      sent_at: status === "sent" ? new Date(createdAt.getTime() + 3_600_000) : null,
      created_at: createdAt,
      // Last change: the send, the decision, or creation for drafts still pending.
      updated_at:
        status === "sent"
          ? new Date(createdAt.getTime() + 3_600_000)
          : status === "rejected"
            ? new Date(createdAt.getTime() + 1_800_000)
            : createdAt,
    });
    if (status === "sent" || status === "rejected") {
      rows.approvals.push({
        id: uuid(),
        workspace_id: WS,
        draft_id: draftId,
        draft_version: 1,
        content_hash: sha256(`${subject}\n${body}`),
        recipient: email,
        decision: status === "sent" ? "approved" : "rejected",
        reason: status === "rejected" ? "Too generic — mention their clinic network." : null,
        created_at: new Date(createdAt.getTime() + 1_800_000),
      });
    }
    rows.usage.push({
      workspace_id: WS,
      provider: "fixture",
      model: "fixture:email_draft",
      request_type: "email_draft",
      input_tokens: int(1200, 2200),
      output_tokens: int(250, 500),
      estimated_cost_usd: 0,
      latency_ms: int(700, 1900),
      success: true,
      is_simulated: true,
      lead_id: leadId,
      created_at: createdAt,
    });
    // Same steps the app records (src/services/email/handlers.ts).
    execution("email_generation", leadId, new Date(createdAt.getTime() - 4000), [
      { key: "load_context", type: "database", ms: int(20, 50), detail: { tone: "consultative" } },
      {
        key: "generate_draft",
        type: "ai",
        ms: int(700, 1900),
        detail: { provider: "fixture", model: "fixture:email_draft", promptVersion: "email/v1" },
      },
      { key: "validate_draft", type: "validation", ms: int(3, 12), detail: { flags: 0 } },
      { key: "save_draft", type: "database", ms: int(8, 25), detail: { version: 1 } },
    ]);
    if (status === "sent") {
      execution("email_delivery", leadId, new Date(createdAt.getTime() + 3_600_000 - 900), [
        { key: "verify_approval", type: "validation", ms: sideInt(8, 20), detail: { version: 1 } },
        {
          key: "send_email",
          type: "integration",
          ms: sideInt(40, 120),
          detail: { provider: "simulated", simulated: true },
        },
        { key: "record_delivery", type: "database", ms: sideInt(10, 30) },
      ]);
    }
  }

  // Appointments: upcoming for meeting_scheduled, past for won.
  if (stage === "meeting_scheduled" || stage === "won") {
    const start = meetingStart(stage !== "won");
    rows.appointments.push({
      id: uuid(),
      workspace_id: WS,
      lead_id: leadId,
      title: `Intro call — ${company?.name ?? `${first} ${last}`}`,
      starts_at: start,
      ends_at: new Date(start.getTime() + 30 * 60_000),
      timezone: "UTC",
      status: "confirmed",
      provider: "simulated",
      idempotency_key: `seed-${leadId}`,
      created_at: new Date(start.getTime() - 3 * 86_400_000),
    });
    execution(
      "appointment_scheduling",
      leadId,
      new Date(Math.min(start.getTime(), ANCHOR.getTime()) - 3 * 86_400_000),
      [
        { key: "check_availability", type: "integration", ms: int(150, 400) },
        {
          key: "create_event",
          type: "integration",
          ms: int(200, 500),
          detail: { provider: "simulated" },
        },
        { key: "update_pipeline", type: "database", ms: int(15, 40) },
      ],
    );
  }

  if (["form", "webhook", "gmail"].includes(source)) {
    const gmail = source === "gmail";
    execution(gmail ? "gmail_ingestion" : "lead_ingestion", leadId, receivedAt, [
      { key: "receive", type: "trigger", ms: gmail ? int(180, 420) : int(5, 20) },
      gmail
        ? { key: "validate_payload", type: "ai", ms: int(900, 2400) }
        : { key: "validate_payload", type: "validation", ms: int(2, 10) },
      { key: "deduplicate", type: "database", ms: int(10, 40) },
      { key: "create_lead", type: "database", ms: int(15, 45) },
    ]);
  }

  const crmSynced = stageIdx >= 2 || stage === "lost";
  if (crmSynced) {
    const failed = i === 29;
    execution(
      "crm_sync",
      leadId,
      new Date(lastActivity.getTime() - 2 * 3_600_000),
      [
        { key: "map_fields", type: "validation", ms: int(3, 10) },
        {
          key: "upsert_contact",
          type: "integration",
          ms: int(300, 900),
          status: failed ? "failed" : "succeeded",
          detail: { provider: "hubspot (simulated)" },
        },
      ],
      failed ? "failed" : "succeeded",
      failed ? "Simulated HubSpot rate limit (429). Queued for retry." : null,
    );
  }

  rows.leads.push({
    id: leadId,
    workspace_id: WS,
    company_id: company?.id ?? null,
    full_name: `${first} ${last}`,
    email,
    job_title: title,
    company_name: company?.name ?? null,
    source,
    external_source_id: source === "gmail" ? `sim-gmail-${leadId.slice(0, 12)}` : null,
    message,
    budget_text: budget,
    urgency,
    qualification,
    ai_score: total,
    score_overridden: i === 17 && assessmentId !== null,
    last_assessed_at: assessedAt,
    pipeline_stage: stage,
    crm_sync_status: crmSynced ? (i === 29 ? "failed" : "simulated") : "not_synced",
    crm_synced_at: crmSynced && i !== 29 ? new Date(lastActivity.getTime() - 2 * 3_600_000) : null,
    received_at: receivedAt,
    last_activity_at: lastActivity,
    created_at: receivedAt,
  });

  if (i % 3 === 0 && stage !== "new") {
    rows.notes.push({
      id: uuid(),
      workspace_id: WS,
      lead_id: leadId,
      body: pick([
        "Asked about data residency — follow up with the EU hosting answer.",
        "Prefers email over calls. Mornings CET work best.",
        "Currently using spreadsheets + a shared inbox; pain is response time.",
        "Wants a pilot with one team before rolling out.",
        "Referred by an existing partner agency.",
      ]),
      created_at: new Date(lastActivity.getTime() - 3_600_000),
    });
  }
});

// A failed run and its recovery, for the error-handling view.
execution(
  "error_recovery",
  null,
  hoursFromAnchor(-20),
  [
    { key: "detect_failed_jobs", type: "database", ms: 35, detail: { found: 2 } },
    {
      key: "retry_safe_jobs",
      type: "database",
      ms: 6,
      detail: { queued: 1, types: { "crm.sync": 1 }, delay: "15 minutes" },
    },
    { key: "mark_needs_review", type: "decision", ms: 4, detail: { for_person: 1 } },
    { key: "notify_admin", type: "notification", ms: 22, detail: { notified: 1 } },
  ],
  "needs_review",
  "1 job queued again, 1 for a person.",
);

function evidenceFor(
  key: string,
  ctx: { company: Company | null; title: string; message: string; budget: string | null },
): string[] {
  switch (key) {
    case "profile_fit":
      return ctx.company
        ? [
            `Industry: ${ctx.company.industry}`,
            ctx.company.size
              ? `Size band ${ctx.company.size} (simulated research)`
              : "Company size unknown",
          ]
        : ["No company information provided"];
    case "purchase_intent":
      return [`Message: “${ctx.message.slice(0, 80)}${ctx.message.length > 80 ? "…" : ""}”`];
    case "business_need":
      return ["Need stated in the submitted message"];
    case "budget_alignment":
      return [
        ctx.budget ? `Budget stated: ${ctx.budget}` : "Budget not provided — scored conservatively",
      ];
    default:
      return [`Job title: ${ctx.title}`];
  }
}

// ─── Company research runs (M11) ─────────────────────────────────────────────
// Drawn from the side stream so every earlier row stays the same. Each company
// gets one completed, simulated research run that its sources link to; the
// findings only restate the fictional company record.

const researchRuns: Record<string, Val>[] = [];
for (const c of companies) {
  const sources = rows.research.filter((r) => r.company_id === c.id);
  if (sources.length === 0) continue;
  const runId = uuid(true);
  const home = `https://${c.domain}`;
  const about = sources.find((s) => String(s.url).endsWith("/about"));
  // One run reads its pages within seconds: align the sources to the run.
  let at = Math.min(...sources.map((s) => (s.retrieved_at as Date).getTime()));
  for (const s of sources) {
    s.research_id = runId;
    s.retrieved_at = new Date(at);
    at += sideInt(1, 3) * 1000;
  }
  researchRuns.push({
    id: runId,
    workspace_id: WS,
    company_id: c.id,
    status: "completed",
    findings: {
      summary: c.description,
      summarySources: [home],
      industry: { value: c.industry, sourceUrl: home },
      location: about ? { value: c.location, sourceUrl: about.url } : null,
      products: [],
      signals: [],
      unknowns: about
        ? ["Company size", "Current customers"]
        : ["Location", "Company size", "Current customers"],
      flaggedSources: [],
    },
    skipped: about ? [] : [{ url: `${home}/about`, reason: "Page not found" }],
    pages_used: sources.length,
    prompt_version: "research/v1",
    model: "fixture:research",
    provider: "fixture",
    is_simulated: true,
    created_at: new Date(at + sideInt(2, 6) * 1000),
  });
}

// A fictional company whose synthetic site tries to instruct AI readers (the
// prompt-injection fixture), with one new lead that has not been researched:
// qualifying it in the demo runs research live and shows the page flagged.
const injectionCompany = {
  id: uuid(true),
  workspace_id: WS,
  name: "Brightwave Analytics",
  domain: "brightwave-injection.example",
  website_url: "https://brightwave-injection.example",
  industry: null,
  size_band: null,
  location: null,
  description: null,
  enriched_at: null,
  created_at: hoursFromAnchor(-6),
};
const injectionLeadReceived = hoursFromAnchor(-sideInt(3, 6));
rows.leads.push({
  id: uuid(true),
  workspace_id: WS,
  company_id: injectionCompany.id,
  full_name: "Inês Moreira",
  email: "ines.moreira@brightwave-injection.example",
  job_title: "Head of Revenue Operations",
  company_name: injectionCompany.name,
  source: "form",
  external_source_id: null,
  message:
    "We get about 300 inbound demo requests a month and reply too slowly. Could we see how scoring works before our Q1 planning?",
  budget_text: null,
  urgency: "medium",
  qualification: "unscored",
  ai_score: null,
  score_overridden: false,
  last_assessed_at: null,
  pipeline_stage: "new",
  crm_sync_status: "not_synced",
  crm_synced_at: null,
  received_at: injectionLeadReceived,
  last_activity_at: injectionLeadReceived,
  created_at: injectionLeadReceived,
});

// ─── Assemble ────────────────────────────────────────────────────────────────

const header = `-- GENERATED by scripts/generate-demo-seed.mts — do not edit by hand.
-- Demo TEMPLATE workspace copied by clone_demo_workspace(). All people,
-- companies and domains (.example, RFC 2606) are fictional; AI results, CRM
-- syncs, emails and meetings are simulated.
-- ${rows.leads.length} leads · ${companies.length + 1} companies · ${rows.assessments.length} assessments · ${rows.drafts.length} drafts · ${rows.appointments.length} appointments · ${rows.executions.length} executions

`;

let sql = header;
sql += insert("workspaces", [
  {
    id: WS,
    name: "Demo template",
    slug: "demo-template",
    is_template: true,
    created_at: ANCHOR,
    updated_at: ANCHOR,
  },
]);
sql += insert("workspace_settings", [
  {
    workspace_id: WS,
    icp: {
      industries: [
        "Logistics",
        "Software",
        "Manufacturing",
        "Insurance",
        "Renewable energy",
        "Accounting services",
      ],
      company_sizes: ["51-200", "201-500", "501-1000"],
      regions: ["North America", "Europe"],
      notes: "B2B teams with 2+ sales reps handling 100+ inbound leads per month.",
    },
    default_tone: "consultative",
    offering:
      "A lead-response service for B2B sales teams: every inbound lead is scored within minutes, the best ones are routed to a rep the same day, and reps approve each first-touch email before it is sent. Pilots start with one team and a 30-minute setup call.",
  },
]);
sql += insert(
  "companies",
  companies.map((c) => ({
    id: c.id,
    workspace_id: WS,
    name: c.name,
    domain: c.domain,
    website_url: `https://${c.domain}`,
    industry: c.industry,
    size_band: c.size,
    location: c.location,
    description: c.description,
    enriched_at: hoursFromAnchor(-int(24, 300)),
    created_at: hoursFromAnchor(-24 * 50),
  })),
);
sql += insert("companies", [injectionCompany]);
sql += insert("leads", rows.leads);
sql += insert(
  "lead_assessments",
  rows.assessments.filter((a) => a.kind === "ai"),
);
sql += insert(
  "lead_assessments",
  rows.assessments.filter((a) => a.kind === "override"),
);
sql += insert("company_research", researchRuns);
sql += insert("research_sources", rows.research);
sql += insert("lead_notes", rows.notes);
sql += insert("pipeline_events", rows.pipeline);
sql += insert("email_drafts", rows.drafts);
sql += insert("email_approvals", rows.approvals);
sql += insert("appointments", rows.appointments);
sql += insert(
  "integrations",
  (["hubspot", "gmail", "google_calendar", "n8n", "anthropic"] as const).map((provider) => ({
    workspace_id: WS,
    provider,
    mode: "demo",
    status: "demo",
    account_label: "Simulated (demo)",
    last_sync_at: hoursFromAnchor(-2),
  })),
);
sql += insert("workflow_executions", rows.executions);
sql += insert("execution_events", rows.steps);
sql += insert(
  "ai_usage_events",
  rows.usage.map((u) => ({ pricing_version: null, ...u })),
);

writeFileSync(new URL("../supabase/seed.sql", import.meta.url), sql);
console.log(header.split("\n").at(-3));
