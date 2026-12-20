/**
 * Landing page copy. Kept as data so tests can check it stays honest:
 * no testimonials, client logos, adoption numbers or awards (spec §6), and
 * anything not built yet is marked `in_development` with the milestone that
 * builds it. When a milestone ships, flip its items to `available`.
 */

export type BuildStatus = { state: "available" } | { state: "in_development"; milestone: string };

export const AVAILABLE: BuildStatus = { state: "available" };

export const SECTION_IDS = {
  product: "product",
  features: "features",
  howItWorks: "how-it-works",
  integrations: "integrations",
  faq: "faq",
} as const;

export const NAV_LINKS = [
  { label: "Product", href: `#${SECTION_IDS.product}` },
  { label: "Features", href: `#${SECTION_IDS.features}` },
  { label: "How it works", href: `#${SECTION_IDS.howItWorks}` },
  { label: "Integrations", href: `#${SECTION_IDS.integrations}` },
] as const;

export const HERO = {
  headline: "Turn every lead into an opportunity.",
  copy: "Capture, qualify, and convert leads with intelligent AI agents and automated sales workflows.",
  primaryCta: { label: "Explore live demo", href: "/demo" },
  secondaryCta: { label: "See how it works", href: `#${SECTION_IDS.howItWorks}` },
} as const;

export const PORTFOLIO_NOTE =
  "LeadPilot AI is a self-initiated portfolio project, not a commercial product. The demo runs on fictional data and simulates every external action.";

export const PROBLEMS = [
  {
    key: "slow",
    title: "Leads go cold in the inbox",
    body: "New inquiries wait for someone to notice them. By the time a reply goes out, the buyer has moved on.",
  },
  {
    key: "inconsistent",
    title: "Qualification depends on who looks",
    body: "Each rep judges fit differently, and the reasoning behind a “good lead” is rarely written down.",
  },
  {
    key: "blank-page",
    title: "Follow-ups start from a blank page",
    body: "Personal outreach takes research and writing time that teams rarely have for every lead.",
  },
  {
    key: "scattered",
    title: "The funnel lives in five tools",
    body: "Forms, inbox, CRM, calendar and spreadsheets each hold part of the story, and nobody sees all of it.",
  },
] as const;

export const CAPABILITIES = [
  {
    key: "qualification",
    title: "Explainable AI qualification",
    body: "The model scores five categories and cites its evidence. The app adds up the total, so the number is never a black box, and unknowns stay unknown.",
    status: AVAILABLE,
  },
  {
    key: "drafts",
    title: "Personal drafts, human approval",
    body: "Drafts in four tones, built from what the lead actually said. Unsupported claims block approval, and nothing sends until a person approves it.",
    status: AVAILABLE,
  },
  {
    key: "pipeline",
    title: "A pipeline you can trust",
    body: "Move leads by drag, keyboard or menu. Every move is audited, a stale board can't overwrite a teammate's change, and the AI label never changes with the stage.",
    status: AVAILABLE,
  },
  {
    key: "workflows",
    title: "Automation you can inspect",
    body: "Each workflow is a diagram with its run history: which step ran, how long it took, and where a run stopped.",
    status: AVAILABLE,
  },
  {
    key: "analytics",
    title: "Analytics from your own data",
    body: "Acquisition, qualification, sources, funnel and score distribution, computed from stored records with a table view behind every chart.",
    status: AVAILABLE,
  },
  {
    key: "research",
    title: "Company research with sources",
    body: "Public company pages summarized with links and timestamps. Fetched pages are treated as untrusted data and can't change what the AI does.",
    status: AVAILABLE,
  },
] as const;

export type WorkflowStepKey =
  "capture" | "research" | "qualify" | "draft" | "approve" | "book" | "track";

export const WORKFLOW_STEPS: readonly {
  key: WorkflowStepKey;
  title: string;
  body: string;
  status: BuildStatus;
}[] = [
  {
    key: "capture",
    title: "Capture",
    body: "A lead is entered or arrives through a form. Emails, names and domains are normalized, and duplicates are caught before they reach the pipeline.",
    status: AVAILABLE,
  },
  {
    key: "research",
    title: "Research",
    body: "Public information about the company is gathered with its sources, so the assessment can cite more than the inquiry itself.",
    status: AVAILABLE,
  },
  {
    key: "qualify",
    title: "Qualify",
    body: "The AI scores profile fit, intent, need, budget and authority with evidence. The app computes the total and flags low-confidence results for review.",
    status: AVAILABLE,
  },
  {
    key: "draft",
    title: "Draft",
    body: "A first reply is written in the tone you choose. Claims the lead didn't make, numbers without a source and unfilled placeholders are flagged.",
    status: AVAILABLE,
  },
  {
    key: "approve",
    title: "Approve",
    body: "A person reads, edits and approves the draft. Editing after approval revokes it, and a send with an unclear outcome is never retried on its own.",
    status: AVAILABLE,
  },
  {
    key: "book",
    title: "Book & sync",
    body: "Meetings are checked against availability before booking, and the CRM record is created or updated without touching unmapped fields.",
    status: AVAILABLE,
  },
  {
    key: "track",
    title: "Track",
    body: "Every step is recorded: stage moves, runs with their durations, AI usage with estimated cost, and an audit log of who did what.",
    status: AVAILABLE,
  },
];

export type IntegrationKey = "gmail" | "hubspot" | "calendar" | "n8n";

export const INTEGRATIONS: readonly {
  key: IntegrationKey;
  name: string;
  role: string;
  body: string;
  status: BuildStatus;
}[] = [
  {
    key: "gmail",
    name: "Gmail",
    role: "Email delivery",
    body: "Approved drafts send through Gmail when a deployment opts in, only to allow-listed recipient domains. Leads can also be read from one dedicated Gmail label (read-only).",
    status: AVAILABLE,
  },
  {
    key: "hubspot",
    name: "HubSpot",
    role: "CRM sync",
    body: "Contacts are found by email, then created or updated with a fixed set of fields and linked to their company by domain. Every other HubSpot property is left alone. Simulated until a HubSpot token is configured.",
    status: AVAILABLE,
  },
  {
    key: "calendar",
    name: "Google Calendar",
    role: "Scheduling",
    body: "A person picks a free slot and confirms it. The database rejects double bookings even when two people book at once, the calendar is checked again right before the event is created, and an unclear result waits for a person instead of being retried. Simulated until Google Calendar is enabled.",
    status: AVAILABLE,
  },
  {
    key: "n8n",
    name: "n8n",
    role: "Workflow automation",
    body: "Lead intake, qualification and email workflows ship as importable n8n definitions, called through signed webhooks with replay protection. The app shows each workflow's diagram and runs.",
    status: AVAILABLE,
  },
];

export const INTEGRATIONS_NOTE =
  "Every integration has a live and a simulated adapter behind one interface. Demo workspaces always use the simulated one and say so on screen; a simulated send is never shown as sent.";

export const BENEFITS = [
  {
    key: "speed",
    title: "Reply while interest is fresh",
    body: "Qualification and a first draft are ready shortly after a lead arrives, not after a manual review queue.",
  },
  {
    key: "consistency",
    title: "One standard for every lead",
    body: "The same five categories and thresholds apply to every lead, with the evidence written down.",
  },
  {
    key: "control",
    title: "People stay in charge",
    body: "The AI drafts and recommends. Sending, booking and overriding a score are human decisions, and overrides need a reason.",
  },
  {
    key: "visibility",
    title: "The whole funnel in one place",
    body: "Leads, assessments, emails, meetings, pipeline and runs share one workspace, so context never has to be copied between tools.",
  },
] as const;

export const FAQ = [
  {
    q: "Is LeadPilot AI a real product?",
    a: "It is a self-initiated portfolio project that shows how an AI sales workspace can be built with real authentication, a real database and tested workflows. It has no customers, and it isn't offered as a paid service.",
  },
  {
    q: "What happens in the live demo?",
    a: "You get a private workspace with fictional leads and companies. You can change anything and reset it at any time. It is deleted automatically after a few hours, and no email is ever sent from it.",
  },
  {
    q: "Does the AI send emails or book meetings on its own?",
    a: "No. The AI writes drafts and recommends next steps. A person approves every email, and a draft that changes after approval has to be approved again.",
  },
  {
    q: "How is the lead score calculated?",
    a: "The model scores five categories (profile fit, purchase intent, business need, budget alignment and decision authority) and cites evidence for each. The app adds them up and applies the thresholds: 80 and above is Hot, 60 to 79 is Warm. Low-confidence results are flagged for a person to review.",
  },
  {
    q: "Which AI model does it use?",
    a: "Claude, through the Anthropic API, when an API key is configured. Without one, and always in the demo, it uses labeled sample outputs. Every call is recorded with its model, prompt version and estimated cost.",
  },
  {
    q: "How is workspace data kept separate?",
    a: "Every table carries a workspace id and is protected by row-level security in Postgres, and every action checks your role in that workspace. Tests try to read and write across workspaces and expect to fail.",
  },
] as const;

export const FINAL_CTA = {
  title: "See it with your own eyes.",
  copy: "Open a private demo workspace with fictional leads. No account, no email address, and nothing is sent for real.",
} as const;
