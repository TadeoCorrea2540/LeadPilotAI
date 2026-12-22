import { ICP_LIMITS } from "@/lib/leads/icp";
import { idealCustomerInput, idealCustomerSchema } from "@/lib/validation/icp";
import { describe, expect, it } from "vitest";
import { leadFormEmbedCode, leadFormUrl } from "@/lib/lead-forms/embed";
import { LEAD_FORM_FIELD_META, LEAD_FORM_FIELDS } from "@/lib/lead-forms/fields";
import {
  issueLeadFormToken,
  LEAD_FORM_MAX_AGE_SECONDS,
  verifyLeadFormToken,
} from "@/lib/lead-forms/token";
import { leadFormSettingsInput, leadFormSettingsSchema } from "@/lib/validation/lead-form";

const SECRET = "s".repeat(64);
const KEY = "0123456789abcdef0123456789abcdef";
const T0 = Date.UTC(2026, 11, 21, 12, 0, 0);

describe("hosted lead form token", () => {
  it("accepts the page's token once a person could have filled the form", () => {
    const token = issueLeadFormToken(SECRET, KEY, T0);
    const check = verifyLeadFormToken(SECRET, KEY, token, T0 + 5_000);
    expect(check).toMatchObject({ ok: true, issued: T0 / 1000 });
    if (check.ok) expect(check.nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("gives every page view its own nonce (the idempotency key)", () => {
    const a = issueLeadFormToken(SECRET, KEY, T0);
    const b = issueLeadFormToken(SECRET, KEY, T0);
    expect(a).not.toBe(b);
  });

  it("refuses instant posts, old pages, other forms, other servers and edits", () => {
    const token = issueLeadFormToken(SECRET, KEY, T0);
    expect(verifyLeadFormToken(SECRET, KEY, token, T0 + 500)).toEqual({
      ok: false,
      reason: "too_fast",
    });
    expect(
      verifyLeadFormToken(SECRET, KEY, token, T0 + (LEAD_FORM_MAX_AGE_SECONDS + 1) * 1000),
    ).toEqual({ ok: false, reason: "expired" });
    const other = "f".repeat(32);
    expect(verifyLeadFormToken(SECRET, other, token, T0 + 5_000).ok).toBe(false);
    expect(verifyLeadFormToken("x".repeat(64), KEY, token, T0 + 5_000).ok).toBe(false);
    const [v, issued, nonce, mac] = token.split(".");
    const older = `${v}.${Number(issued) - 60}.${nonce}.${mac}`;
    expect(verifyLeadFormToken(SECRET, KEY, older, T0 + 5_000)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(verifyLeadFormToken(SECRET, KEY, "", T0).ok).toBe(false);
    expect(verifyLeadFormToken(SECRET, KEY, "v1.1.2.3", T0).ok).toBe(false);
  });
});

describe("embed code", () => {
  it("frames the form page and loads the sizing script from this site", () => {
    const code = leadFormEmbedCode("https://app.example/", KEY, "Contact us");
    expect(leadFormUrl("https://app.example/", KEY)).toBe(`https://app.example/forms/${KEY}`);
    expect(code).toContain(`<iframe src="https://app.example/forms/${KEY}?embed=1"`);
    expect(code).toContain('<script src="https://app.example/embed/lead-form.js" async></script>');
    expect(code).not.toContain("color-scheme:dark");
    expect(leadFormEmbedCode("https://app.example", KEY, "Contact", "dark")).toContain(
      "color-scheme:dark",
    );
  });

  it("escapes the title so it cannot break out of the attribute", () => {
    const code = leadFormEmbedCode("https://app.example", KEY, `Say "hi" <script>&`);
    expect(code).toContain('title="Say &quot;hi&quot; &lt;script&gt;&amp;"');
  });
});

describe("website form settings", () => {
  const formData = (entries: [string, string][]) => {
    const fd = new FormData();
    for (const [k, v] of entries) fd.append(k, v);
    return fd;
  };
  const base: [string, string][] = [
    ["title", "  Contact us "],
    ["intro", ""],
    ["buttonLabel", "Send"],
    ["successMessage", "Thanks!"],
    ["theme", "dark"],
  ];

  it("reads the switch and keeps fields in display order, without repeats", () => {
    const parsed = leadFormSettingsSchema.parse(
      leadFormSettingsInput(
        formData([
          ...base,
          ["enabled", "on"],
          ["fields", "message"],
          ["fields", "job_title"],
          ["fields", "message"],
        ]),
      ),
    );
    expect(parsed).toMatchObject({
      enabled: true,
      title: "Contact us",
      fields: ["job_title", "message"],
      theme: "dark",
    });
    expect(leadFormSettingsSchema.parse(leadFormSettingsInput(formData(base))).enabled).toBe(false);
  });

  it("refuses unknown fields, empty titles and long texts", () => {
    const bad = (entries: [string, string][]) =>
      leadFormSettingsSchema.safeParse(leadFormSettingsInput(formData(entries))).success;
    expect(bad([...base, ["fields", "password"]])).toBe(false);
    expect(bad([...base.filter(([k]) => k !== "title"), ["title", "  "]])).toBe(false);
    expect(bad([...base.filter(([k]) => k !== "intro"), ["intro", "x".repeat(301)]])).toBe(false);
    expect(bad([...base.filter(([k]) => k !== "theme"), ["theme", "neon"]])).toBe(false);
    expect(LEAD_FORM_FIELDS).toHaveLength(7);
  });
});

describe("ideal customer settings", () => {
  const form = (entries: [string, string][]) => {
    const data = new FormData();
    for (const [k, v] of entries) data.append(k, v);
    return idealCustomerSchema.safeParse(idealCustomerInput(data));
  };

  it("splits lists on commas and lines, trims and drops repeats", () => {
    const parsed = form([
      ["industries", " Logistics,dental clinics\nLOGISTICS ,, "],
      ["regions", "Spain"],
      ["companySizes", "51-200"],
      ["companySizes", "1-10"],
      ["notes", "  Uses a CRM  "],
    ]);
    expect(parsed.success && parsed.data).toEqual({
      industries: ["Logistics", "dental clinics"],
      regions: ["Spain"],
      companySizes: ["1-10", "51-200"],
      notes: "Uses a CRM",
    });
  });

  it("accepts an empty profile", () => {
    expect(form([]).success).toBe(true);
  });

  it("refuses unknown sizes, too many items and long notes", () => {
    expect(form([["companySizes", "huge"]]).success).toBe(false);
    const many = Array.from({ length: ICP_LIMITS.items + 1 }, (_, i) => `Sector ${i}`).join(",");
    expect(form([["industries", many]]).success).toBe(false);
    expect(form([["notes", "x".repeat(ICP_LIMITS.notes + 1)]]).success).toBe(false);
  });
});

describe("public form fields", () => {
  it("takes a bare domain for the website: no browser URL check", () => {
    expect(LEAD_FORM_FIELD_META.website.type).toBe("website");
    expect(Object.values(LEAD_FORM_FIELD_META).map((m) => m.type)).not.toContain("url");
  });
});
