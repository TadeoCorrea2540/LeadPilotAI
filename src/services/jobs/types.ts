import type { AiProvider } from "@/lib/ai/types";
import type { EmailSender } from "@/lib/integrations/email/types";
import type { CalendarAdapter } from "@/lib/integrations/calendar/types";
import type { CrmAdapter } from "@/lib/integrations/hubspot/types";
import type { InboxAdapter } from "@/lib/integrations/gmail-inbox/types";
import type { ConnectionTestResult } from "@/lib/integrations/connection-test";
import type { IntegrationProvider } from "@/lib/integrations/status";
import type { DbClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database.types";

export type Job = Tables<"automation_jobs">;

/** Result a handler reports when it finished without throwing. */
export type JobOutcome = {
  status: "succeeded" | "needs_review";
  summary?: string;
  /** Tell the person who started the job (e.g. "draft ready", "delivery unknown"). */
  notify?: { title: string; body: string; link?: string };
  /** Jobs this one queued that should start right away (e.g. a CRM sync after qualification). */
  followUpJobIds?: string[];
};

export type JobDeps = {
  /** Overrides the provider chosen for the workspace (tests). */
  aiProvider?: AiProvider;
  /** Overrides the email sender chosen for the workspace (tests). */
  emailSender?: EmailSender;
  /** Overrides the CRM adapter chosen for the workspace (tests). */
  crm?: CrmAdapter;
  /** Overrides the calendar chosen for the workspace (tests). */
  calendar?: CalendarAdapter;
  /** Overrides the inbox chosen for the workspace (tests). */
  inbox?: InboxAdapter;
  /** Overrides the connection test (tests). */
  connectionTest?: (
    provider: IntegrationProvider,
    ws: { id: string; isDemo: boolean },
  ) => Promise<ConnectionTestResult>;
  /** Set when n8n sequenced this run (its callback); recorded on the execution. */
  orchestration?: { driver: "n8n"; n8nExecutionId: string | null };
};

/** Driver fields for `ExecutionRecorder.start`. */
export const orchestrationOf = (deps: JobDeps) => ({
  driver: deps.orchestration?.driver ?? ("inline" as const),
  n8nExecutionId: deps.orchestration?.n8nExecutionId ?? null,
});

export type JobHandler = (db: DbClient, job: Job, deps: JobDeps) => Promise<JobOutcome>;

/**
 * A failure that retrying cannot fix (bad input, unusable AI output, lead gone).
 * `flagLead` marks the job's lead for human review.
 */
export class PermanentJobError extends Error {
  constructor(
    message: string,
    readonly flagLead = true,
  ) {
    super(message);
    this.name = "PermanentJobError";
  }
}
