import "server-only";
import { serverEnv } from "@/lib/env/server";
import { createHubSpotCrm } from "./live";
import { simulatedCrm } from "./simulated";
import type { CrmAdapter } from "./types";

export type CrmChoice = { crm: CrmAdapter; reason: "demo" | "not_configured" | "hubspot" };

/**
 * Demo workspaces always simulate. Other workspaces sync to HubSpot when a
 * private app token is configured (HUBSPOT_ACCESS_TOKEN); without one the sync
 * is simulated and labeled so, never reported as synced.
 */
export function crmFor(workspace: { isDemo: boolean }): CrmChoice {
  if (workspace.isDemo) return { crm: simulatedCrm, reason: "demo" };
  const token = serverEnv().HUBSPOT_ACCESS_TOKEN;
  if (!token) return { crm: simulatedCrm, reason: "not_configured" };
  return { crm: createHubSpotCrm({ accessToken: token }), reason: "hubspot" };
}
