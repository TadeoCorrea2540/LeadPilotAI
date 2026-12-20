import { leadInputSchema, URGENCIES } from "@/lib/validation/lead";

/** Upload limits: a CSV import is for a list, not a database migration. */
export const CSV_MAX_BYTES = 512 * 1024;
export const CSV_MAX_ROWS = 500;

export type LeadField =
  | "fullName"
  | "firstName"
  | "lastName"
  | "email"
  | "companyName"
  | "website"
  | "jobTitle"
  | "phone"
  | "message"
  | "budget"
  | "urgency";

/** Accepted header names (compared lowercased, without spaces, dashes or underscores). */
const ALIASES: Record<LeadField, string[]> = {
  fullName: ["fullname", "name", "contactname", "contact", "leadname"],
  firstName: ["firstname", "givenname", "first"],
  lastName: ["lastname", "surname", "familyname", "last"],
  email: ["email", "emailaddress", "mail", "workemail"],
  companyName: ["company", "companyname", "organization", "organisation", "account"],
  website: ["website", "domain", "url", "companywebsite", "companydomain", "web"],
  jobTitle: ["jobtitle", "title", "role", "position"],
  phone: ["phone", "phonenumber", "mobile", "telephone", "tel"],
  message: ["message", "notes", "note", "comments", "comment", "inquiry"],
  budget: ["budget"],
  urgency: ["urgency", "priority", "timeline"],
};

const keyOf = (header: string) => header.toLowerCase().replace(/[\s_\-.]/g, "");

export const FIELD_LABELS: Record<LeadField, string> = {
  fullName: "Name",
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  companyName: "Company",
  website: "Website",
  jobTitle: "Job title",
  phone: "Phone",
  message: "Message",
  budget: "Budget",
  urgency: "Urgency",
};

/**
 * RFC 4180 parser: quoted fields with "" escapes, separators and newlines
 * inside quotes, CRLF or LF. The delimiter (comma, semicolon or tab) is taken
 * from the header line. Fully blank lines are dropped; each record keeps the
 * file line it starts on.
 */
export function parseCsvRecords(text: string): { line: number; cells: string[] }[] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delimiter = [",", ";", "\t"]
    .map((d) => ({ d, n: firstLine.split(d).length }))
    .sort((a, b) => b.n - a.n)[0]!.d;

  const records: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      records.push({ line: start, cells: row });
      row = [];
      field = "";
      line++;
      start = line;
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    records.push({ line: start, cells: row });
  }
  return records.filter((r) => r.cells.some((v) => v.trim() !== ""));
}

export const parseCsv = (text: string): string[][] => parseCsvRecords(text).map((r) => r.cells);

export type CsvLead = {
  full_name: string;
  email: string;
  company_name: string | null;
  company_domain: string | null;
  job_title: string | null;
  phone: string | null;
  message: string | null;
  budget: string | null;
  urgency: (typeof URGENCIES)[number];
};

export type CsvRow = {
  /** 1-based line in the file, header = 1. */
  line: number;
  status: "valid" | "invalid" | "duplicate_in_file";
  /** Name and email as written (for display), even when invalid. */
  name: string;
  email: string;
  company: string;
  errors: string[];
  lead: CsvLead | null;
};

export type CsvParseResult =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Recognized columns, in file order; unrecognized headers are listed separately. */
      columns: LeadField[];
      ignoredColumns: string[];
      rows: CsvRow[];
    };

/** Parses and validates a CSV of leads row by row, with the same rules as the manual form. */
export function parseLeadsCsv(text: string): CsvParseResult {
  if (new TextEncoder().encode(text).length > CSV_MAX_BYTES)
    return { ok: false, error: `The file is larger than ${CSV_MAX_BYTES / 1024} KB.` };
  const table = parseCsvRecords(text);
  if (table.length < 2) return { ok: false, error: "The file has no rows below the header." };
  if (table.length - 1 > CSV_MAX_ROWS)
    return { ok: false, error: `Import at most ${CSV_MAX_ROWS} rows at a time.` };

  const header = table[0]!.cells.map((h) => h.trim());
  const index = new Map<LeadField, number>();
  const ignoredColumns: string[] = [];
  header.forEach((h, i) => {
    const field = (Object.keys(ALIASES) as LeadField[]).find((f) => ALIASES[f].includes(keyOf(h)));
    if (field && !index.has(field)) index.set(field, i);
    else if (h) ignoredColumns.push(h);
  });
  if (!index.has("email")) return { ok: false, error: "Add an Email column to the header row." };
  if (!index.has("fullName") && !index.has("firstName"))
    return { ok: false, error: "Add a Name (or First name) column to the header row." };

  const seen = new Set<string>();
  const rows = table.slice(1).map(({ line, cells }): CsvRow => {
    const get = (f: LeadField) => {
      const at = index.get(f);
      return at === undefined ? "" : (cells[at] ?? "").trim();
    };
    const fullName =
      get("fullName") || [get("firstName"), get("lastName")].filter(Boolean).join(" ");
    const urgencyRaw = get("urgency").toLowerCase();
    const errors: string[] = [];
    if (urgencyRaw && !(URGENCIES as readonly string[]).includes(urgencyRaw))
      errors.push("Urgency must be low, medium, high or unknown.");

    const parsed = leadInputSchema.safeParse({
      fullName,
      email: get("email"),
      companyName: get("companyName") || undefined,
      website: get("website") || undefined,
      jobTitle: get("jobTitle") || undefined,
      phone: get("phone") || undefined,
      message: get("message") || undefined,
      budget: get("budget") || undefined,
      urgency: urgencyRaw && errors.length === 0 ? urgencyRaw : "unknown",
    });
    if (!parsed.success) errors.push(...new Set(parsed.error.issues.map((e) => e.message)));

    const base = { line, name: fullName, email: get("email"), company: get("companyName") };
    if (errors.length || !parsed.success) return { ...base, status: "invalid", errors, lead: null };
    const v = parsed.data;
    const lead: CsvLead = {
      full_name: v.fullName,
      email: v.email,
      company_name: v.companyName ?? null,
      company_domain: v.companyDomain,
      job_title: v.jobTitle ?? null,
      phone: v.phone ?? null,
      message: v.message ?? null,
      budget: v.budget ?? null,
      urgency: v.urgency,
    };
    if (seen.has(v.email))
      return {
        ...base,
        status: "duplicate_in_file",
        errors: ["Same email as an earlier row."],
        lead,
      };
    seen.add(v.email);
    return { ...base, status: "valid", errors: [], lead };
  });

  return {
    ok: true,
    columns: [...index.entries()].sort((a, b) => a[1] - b[1]).map(([f]) => f),
    ignoredColumns,
    rows,
  };
}
