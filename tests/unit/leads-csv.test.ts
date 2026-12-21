import { describe, expect, it } from "vitest";
import { parseCsv, parseLeadsCsv } from "@/lib/leads/csv";
import { CSV_MAX_ROWS } from "@/lib/leads/csv-fields";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, embedded separators and newlines, CRLF and a BOM", () => {
    const text =
      '\uFEFFname,note\r\n"Reyes, Dana","She said ""hi""\nthen left"\r\nBo,plain\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["name", "note"],
      ["Reyes, Dana", 'She said "hi"\nthen left'],
      ["Bo", "plain"],
    ]);
  });

  it("detects semicolon and tab delimiters from the header", () => {
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("parseLeadsCsv", () => {
  it("maps header aliases and validates each row like the manual form", () => {
    const r = parseLeadsCsv(
      [
        "First Name,Last Name,E-mail,Organization,Domain,Title,Priority,Favorite color",
        "Dana,Reyes,DANA@Northwind.example,Northwind,https://www.northwind.example/about,VP Sales,High,blue",
        "Bo,,not-an-email,,,,,",
        "Cy,Ng,cy@ng.example,,,,someday,",
        ",,,,,,,",
        "Dana,R,dana@northwind.example,,,,,",
      ].join("\n"),
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.columns).toEqual([
      "firstName",
      "lastName",
      "email",
      "companyName",
      "website",
      "jobTitle",
      "urgency",
    ]);
    expect(r.ignoredColumns).toEqual(["Favorite color"]);
    expect(r.rows.map((row) => [row.line, row.status])).toEqual([
      [2, "valid"],
      [3, "invalid"],
      [4, "invalid"],
      [6, "duplicate_in_file"],
    ]);
    expect(r.rows[0]!.lead).toMatchObject({
      full_name: "Dana Reyes",
      email: "dana@northwind.example",
      company_name: "Northwind",
      company_domain: "northwind.example",
      job_title: "VP Sales",
      urgency: "high",
    });
    expect(r.rows[1]!.errors).toContain("Enter a valid email address.");
    expect(r.rows[2]!.errors).toEqual(["Urgency must be low, medium, high or unknown."]);
  });

  it("needs email and name columns, and at least one row", () => {
    expect(parseLeadsCsv("Name,Company\nDana,X")).toEqual({
      ok: false,
      error: "Add an Email column to the header row.",
    });
    expect(parseLeadsCsv("Email,Company\nd@x.example,X")).toMatchObject({ ok: false });
    expect(parseLeadsCsv("Name,Email\n")).toMatchObject({ ok: false });
  });

  it("enforces the row and size limits", () => {
    const rows = Array.from({ length: CSV_MAX_ROWS + 1 }, (_, i) => `P${i},p${i}@x.example`);
    expect(parseLeadsCsv(["Name,Email", ...rows].join("\n"))).toMatchObject({ ok: false });
    expect(parseLeadsCsv(`Name,Email\nA,a@x.example,${"x".repeat(600 * 1024)}`)).toMatchObject({
      ok: false,
    });
  });

  it("never treats a formula-looking cell as anything but text", () => {
    const r = parseLeadsCsv('Name,Email,Company\nEve,eve@x.example,"=HYPERLINK(""http://evil"")"');
    if (!r.ok) throw new Error(r.error);
    expect(r.rows[0]!.lead!.company_name).toBe('=HYPERLINK("http://evil")');
  });
});
