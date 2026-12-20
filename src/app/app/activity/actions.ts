"use server";

import { requireMember } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { parseActivityFilter } from "@/lib/activity/filters";
import { exportActivity } from "@/services/activity/activity";

/** CSV of the activity matching the page's filters (the cursor is ignored). */
export async function exportActivityAction(query: Record<string, string>) {
  try {
    const ctx = await requireMember("data.export");
    const filter = { ...parseActivityFilter(query), before: null };
    const { csv, rows } = await exportActivity(ctx, filter);
    return { ok: true as const, csv, rows };
  } catch (error) {
    return { ok: false as const, message: userMessage(error) };
  }
}
