import { InboxError, type InboxAdapter, type InboxMessage } from "./types";

/**
 * A fixed, fictional inbox for demo workspaces: inquiries, a newsletter, an
 * auto-reply and one sender who is already a demo lead (a duplicate). Ids are stable, so checking
 * again finds nothing new. All names and domains are invented (.example).
 */
const at = (iso: string) => new Date(iso);

export const SIMULATED_INBOX: readonly InboxMessage[] = [
  {
    id: "sim-gmail-0001",
    threadId: "sim-thread-0001",
    fromEmail: "hannah.okoye@tidewater-logistics.example",
    fromName: "Hannah Okoye",
    subject: "Demo request: routing inbound leads for our sales team",
    receivedAt: at("2026-12-18T14:05:00Z"),
    text: [
      "Hi,",
      "",
      "We run freight brokerage for mid-size retailers and get about 300 inbound inquiries a month through our site and a shared inbox. Half of them wait more than a day for a first reply.",
      "",
      "Could we see a demo this month? Our budget is around $2,000/month for the right tool.",
      "",
      "— Hannah Okoye, Head of Sales Operations, Tidewater Logistics",
      "+1 555 0142",
    ].join("\n"),
  },
  {
    id: "sim-gmail-0002",
    threadId: "sim-thread-0002",
    fromEmail: "news@saas-weekly.example",
    fromName: "SaaS Weekly",
    subject: "This week in SaaS: pricing pages that convert",
    receivedAt: at("2026-12-18T09:00:00Z"),
    text: "Five pricing pages we liked this week, and what they have in common.\n\nYou are receiving this because you subscribed. Unsubscribe at any time.",
  },
  {
    id: "sim-gmail-0003",
    threadId: "sim-thread-0003",
    fromEmail: "jonas.becker@brightfield-dental.example",
    fromName: "Jonas Becker",
    subject: "Question about pricing for 4 clinics",
    receivedAt: at("2026-12-17T16:30:00Z"),
    text: [
      "Hello,",
      "",
      "We have four dental clinics and our front desk loses track of new patient inquiries from the website. Do you support several locations in one workspace? We'd like to start next quarter.",
      "",
      "— Jonas Becker, Practice Manager, Brightfield Dental",
    ].join("\n"),
  },
  {
    id: "sim-gmail-0004",
    threadId: "sim-thread-0004",
    fromEmail: "samir.okafor@cobaltledger.example",
    fromName: "Samir Okafor",
    subject: "Pricing for a second team",
    receivedAt: at("2026-12-17T11:12:00Z"),
    text: "Hi again, could you send pricing for adding our second sales team?\n\n— Samir Okafor, Head of Revenue, Cobalt Ledger",
  },
  {
    id: "sim-gmail-0005",
    threadId: "sim-thread-0005",
    fromEmail: "priya.n@outlook.example",
    fromName: "Priya Natarajan",
    subject: "Automatic reply: Out of office",
    receivedAt: at("2026-12-16T08:45:00Z"),
    text: "I am out of the office until January 4 with limited access to email. For urgent matters, contact the front desk.",
  },
  {
    id: "sim-gmail-0006",
    threadId: "sim-thread-0006",
    fromEmail: "leo@marchetti-creative.example",
    fromName: "Leo Marchetti",
    subject: "Small agency looking for lead follow-up help",
    receivedAt: at("2026-12-16T19:20:00Z"),
    text: [
      "Hi there,",
      "",
      "I run a three-person marketing agency and we keep forgetting to follow up with prospects. Is this something a small team can use? We need something ASAP before our January campaign.",
      "",
      "— Leo Marchetti, Founder, Marchetti Creative",
    ].join("\n"),
  },
];

export const simulatedInbox: InboxAdapter = {
  name: "simulated",
  simulated: true,
  label: "LeadPilot (sample inbox)",
  async listMessages(max) {
    return SIMULATED_INBOX.slice(0, max).map((m) => ({ id: m.id, threadId: m.threadId }));
  },
  async getMessage(id) {
    const message = SIMULATED_INBOX.find((m) => m.id === id);
    if (!message) throw new InboxError("not_found", "That sample message doesn't exist.");
    return message;
  },
};
