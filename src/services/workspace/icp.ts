import "server-only";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { COMPANY_SIZE_BANDS, type CompanySizeBand, type IdealCustomer } from "@/lib/leads/icp";
import { recordAudit } from "@/services/audit/audit";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** The workspace's ideal customer; empty lists when nobody has described it yet. */
export async function getIdealCustomer(ctx: Ctx): Promise<IdealCustomer> {
  const { data, error } = await ctx.supabase
    .from("workspace_settings")
    .select("icp")
    .eq("workspace_id", ctx.workspace.id)
    .maybeSingle();
  if (error) throw toAppError(error);
  const icp = (data?.icp ?? {}) as Record<string, unknown>;
  return {
    industries: strings(icp.industries),
    companySizes: strings(icp.company_sizes).filter((s): s is CompanySizeBand =>
      (COMPANY_SIZE_BANDS as readonly string[]).includes(s),
    ),
    regions: strings(icp.regions),
    notes: typeof icp.notes === "string" ? icp.notes : "",
  };
}

/**
 * Admins describe who they sell to. Qualification reads it for every lead
 * qualified afterwards (profile fit); existing scores stay until re-qualified.
 */
export async function updateIdealCustomer(ctx: Ctx, input: IdealCustomer): Promise<void> {
  if (!ctx.can("workspace.manage")) {
    throw new AppError("forbidden", "Only admins and owners can change the ideal customer.");
  }
  const before = await getIdealCustomer(ctx);
  const { data, error } = await ctx.supabase
    .from("workspace_settings")
    .update({
      icp: {
        industries: input.industries,
        company_sizes: input.companySizes,
        regions: input.regions,
        notes: input.notes,
      },
    })
    .eq("workspace_id", ctx.workspace.id)
    .select("workspace_id");
  if (error) throw toAppError(error);
  if (!data?.length) throw new AppError("forbidden", "Only admins and owners can change this.");
  await recordAudit(ctx, {
    action: "workspace.icp_updated",
    entityType: "workspace",
    entityId: ctx.workspace.id,
    before,
    after: input,
  });
}
