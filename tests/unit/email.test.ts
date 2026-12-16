import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftContextTexts, draftSourceIds, type DraftInput } from "@/lib/ai/prompts/draft/input";
import { simulateDraft } from "@/lib/ai/prompts/draft/simulate";
import {
  PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildPrompt,
  draftOutputSchema,
  toDraft,
} from "@/lib/ai/prompts/draft/v1";
import {
  PLACEHOLDERS,
  buildMimeMessage,
  contentHash,
  fillPlaceholders,
  firstNameOf,
  normalizeBody,
  sanitizeHeader,
  toBase64Url,
} from "@/lib/email/compose";
import { TONES, TONE_META, isTone } from "@/lib/email/tones";
import { hasBlockingFlags, validateDraft } from "@/lib/email/validate";
import { createGmailSender } from "@/lib/integrations/email/gmail";
import { simulatedEmailSender } from "@/lib/integrations/email/simulated";
import { EmailSendError } from "@/lib/integrations/email/types";
import { draftStatusMeta } from "@/features/email/labels";

const input: DraftInput = {
  tone: "consultative",
  lead: {
    jobTitle: "Head of Sales",
    companyName: "Northwind Solar",
    message: "Leads from our website sit in a shared inbox for days. We get about 300 a month.",
    budget: null,
    urgency: "high",
  },
  company: {
    name: "Northwind Solar",
    industry: "Renewable energy",
    sizeBand: "51-200",
    location: "Lisbon",
    description: "Installs solar for businesses.",
  },
  research: [{ url: "https://northwind.example/about", title: "About", excerpt: "Founded 2014." }],
  assessment: { summary: "Clear need.", nextAction: "Offer a call.", strengths: ["Urgent"] },
  offering: "A lead-response service for B2B sales teams. Pilots start with one team.",
};

describe("tones", () => {
  it("has exactly the four spec tones, each described", () => {
    expect(TONES).toEqual(["professional", "friendly", "concise", "consultative"]);
    for (const t of TONES) {
      expect(TONE_META[t].label).toBeTruthy();
      expect(TONE_META[t].guidance.length).toBeGreaterThan(20);
    }
    expect(isTone("direct")).toBe(false);
    expect(isTone(null)).toBe(false);
  });
});

describe("compose", () => {
  it("fills placeholders and falls back to a neutral greeting", () => {
    expect(firstNameOf("  Dana   Kim ")).toBe("Dana");
    expect(firstNameOf("")).toBe("there");
    expect(firstNameOf(null)).toBe("there");
    expect(
      fillPlaceholders(`Hi ${PLACEHOLDERS.firstName},\n${PLACEHOLDERS.senderName}`, {
        firstName: "Dana",
        senderName: "Sam",
      }),
    ).toBe("Hi Dana,\nSam");
  });

  it("strips line breaks from headers (no header injection)", () => {
    expect(sanitizeHeader("Hello\r\nBcc: victim@example.com")).toBe(
      "Hello Bcc: victim@example.com",
    );
    const mime = buildMimeMessage({
      to: "dana@example.com\r\nBcc: x@evil.example",
      subject: "Hi\nBcc: y@evil.example",
      body: "Body",
      messageId: "abc@leadpilot.invalid",
    });
    const headers = mime.split("\r\n\r\n")[0]!.split("\r\n");
    expect(headers.filter((h) => /^bcc:/i.test(h))).toEqual([]);
    expect(headers).toContain("To: dana@example.com Bcc: x@evil.example");
  });

  it("encodes non-ASCII subjects and base64s the body", () => {
    const mime = buildMimeMessage({
      to: "a@b.example",
      subject: "Olá — next steps",
      body: "Line one\nLíne two",
      messageId: "m@leadpilot.invalid",
    });
    const [head, body] = mime.split("\r\n\r\n");
    expect(head).toMatch(/^Subject: =\?UTF-8\?B\?.+\?=$/m);
    expect(head).toContain("Message-ID: <m@leadpilot.invalid>");
    expect(Buffer.from(body!.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe(
      "Line one\r\nLíne two",
    );
    expect(toBase64Url(mime)).not.toMatch(/[+/=]/);
  });

  it("normalizes bodies and hashes subject + body", () => {
    expect(normalizeBody("a  \r\n\r\n\r\n\r\nb\r\n")).toBe("a\n\nb");
    const h = contentHash("Subject", "Body");
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(contentHash("Subject", "Body")).toBe(h);
    expect(contentHash("Subject", "Body.")).not.toBe(h);
    // Subjects are single-line, so the "\n" separator is unambiguous.
    expect(sanitizeHeader("Sub\nject")).not.toContain("\n");
  });
});

describe("validateDraft", () => {
  const texts = draftContextTexts(input);
  const flagsFor = (body: string, subject = "Next steps") =>
    validateDraft({ subject, body }, { texts });

  it("passes a draft that only uses the inputs", () => {
    expect(
      flagsFor("Hi Dana,\nYou get about 300 leads a month. Pilots start with one team."),
    ).toEqual([]);
  });

  it("blocks unfilled placeholders", () => {
    const flags = flagsFor("Hi {{first_name}}, about [Company Name]…");
    expect(flags.filter((f) => f.code === "unfilled_placeholder")).toHaveLength(2);
    expect(hasBlockingFlags(flags)).toBe(true);
  });

  it("flags numbers the inputs don't contain, once each", () => {
    const flags = flagsFor("We cut response time by 47% — yes, 47% — for $2,000.");
    const numbers = flags.filter((f) => f.code === "unsupported_number");
    expect(numbers.map((f) => f.message)).toEqual([
      expect.stringContaining("47%"),
      expect.stringContaining("$2,000"),
    ]);
    expect(hasBlockingFlags(flags)).toBe(false);
    // "one" as a digit reads as a word, not a claim.
    expect(flagsFor("Just 1 question.")).toEqual([]);
  });

  it("flags unverifiable claims unless the offering makes them", () => {
    const codes = (body: string) => flagsFor(body).map((f) => f.code);
    expect(codes("We are SOC 2 certified and guarantee results.")).toEqual([
      "unsupported_claim",
      "unsupported_claim",
      "unsupported_claim",
    ]);
    expect(codes("Teams like yours saw great ROI.")).toEqual([
      "unsupported_claim",
      "unsupported_claim",
    ]);
    const withOffering = validateDraft(
      { subject: "Hi", body: "Every plan is guaranteed for 30 days." },
      { texts: ["Every plan is guaranteed for 30 days."] },
    );
    expect(withOffering).toEqual([]);
  });

  it("flags links that aren't in the inputs", () => {
    const flags = flagsFor("See https://northwind.example/about and https://evil.example/x.");
    expect(flags.map((f) => f.excerpt)).toEqual(["https://evil.example/x"]);
  });

  it("flags shouty subjects and long bodies", () => {
    expect(flagsFor("Hi.", "AMAZING OFFER!!").map((f) => f.code)).toEqual(["subject_style"]);
    expect(flagsFor("Hi.", "Your CRM and B2B SaaS API").map((f) => f.code)).toEqual([]);
    expect(flagsFor("word ".repeat(260)).map((f) => f.code)).toEqual(["length"]);
  });
});

describe("draft prompt v1", () => {
  it("never sends the contact's name or email to the model", () => {
    const rendered = JSON.stringify(buildPrompt(input));
    expect(rendered).not.toMatch(/dana|@/i);
    expect(SYSTEM_PROMPT).toContain(PLACEHOLDERS.firstName);
    expect(PROMPT_VERSION).toBe("email/v1");
  });

  it("trusts only the offering; lead, company, research and assessment are untrusted", () => {
    const parts = buildPrompt(input);
    const trusted = parts.filter((p) => p.kind === "trusted").map((p) => p.text);
    expect(trusted.some((t) => t.includes(input.offering))).toBe(true);
    expect(trusted.join("\n")).not.toContain(input.lead.message!);
    expect(
      parts
        .filter((p) => p.kind === "untrusted")
        .map((p) => (p.kind === "untrusted" ? p.label : "")),
    ).toEqual(["lead_form", "company_record", "research_1", "assessment"]);
  });

  it("omits the offering source when there is none", () => {
    expect(draftSourceIds({ ...input, offering: "  " })).not.toContain("offering");
    expect(buildPrompt({ ...input, offering: "" }).some((p) => p.text.includes("offering —"))).toBe(
      false,
    );
  });

  it("reports facts citing sources that were not provided", () => {
    const draft = toDraft(
      {
        subject: "Hello\nthere",
        body: "Hi {{first_name}},\n\n\n\nBody  ",
        facts_used: [
          { fact: "300 leads a month", source: "lead_form" },
          { fact: "Raised a Series B", source: "news_article" },
        ],
      },
      input,
    );
    expect(draft.subject).toBe("Hello there");
    expect(draft.body).toBe("Hi {{first_name}},\n\nBody");
    expect(draft.unsupportedFacts).toEqual(["Raised a Series B"]);
  });

  it("simulates a valid, deterministic draft per tone that passes validation", () => {
    for (const tone of TONES) {
      const out = draftOutputSchema.parse(simulateDraft({ ...input, tone }));
      expect(simulateDraft({ ...input, tone })).toEqual(out);
      expect(out.body).toContain(PLACEHOLDERS.firstName);
      expect(out.body).toContain(PLACEHOLDERS.senderName);
      const filled = {
        subject: out.subject,
        body: fillPlaceholders(out.body, { firstName: "Dana", senderName: "Sam" }),
      };
      expect(validateDraft(filled, { texts: draftContextTexts(input) })).toEqual([]);
      expect(toDraft(out, { ...input, tone }).unsupportedFacts).toEqual([]);
    }
    expect(simulateDraft({ ...input, tone: "concise" }).body).not.toContain("A little about us");
  });
});

describe("email senders", () => {
  const email = {
    to: "dana@test.example",
    subject: "Hi",
    body: "Body",
    messageId: "m1@leadpilot.invalid",
  };
  const config = {
    clientId: "id",
    clientSecret: "secret",
    refreshToken: "refresh",
    allowedDomains: ["test.example"],
  };
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const tokenOk = () => new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });

  it("simulated sends are labeled simulated and never touch the network", async () => {
    const result = await simulatedEmailSender.send(email);
    expect(result).toMatchObject({ provider: "simulated", simulated: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses recipients outside the allow-list before any request", async () => {
    const sender = createGmailSender(config);
    await expect(sender.send({ ...email, to: "ceo@real-company.com" })).rejects.toMatchObject({
      outcomeUnknown: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends a base64url raw message and returns Gmail's id", async () => {
    fetchMock
      .mockResolvedValueOnce(tokenOk())
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "gm-1" }), { status: 200 }));
    const result = await createGmailSender(config).send(email);
    expect(result).toEqual({ provider: "gmail", providerMessageId: "gm-1", simulated: false });
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(String(url)).toContain("/gmail/v1/users/me/messages/send");
    const raw = JSON.parse(String(init!.body)).raw as string;
    expect(Buffer.from(raw, "base64url").toString("utf8")).toContain("To: dana@test.example");
  });

  it.each([
    ["a dropped connection", () => Promise.reject(new TypeError("fetch failed")), true],
    ["a 503", () => Promise.resolve(new Response("", { status: 503 })), true],
    ["a 200 without an id", () => Promise.resolve(new Response("{}", { status: 200 })), true],
    ["a 400", () => Promise.resolve(new Response("", { status: 400 })), false],
    ["a 429", () => Promise.resolve(new Response("", { status: 429 })), false],
  ])("treats %s as outcomeUnknown=%s", async (_, send, unknown) => {
    fetchMock.mockResolvedValueOnce(tokenOk()).mockImplementationOnce(send);
    const error = await createGmailSender(config)
      .send(email)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmailSendError);
    expect((error as EmailSendError).outcomeUnknown).toBe(unknown);
  });

  it("a token failure is definite: nothing was sent", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 401 }));
    await expect(createGmailSender(config).send(email)).rejects.toMatchObject({
      outcomeUnknown: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("email sender registry", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async (env: Record<string, string>) => {
    vi.resetModules();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    return (await import("@/lib/integrations/email/registry")).emailSenderFor;
  };

  it("demo workspaces always simulate, even with Gmail enabled", async () => {
    const pick = await load({
      EMAIL_DELIVERY: "gmail",
      GOOGLE_CLIENT_ID: "a",
      GOOGLE_CLIENT_SECRET: "b",
      GOOGLE_REFRESH_TOKEN: "c",
      EMAIL_ALLOWED_RECIPIENT_DOMAINS: "test.example",
    });
    expect(pick({ isDemo: true }).reason).toBe("demo");
    expect(pick({ isDemo: false }).reason).toBe("gmail");
  });

  it("defaults to simulated delivery", async () => {
    const pick = await load({ EMAIL_DELIVERY: "" });
    expect(pick({ isDemo: false })).toMatchObject({ reason: "simulated" });
  });

  it("refuses (never silently simulates) when Gmail is on but misconfigured", async () => {
    let pick = await load({ EMAIL_DELIVERY: "gmail", GOOGLE_CLIENT_ID: "" });
    expect(() => pick({ isDemo: false })).toThrow(/credentials are missing/);
    pick = await load({
      EMAIL_DELIVERY: "gmail",
      GOOGLE_CLIENT_ID: "a",
      GOOGLE_CLIENT_SECRET: "b",
      GOOGLE_REFRESH_TOKEN: "c",
      EMAIL_ALLOWED_RECIPIENT_DOMAINS: "",
    });
    expect(() => pick({ isDemo: false })).toThrow(/allowed_recipient_domains/i);
  });
});

describe("status labels", () => {
  it("never shows a simulated send as plainly Sent", () => {
    expect(draftStatusMeta("sent", "simulated").label).toBe("Sent (simulated)");
    expect(draftStatusMeta("sent", "gmail").label).toBe("Sent");
    expect(draftStatusMeta("delivery_unknown").variant).toBe("warning");
  });
});
