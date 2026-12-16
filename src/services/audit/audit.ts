import "server-only";
import type { Ctx } from "@/lib/auth/session";
import type { Json } from "@/types/database.types";
import { logger } from "@/lib/logger";

export type AuditEntry = {
  action: `${string}.${string}`;
  entityType?: string;
  entityId?: string;
  before?: Json;
  after?: Json;
};

/**
 * Appends a row to the workspace audit log as the current user. Audit failures
 * are logged, never surfaced: the action itself already succeeded.
 */
export async function recordAudit(ctx: Ctx, entry: AuditEntry): Promise<void> {
  const { error } = await ctx.supabase.from("audit_logs").insert({
    workspace_id: ctx.workspace.id,
    actor_id: ctx.user.id,
    actor_type: "user",
    action: entry.action,
    entity_type: entry.entityType ?? null,
    entity_id: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
  });
  if (error) logger.error("audit.insert_failed", { action: entry.action, code: error.code });
}
