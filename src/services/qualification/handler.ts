import "server-only";
import { ExecutionRecorder } from "@/services/jobs/execution";
import { orchestrationOf, type JobHandler } from "@/services/jobs/types";
import {
  aiQualificationStep,
  computeScoreStep,
  loadLeadStep,
  prepareQualification,
  qualificationFailure,
  qualificationOutcome,
  qualificationTrigger,
  queueFollowUps,
  researchStep,
  saveAssessmentStep,
  type QualifyRun,
} from "./steps";

/**
 * Qualifies one lead in one call: load facts → research → AI category scores →
 * score in code → record_assessment. Runs with the service role on behalf of
 * job.created_by; every query is pinned to job.workspace_id. n8n can run the
 * same steps one call at a time instead (stepwise.ts).
 */
export const qualifyLeadHandler: JobHandler = async (db, job, deps) => {
  const prepared = await prepareQualification(db, job, deps);
  const exec = await ExecutionRecorder.start(db, {
    workspaceId: job.workspace_id,
    workflowKey: "research_qualification",
    trigger: qualificationTrigger(job),
    jobId: job.id,
    leadId: prepared.leadId,
    correlationId: job.correlation_id,
    isSimulated: prepared.provider.simulated,
    ...orchestrationOf(deps),
  });
  const run: QualifyRun = { db, job, exec, ...prepared };

  try {
    const loaded = await loadLeadStep(run);
    const { input } = await researchStep(run, loaded);
    const result = await aiQualificationStep(run, input);
    const assessment = await computeScoreStep(run, result, input);
    await saveAssessmentStep(run, assessment, result);

    // "Needs review" is a property of the lead and its execution; the job itself succeeded.
    await exec.finish(assessment.needsReview ? "needs_review" : "succeeded");
    return qualificationOutcome(assessment, await queueFollowUps(run, assessment));
  } catch (error) {
    const failure = qualificationFailure(error);
    await exec.finish("failed", failure.message);
    throw failure.error;
  }
};
