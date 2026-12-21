"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { CSV_MAX_BYTES } from "@/lib/leads/csv-fields";
import { requestInboxCheck } from "@/services/ingestion/gmail";
import { dispatchJob } from "@/services/jobs/dispatch";
import { importCsv, previewCsvImport } from "@/services/leads/import";

const fail = (message: string) => ({ ok: false as const, message });

/** "Check inbox": queues a gmail.ingest job and starts it after the response. */
export async function checkInboxAction(requestId: string) {
  try {
    const ctx = await requireMember("leads.write");
    const { jobId, reused } = await requestInboxCheck(ctx, String(requestId));
    if (!reused) after(() => dispatchJob(jobId));
    refresh();
    return {
      ok: true as const,
      message: reused ? "A check is already running." : "Checking the inbox…",
    };
  } catch (error) {
    return fail(userMessage(error));
  }
}

function fileArgs(text: unknown, fileName: unknown) {
  if (typeof text !== "string" || typeof fileName !== "string") return null;
  // Rough guard before parsing; the parser checks the exact byte size.
  if (text.length > CSV_MAX_BYTES) return null;
  return { text, fileName };
}

/** Row-by-row check of a CSV; writes nothing. */
export async function previewCsvAction(text: string, fileName: string) {
  const args = fileArgs(text, fileName);
  if (!args) return fail(`Choose a CSV file up to ${CSV_MAX_BYTES / 1024} KB.`);
  try {
    const ctx = await requireMember("leads.write");
    return { ok: true as const, preview: await previewCsvImport(ctx, args.text, args.fileName) };
  } catch (error) {
    return fail(userMessage(error));
  }
}

/** Imports the file's valid rows (validated again on the server). */
export async function importCsvAction(text: string, fileName: string) {
  const args = fileArgs(text, fileName);
  if (!args) return fail(`Choose a CSV file up to ${CSV_MAX_BYTES / 1024} KB.`);
  try {
    const ctx = await requireMember("leads.write");
    const result = await importCsv(ctx, args.text, args.fileName);
    refresh();
    return { ok: true as const, result };
  } catch (error) {
    return fail(userMessage(error));
  }
}
