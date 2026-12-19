import "server-only";
import { z } from "zod";
import type { Ctx } from "@/lib/auth/session";
import { AppError, toAppError } from "@/lib/db/errors";
import { mapLeadToContact } from "@/lib/integrations/hubspot/mapping";
import { crmFor } from "@/lib/integrations/hubspot/registry";
import { CrmError } from "@/lib/integrations/hubspot/types";
import { logger } from "@/lib/logger";
import type { DbClient } from "@/lib/supabase/server";
import { recordId } from "@/lib/validation/ids";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { orchestrationOf, PermanentJobError, type JobHandler } from "@/services/jobs/types";

export type CrmSyncTrigger = "manual" | "qualified" | "agent";
export type CrmSyncRequest = { jobId: string; reused: boolean };

const requestResultSchema = z.object({ job_id: recordId, reused: z.boolean() });

/**
 * Queues a HubSpot sync for a lead (reusing one already queued or running).
 * The request id makes a double submit idempotent.
 */
export async function requestCrmSync(
  ctx: Ctx,
  leadId: string,
  requestId: string,
  trigger: CrmSyncTrigger = "manual",
): Promise<CrmSyncRequest> {
  if (!ctx.can("leads.write"))
    throw new AppError("forbidden", "Your role can't sync leads to the CRM.");
  const { data, error } = await ctx.supabase.rpc("request_crm_sync", {
    p_lead_id: leadId,
    p_idempotency_key: `crm.sync:${leadId}:${requestId}`,
    p_trigger: trigger,
  });
  if (error) {
    const appError = toAppError(error);
    if (appError.kind === "invalid_state")
      throw new AppError("invalid_state", "Restore the lead before syncing it.", error);
    throw appError;
  }
  const parsed = requestResultSchema.parse(data);
  return { jobId: parsed.job_id, reused: parsed.reused };
}

/**
 * Queues a sync after a qualification (service role). Returns the job id, or
 * null when it could not be queued: qualification never fails because of it.
 */
export async function queueSyncAfterQualification(
  db: DbClient,
  a: { leadId: string; qualificationJobId: string; actorId: string | null },
): Promise<string | null> {
  const { data, error } = await db.rpc("request_crm_sync", {
    p_lead_id: a.leadId,
    p_idempotency_key: `crm.sync:${a.leadId}:qualified:${a.qualificationJobId}`,
    p_trigger: "qualified",
    p_actor_id: a.actorId ?? undefined,
  });
  if (error) {
    logger.warn("crm.sync_queue_failed", { code: error.code, leadId: a.leadId });
    return null;
  }
  const parsed = requestResultSchema.safeParse(data);
  return parsed.success && !parsed.data.reused ? parsed.data.job_id : null;
}

const payloadSchema = z.object({
  leadId: recordId,
  trigger: z.enum(["manual", "qualified", "agent"]).catch("manual"),
});

/**
 * Workflow C: map the lead's approved fields, then upsert the HubSpot contact
 * (found by email, so a repeat never duplicates it) and link its company.
 * Runs with the service role; every query is pinned to job.workspace_id.
 */
export const crmSyncHandler: JobHandler = async (db, job, deps) => {
  const payload = payloadSchema.safeParse(job.payload);
  if (!payload.success) throw new PermanentJobError("Job payload is invalid.", false);
  const { leadId, trigger } = payload.data;
  const ws = job.workspace_id;

  const { data: workspace, error: wsError } = await db
    .from("workspaces")
    .select("is_demo")
    .eq("id", ws)
    .single();
  if (wsError) throw wsError;
  const crm = deps.crm ?? crmFor({ isDemo: workspace.is_demo }).crm;

  const exec = await ExecutionRecorder.start(db, {
    workspaceId: ws,
    workflowKey: "crm_sync",
    trigger: job.attempts > 1 ? "retry" : trigger === "qualified" ? "system" : "manual",
    jobId: job.id,
    leadId,
    correlationId: job.correlation_id,
    isSimulated: crm.simulated,
    ...orchestrationOf(deps),
  });

  const record = async (
    status: "synced" | "simulated" | "failed",
    extra: { contactId?: string; companyId?: string | null; detail?: Record<string, string> } = {},
  ) => {
    const { error } = await db.rpc("record_crm_sync", {
      p_lead_id: leadId,
      p_status: status,
      p_contact_id: extra.contactId,
      p_hubspot_company_id: extra.companyId ?? undefined,
      p_detail: extra.detail ?? {},
      p_correlation_id: job.correlation_id,
    });
    if (error) throw error;
  };

  try {
    const input = await exec.step("map_fields", "validation", async (detail) => {
      const { data: lead, error } = await db
        .from("leads")
        .select(
          "email, full_name, job_title, phone, company_name, company_id, hubspot_contact_id, archived_at",
        )
        .eq("workspace_id", ws)
        .eq("id", leadId)
        .maybeSingle();
      if (error) throw error;
      if (!lead) throw new PermanentJobError("The lead no longer exists.", false);
      if (lead.archived_at) throw new PermanentJobError("The lead was archived.", false);

      let company = null;
      if (lead.company_id) {
        const { data, error: cError } = await db
          .from("companies")
          .select("name, domain, website_url, hubspot_company_id")
          .eq("workspace_id", ws)
          .eq("id", lead.company_id)
          .maybeSingle();
        if (cError) throw cError;
        if (data)
          company = {
            name: data.name,
            domain: data.domain,
            websiteUrl: data.website_url,
            hubspotCompanyId: data.hubspot_company_id,
          };
      }
      const mapped = mapLeadToContact(
        {
          email: lead.email,
          fullName: lead.full_name,
          jobTitle: lead.job_title,
          phone: lead.phone,
          companyName: lead.company_name,
        },
        company,
        lead.hubspot_contact_id,
      );
      detail.properties = Object.keys(mapped.properties);
      detail.company = !mapped.company
        ? "none"
        : mapped.company.domain
          ? "by domain"
          : "name only (not linked)";
      return mapped;
    });

    const result = await exec.step("upsert_contact", "integration", async (detail) => {
      detail.provider = crm.simulated ? "hubspot (simulated)" : "hubspot";
      const r = await crm.upsertContact(input).catch((error: unknown) => {
        if (error instanceof CrmError) detail.errorKind = error.kind;
        throw error;
      });
      detail.action = r.action;
      detail.company = r.companyAction;
      await record(r.simulated ? "simulated" : "synced", {
        contactId: r.contactId,
        companyId: r.companyId,
        detail: { action: r.action, company: r.companyAction, provider: r.provider },
      });
      return r;
    });

    await exec.finish("succeeded");
    return {
      status: "succeeded",
      summary: `${result.simulated ? "Simulated: " : ""}contact ${result.action}`,
    };
  } catch (error) {
    const permanent =
      error instanceof PermanentJobError || (error instanceof CrmError && !error.transient);
    const message =
      error instanceof CrmError || error instanceof PermanentJobError
        ? error.message
        : "CRM sync failed unexpectedly.";
    await exec.finish("failed", message);
    const lastAttempt = permanent || job.attempts >= job.max_attempts;
    if (lastAttempt) {
      await record("failed", {
        detail: { reason: error instanceof CrmError ? error.kind : "error" },
      }).catch((e: unknown) =>
        logger.error("crm.record_failed", { code: (e as { code?: string }).code, leadId }),
      );
    }
    if (permanent)
      throw error instanceof PermanentJobError ? error : new PermanentJobError(message, false);
    throw error instanceof CrmError ? error : new Error(message);
  }
};

export type CrmSyncState = {
  /** Where a sync goes: HubSpot for real, or simulated (demo / no token). */
  mode: "hubspot" | "demo" | "not_configured";
  running: boolean;
  /** Why the last sync failed, or why the current one is being retried. */
  lastError: string | null;
};

/** The lead's latest sync job and where syncs go, for the lead page. */
export async function getCrmSyncState(ctx: Ctx, leadId: string): Promise<CrmSyncState> {
  const { data, error } = await ctx.supabase
    .from("automation_jobs")
    .select("status, attempts, last_error")
    .eq("workspace_id", ctx.workspace.id)
    .eq("lead_id", leadId)
    .eq("type", "crm.sync")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw toAppError(error);
  const running = data?.status === "queued" || data?.status === "running";
  const failed = data?.status === "failed" || data?.status === "dead";
  return {
    mode: crmFor({ isDemo: ctx.isDemo }).reason,
    running,
    lastError: failed || (running && (data?.attempts ?? 0) > 0) ? (data?.last_error ?? null) : null,
  };
}
