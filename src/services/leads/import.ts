import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { parseLeadsCsv, type CsvRow } from "@/lib/leads/csv";
import type { LeadField } from "@/lib/leads/csv-fields";

export type PreviewRow = Omit<CsvRow, "lead" | "status"> & {
  status: CsvRow["status"] | "existing";
};

export type CsvPreview = {
  fileName: string;
  columns: LeadField[];
  ignoredColumns: string[];
  rows: PreviewRow[];
  counts: { total: number; ready: number; invalid: number; duplicates: number };
};

export type CsvImportResult = {
  created: number;
  duplicates: number;
  skipped: number;
  invalid: number;
};

const cleanName = (name: string) => name.replace(/[^\w.\- ]+/g, "").slice(0, 120) || "leads.csv";

function assertCanImport(ctx: Ctx) {
  if (!ctx.can("leads.write")) throw new AppError("forbidden", "Your role can't import leads.");
}

/** Emails among `emails` that already belong to an active lead in the workspace. */
async function existingEmails(ctx: Ctx, emails: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < emails.length; i += 200) {
    const { data, error } = await ctx.supabase
      .from("leads")
      .select("email_normalized")
      .eq("workspace_id", ctx.workspace.id)
      .is("archived_at", null)
      .in("email_normalized", emails.slice(i, i + 200));
    if (error) throw toAppError(error);
    for (const r of data) if (r.email_normalized) found.add(r.email_normalized);
  }
  return found;
}

function parseOrThrow(text: string) {
  const parsed = parseLeadsCsv(text);
  if (!parsed.ok) throw new AppError("invalid_input", parsed.error);
  return parsed;
}

/** Row-by-row check of a CSV, nothing written: what would be created, skipped and why. */
export async function previewCsvImport(
  ctx: Ctx,
  text: string,
  fileName: string,
): Promise<CsvPreview> {
  assertCanImport(ctx);
  const parsed = parseOrThrow(text);
  const existing = await existingEmails(
    ctx,
    parsed.rows.filter((r) => r.status === "valid").map((r) => r.lead!.email),
  );
  const rows: PreviewRow[] = parsed.rows.map(({ lead, ...r }) =>
    r.status === "valid" && existing.has(lead!.email)
      ? { ...r, status: "existing", errors: ["A lead with this email already exists."] }
      : r,
  );
  return {
    fileName: cleanName(fileName),
    columns: parsed.columns,
    ignoredColumns: parsed.ignoredColumns,
    rows,
    counts: {
      total: rows.length,
      ready: rows.filter((r) => r.status === "valid").length,
      invalid: rows.filter((r) => r.status === "invalid").length,
      duplicates: rows.filter((r) => r.status === "duplicate_in_file" || r.status === "existing")
        .length,
    },
  };
}

/**
 * Imports the valid rows of a CSV. The file is parsed and validated again on
 * the server (the preview is never trusted); invalid rows are skipped, and
 * rows whose email already exists are left alone, so importing the same file
 * twice creates nothing the second time. Imported leads are not qualified
 * automatically.
 */
export async function importCsv(
  ctx: Ctx,
  text: string,
  fileName: string,
): Promise<CsvImportResult> {
  assertCanImport(ctx);
  const parsed = parseOrThrow(text);
  const valid = parsed.rows.filter((r) => r.status === "valid");
  const invalid = parsed.rows.filter((r) => r.status === "invalid").length;
  const inFile = parsed.rows.filter((r) => r.status === "duplicate_in_file").length;
  if (!valid.length) throw new AppError("invalid_input", "No valid rows to import.");

  const { data, error } = await ctx.supabase.rpc("import_csv_leads", {
    p_workspace_id: ctx.workspace.id,
    p_rows: valid.map((r) => ({ row: r.line, ...r.lead! })),
    p_file_name: cleanName(fileName),
  });
  if (error) throw toAppError(error);
  const result = data as { created: number; duplicates: number; skipped: number };
  return {
    created: result.created,
    duplicates: result.duplicates + inFile,
    skipped: result.skipped,
    invalid,
  };
}
