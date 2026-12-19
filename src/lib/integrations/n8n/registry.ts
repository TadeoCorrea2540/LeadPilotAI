import "server-only";
import { serverEnv } from "@/lib/env/server";
import { createN8nOrchestrator } from "./live";
import type { Orchestrator } from "./types";

/** The app's own worker: runs the job right after the response. */
export const inlineOrchestrator: Orchestrator = {
  driver: "inline",
  handOff: async () => ({ accepted: false, reason: "inline driver" }),
};

export type OrchestratorChoice = {
  orchestrator: Orchestrator;
  reason: "demo" | "inline" | "n8n" | "n8n_not_configured";
};

/**
 * Demo workspaces always run inline (a public demo never depends on a private
 * n8n host). ORCHESTRATOR_DRIVER=n8n needs the webhook base URL and both
 * secrets; without them the app runs jobs itself and says why in the logs.
 */
export function orchestratorFor(workspace: { isDemo: boolean }): OrchestratorChoice {
  if (workspace.isDemo) return { orchestrator: inlineOrchestrator, reason: "demo" };
  const env = serverEnv();
  if (env.ORCHESTRATOR_DRIVER !== "n8n")
    return { orchestrator: inlineOrchestrator, reason: "inline" };
  if (!env.N8N_WEBHOOK_BASE_URL || !env.APP_TO_N8N_SECRET || !env.N8N_TO_APP_SECRET) {
    return { orchestrator: inlineOrchestrator, reason: "n8n_not_configured" };
  }
  return {
    orchestrator: createN8nOrchestrator({
      webhookBaseUrl: env.N8N_WEBHOOK_BASE_URL,
      secret: env.APP_TO_N8N_SECRET,
    }),
    reason: "n8n",
  };
}
