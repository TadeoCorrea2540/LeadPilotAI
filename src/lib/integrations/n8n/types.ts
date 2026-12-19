/** A queued job handed to an orchestrator. */
export type JobHandoff = {
  jobId: string;
  jobType: string;
  correlationId: string | null;
};

export type HandoffResult = { accepted: true } | { accepted: false; reason: string };

/**
 * Who sequences a queued job. `inline`: the app's own worker runs it right
 * away. `n8n`: the app posts a signed webhook and n8n calls back to run it.
 */
export interface Orchestrator {
  readonly driver: "inline" | "n8n";
  handOff(job: JobHandoff): Promise<HandoffResult>;
}
