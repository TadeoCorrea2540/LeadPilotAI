import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError } from "@/lib/db/errors";
import { publicEnv } from "@/lib/env/public";
import { serverEnv } from "@/lib/env/server";
import { workspaceWebhookKey } from "@/lib/security/signature";
import { recordAudit } from "@/services/audit/audit";

export type LeadWebhookInfo = {
  /** LEAD_WEBHOOK_SECRET is set on this deployment. */
  configured: boolean;
  url: string;
  canReveal: boolean;
};

export function getLeadWebhookInfo(ctx: Ctx): LeadWebhookInfo {
  const env = serverEnv();
  return {
    configured: Boolean(env.LEAD_WEBHOOK_SECRET),
    url: `${publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}/api/webhooks/leads/${ctx.workspace.id}`,
    canReveal: ctx.can("workspace.manage"),
  };
}

/**
 * The workspace's webhook signing key, for admins. It is derived, not stored
 * (see `workspaceWebhookKey`); each reveal is audited.
 */
export async function revealLeadWebhookKey(ctx: Ctx): Promise<string> {
  if (!ctx.can("workspace.manage")) {
    throw new AppError("forbidden", "Only admins and owners can see the webhook key.");
  }
  const secret = serverEnv().LEAD_WEBHOOK_SECRET;
  if (!secret) {
    throw new AppError("invalid_state", "Lead webhooks are not configured on this deployment.");
  }
  await recordAudit(ctx, {
    action: "webhook.key_revealed",
    entityType: "workspace",
    entityId: ctx.workspace.id,
  });
  return workspaceWebhookKey(secret, ctx.workspace.id);
}
