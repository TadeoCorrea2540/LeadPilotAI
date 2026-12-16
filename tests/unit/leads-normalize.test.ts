import { describe, expect, it } from "vitest";
import { findDuplicate, type DedupeCandidate } from "@/lib/leads/dedupe";
import {
  companyDomainFor,
  emailDomain,
  normalizeDomain,
  normalizeEmail,
  normalizeName,
  normalizeText,
} from "@/lib/leads/normalize";
import { leadInputSchema } from "@/lib/validation/lead";
import { recordId } from "@/lib/validation/ids";

describe("normalize", () => {
  it("emails: trimmed and lowercased", () => {
    expect(normalizeEmail("  Dana.Reyes@Example.COM ")).toBe("dana.reyes@example.com");
  });

  it("names: whitespace collapsed, casing kept", () => {
    expect(normalizeName("  María   José  de la Cruz ")).toBe("María José de la Cruz");
    expect(normalizeName("mcDONALD")).toBe("mcDONALD");
  });

  it("free text: empty becomes null, blank lines collapsed", () => {
    expect(normalizeText("   ")).toBeNull();
    expect(normalizeText(undefined)).toBeNull();
    expect(normalizeText("a\r\n\r\n\r\n\r\nb")).toBe("a\n\nb");
  });

  it.each([
    ["https://www.Acme.example/pricing?x=1", "acme.example"],
    ["http://user:pw@acme.example:8080", "acme.example"],
    ["acme.example.", "acme.example"],
    ["WWW.ACME.EXAMPLE", "acme.example"],
    ["sub.acme.co.uk/path#frag", "sub.acme.co.uk"],
    ["localhost", null],
    ["not a domain", null],
    ["-bad.example", null],
    ["", null],
  ])("domain %s → %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it("company domain: website first, then email unless a personal mailbox", () => {
    expect(
      companyDomainFor("dana@northwind.example", "https://www.northwind-freight.example"),
    ).toBe("northwind-freight.example");
    expect(companyDomainFor("dana@northwind.example")).toBe("northwind.example");
    expect(companyDomainFor("dana@gmail.com")).toBeNull();
    expect(companyDomainFor("dana@Outlook.com", "")).toBeNull();
    expect(emailDomain("no-at-sign")).toBeNull();
  });
});

describe("leadInputSchema", () => {
  it("normalizes and derives the company domain", () => {
    const out = leadInputSchema.parse({
      fullName: "  Dana   Reyes ",
      email: " Dana@Northwind.Example ",
      jobTitle: "",
      message: "  Hello  ",
      urgency: "high",
    });
    expect(out).toMatchObject({
      fullName: "Dana Reyes",
      email: "dana@northwind.example",
      jobTitle: null,
      message: "Hello",
      urgency: "high",
      companyDomain: "northwind.example",
    });
  });

  it("rejects missing names, invalid emails and unknown urgency", () => {
    const r = leadInputSchema.safeParse({ fullName: "  ", email: "nope", urgency: "yesterday" });
    expect(r.success).toBe(false);
    const fields = r.error!.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["fullName", "email", "urgency"]));
  });

  it("defaults urgency to unknown", () => {
    expect(leadInputSchema.parse({ fullName: "A", email: "a@b.example" }).urgency).toBe("unknown");
  });
});

describe("recordId", () => {
  it("accepts Postgres uuids that are not RFC-versioned (demo_remap ids)", () => {
    expect(recordId.safeParse("3539632b-c54a-30f7-fd0b-b535824b3211").success).toBe(true);
    expect(recordId.safeParse("4c3c81f1-0ea8-4eec-8079-cdc489c2467e").success).toBe(true);
    expect(recordId.safeParse("not-a-uuid").success).toBe(false);
    expect(recordId.safeParse("4c3c81f1-0ea8-4eec-8079-cdc489c2467e' or 1=1").success).toBe(false);
  });
});

describe("findDuplicate", () => {
  const candidates: DedupeCandidate[] = [
    {
      id: "a",
      email: "Dana@Northwind.example",
      companyDomain: "northwind.example",
      source: "manual",
      externalSourceId: null,
    },
    {
      id: "b",
      email: "lee@northwind.example",
      companyDomain: "northwind.example",
      source: "webhook",
      externalSourceId: "ext-9",
    },
  ];

  it("matches by external id first, then by normalized email", () => {
    expect(
      findDuplicate(
        {
          email: "other@x.example",
          companyDomain: null,
          source: "webhook",
          externalSourceId: "ext-9",
        },
        candidates,
      ),
    ).toEqual({ kind: "duplicate", reason: "external_id", leadId: "b" });
    expect(
      findDuplicate(
        { email: " dana@northwind.EXAMPLE", companyDomain: null, source: "manual" },
        candidates,
      ),
    ).toEqual({
      kind: "duplicate",
      reason: "email",
      leadId: "a",
    });
  });

  it("an external id only matches within the same source", () => {
    expect(
      findDuplicate(
        { email: "x@y.example", companyDomain: null, source: "form", externalSourceId: "ext-9" },
        candidates,
      ),
    ).toEqual({ kind: "none" });
  });

  it("same company is informational, not a duplicate", () => {
    expect(
      findDuplicate(
        { email: "new@northwind.example", companyDomain: "northwind.example", source: "manual" },
        candidates,
      ),
    ).toEqual({ kind: "same_company", leadIds: ["a", "b"] });
  });
});
