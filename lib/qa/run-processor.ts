import { buildFinalReport, evaluateIteration } from "@/lib/openai/evaluate-iteration";
import {
  beginRunPhase,
  completeRunPhase,
  createIteration,
  failRunPhase,
  getRun,
  getRunDetail,
  heartbeatRunPhase,
  markIterationCompleted,
  markIterationFailed,
  persistIterationOutputs,
  updateIterationRuntime,
  updateRunStatus
} from "@/lib/db/runs";
import { query } from "@/lib/db";
import { getServerEnv } from "@/lib/env";
import { cleanupRepoDigest, cloneAndDigestRepo } from "@/lib/github/repo";
import { buildFollowUpTinyFishGoal, buildInitialTinyFishGoal } from "@/lib/prompts/tinyfish";
import { extractArtifactCandidates, fallbackFinalReport, findMatchingArtifact } from "@/lib/qa/report";
import type { AiIterationEvaluation, QaArtifactRecord, QaRunRecord, RepoDigest } from "@/lib/qa/types";
import { uploadRemoteArtifact } from "@/lib/supabase/storage";
import { executeTinyFishGoal } from "@/lib/tinyfish/client";

function iterationPhaseKey(iterationNumber: number, step: "openai" | "persist" | "tinyfish") {
  return `iteration_${iterationNumber}_${step}`;
}

function sanitizeError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown workflow error.";
}

async function persistIterationEvidence(params: {
  evaluation: AiIterationEvaluation;
  execution: Awaited<ReturnType<typeof executeTinyFishGoal>>;
  iterationId: string;
  iterationNumber: number;
  run: QaRunRecord;
}) {
  const extracted = extractArtifactCandidates(params.execution);
  const artifacts: QaArtifactRecord[] = [];

  for (const screenshotUrl of extracted.screenshotUrls) {
    const uploaded = await uploadRemoteArtifact({
      bucket: "qa-screenshots",
      prefix: `${params.run.id}/iteration-${params.iterationNumber}`,
      sourceUrl: screenshotUrl
    });

    artifacts.push({
      created_at: new Date().toISOString(),
      id: crypto.randomUUID(),
      iteration_id: params.iterationId,
      kind: "screenshot",
      meta: null,
      mime_type: uploaded.mimeType,
      path: uploaded.path,
      public_url: uploaded.publicUrl,
      run_id: params.run.id,
      source_url: uploaded.sourceUrl
    });
  }

  const rawPayloadArtifact = {
    kind: "raw_payload",
    meta: {
      execution: params.execution
    },
    mimeType: "application/json",
    path: `${params.run.id}/iteration-${params.iterationNumber}/tinyfish-result.json`,
    publicUrl: null,
    sourceUrl: null
  };

  const rawLogArtifact = {
    kind: "log",
    meta: {
      progressEvents: params.execution.progressEvents
    },
    mimeType: "application/json",
    path: `${params.run.id}/iteration-${params.iterationNumber}/progress-events.json`,
    publicUrl: null,
    sourceUrl: null
  };

  await persistIterationOutputs({
    artifacts: [
      ...artifacts.map((artifact) => ({
        kind: artifact.kind,
        meta: artifact.meta,
        mimeType: artifact.mime_type,
        path: artifact.path,
        publicUrl: artifact.public_url,
        sourceUrl: artifact.source_url
      })),
      rawPayloadArtifact,
      rawLogArtifact
    ],
    findings: params.evaluation.confirmedFindings.map((finding) => {
      const matchingArtifact = findMatchingArtifact(finding.screenshotHint, artifacts);

      return {
        aiConfidence: params.evaluation.confidence,
        dedupeKey: finding.dedupeKey,
        meta: {
          artifactPath: matchingArtifact?.path ?? null,
          screenshotHint: finding.screenshotHint
        },
        pageUrl: finding.pageUrl,
        reproductionSteps: finding.reproductionSteps,
        screenshotArtifactId: null,
        severity: finding.severity,
        summary: finding.summary,
        title: finding.title
      };
    }),
    iterationId: params.iterationId,
    networkEvents: extracted.networkEvents,
    runId: params.run.id
  });

  return artifacts;
}

export async function processRun(run: QaRunRecord) {
  const env = getServerEnv();
  let repoDigest: RepoDigest | null = null;

  try {
    await beginRunPhase({
      message: "Worker claimed the run and is preparing the repository context.",
      phaseKey: "repo_prepare",
      provider: "github",
      runId: run.id,
      state: "preparing_repo"
    });

    repoDigest = await cloneAndDigestRepo(run.github_url);
    await completeRunPhase({
      message: "Repository context prepared successfully.",
      phaseKey: "repo_prepare",
      provider: "github",
      runId: run.id
    });

    await updateRunStatus(run.id, "running", {
      currentIteration: 0,
      currentPhase: "repo_prepare",
      repoDigest
    });

    let currentGoal = buildInitialTinyFishGoal({
      repoDigest,
      targetUrl: run.target_url
    });

    for (let iterationNumber = 1; iterationNumber <= env.MAX_QA_ITERATIONS; iterationNumber += 1) {
      const currentRun = await getRun(run.id);

      if (!currentRun || currentRun.status === "cancelled") {
        return;
      }

      let retry = 0;
      let completed = false;

      while (!completed && retry < 2) {
        const tinyFishPhase = iterationPhaseKey(iterationNumber, "tinyfish");
        const openAiPhase = iterationPhaseKey(iterationNumber, "openai");
        const persistPhase = iterationPhaseKey(iterationNumber, "persist");

        const iteration = await createIteration(run.id, iterationNumber, currentGoal, retry);

        await beginRunPhase({
          currentIteration: iterationNumber,
          message: retry
            ? `Retry ${retry} started for TinyFish iteration ${iterationNumber}.`
            : `TinyFish iteration ${iterationNumber} started.`,
          phaseKey: tinyFishPhase,
          provider: "tinyfish",
          runId: run.id,
          state: "running"
        });

        const execution = await executeTinyFishGoal({
          goal: currentGoal,
          onHeartbeat: async ({ message, meta }) => {
            const tinyfishMeta = meta ?? {};
            await updateIterationRuntime(iteration.id, {
              tinyfishRunId:
                typeof tinyfishMeta.run_id === "string" ? tinyfishMeta.run_id : null,
              tinyfishStatus:
                typeof tinyfishMeta.status === "string" ? tinyfishMeta.status : null,
              tinyfishStreamingUrl:
                typeof tinyfishMeta.streaming_url === "string"
                  ? tinyfishMeta.streaming_url
                  : null
            });
            await heartbeatRunPhase({
              currentIteration: iterationNumber,
              message,
              meta,
              phaseKey: tinyFishPhase,
              provider: "tinyfish",
              runId: run.id
            });
          },
          url: run.target_url
        });

        if (execution.status === "FAILED") {
          await markIterationFailed(iteration.id, execution);
          await failRunPhase({
            currentIteration: iterationNumber,
            errorCode: execution.status,
            errorDetail: execution.error,
            message:
              execution.error ?? `TinyFish iteration ${iterationNumber} failed unexpectedly.`,
            phaseKey: tinyFishPhase,
            provider: "tinyfish",
            runId: run.id
          });

          if (retry < 1) {
            retry += 1;
            continue;
          }

          throw new Error(execution.error ?? "Failed to get response from TinyFish.");
        }

        await completeRunPhase({
          currentIteration: iterationNumber,
          message: `TinyFish iteration ${iterationNumber} completed.`,
          phaseKey: tinyFishPhase,
          provider: "tinyfish",
          runId: run.id
        });

        await beginRunPhase({
          currentIteration: iterationNumber,
          message: `OpenAI evaluation started for iteration ${iterationNumber}.`,
          phaseKey: openAiPhase,
          provider: "openai",
          runId: run.id,
          state: "running"
        });

        const extracted = extractArtifactCandidates(execution);
        const artifactUrls = extracted.screenshotUrls;
        let evaluation: AiIterationEvaluation;

        try {
          evaluation = await evaluateIteration({
            artifactUrls,
            execution,
            goal: currentGoal,
            iterationNumber,
            repoDigest,
            targetUrl: run.target_url
          });
        } catch (error) {
          await failRunPhase({
            currentIteration: iterationNumber,
            errorCode: "openai_evaluation_failed",
            errorDetail: sanitizeError(error),
            message: "Failed to get response from OpenAI.",
            phaseKey: openAiPhase,
            provider: "openai",
            runId: run.id
          });
          throw error;
        }

        await completeRunPhase({
          currentIteration: iterationNumber,
          message: `OpenAI evaluation completed for iteration ${iterationNumber}.`,
          phaseKey: openAiPhase,
          provider: "openai",
          runId: run.id
        });

        await beginRunPhase({
          currentIteration: iterationNumber,
          message: `Persisting artifacts and findings for iteration ${iterationNumber}.`,
          phaseKey: persistPhase,
          provider: "database",
          runId: run.id,
          state: "running"
        });

        try {
          await markIterationCompleted(iteration.id, execution, evaluation);
          await persistIterationEvidence({
            evaluation,
            execution,
            iterationId: iteration.id,
            iterationNumber,
            run
          });
        } catch (error) {
          await failRunPhase({
            currentIteration: iterationNumber,
            errorCode: "persist_failed",
            errorDetail: sanitizeError(error),
            message: `Failed to persist iteration ${iterationNumber}.`,
            phaseKey: persistPhase,
            provider: "database",
            runId: run.id
          });
          throw error;
        }

        await completeRunPhase({
          currentIteration: iterationNumber,
          message: `Iteration ${iterationNumber} artifacts and findings persisted.`,
          phaseKey: persistPhase,
          provider: "database",
          runId: run.id
        });

        currentGoal = buildFollowUpTinyFishGoal({
          iterationNumber: iterationNumber + 1,
          nextGoal: evaluation.nextGoal,
          previousGoal: currentGoal
        });

        await updateRunStatus(run.id, "running", {
          currentIteration: iterationNumber,
          currentPhase: persistPhase
        });

        completed = true;
      }
    }

    await beginRunPhase({
      currentIteration: env.MAX_QA_ITERATIONS,
      message: "Generating the final QA report.",
      phaseKey: "final_report",
      provider: "openai",
      runId: run.id,
      state: "running"
    });

    const detail = await getRunDetail(run.id);

    if (!detail) {
      throw new Error("Run disappeared before final reporting.");
    }

    const finalReport =
      detail.findings.length > 0
        ? await buildFinalReport({
            findings: detail.findings,
            iterations: detail.iterations.map((iteration) => ({
              ai_evaluation: iteration.ai_evaluation,
              iteration_number: iteration.iteration_number
            })),
            repoDigest,
            targetUrl: run.target_url
          }).catch(() => fallbackFinalReport(detail.findings))
        : fallbackFinalReport(detail.findings);

    await completeRunPhase({
      currentIteration: env.MAX_QA_ITERATIONS,
      message: "Final QA report generated.",
      phaseKey: "final_report",
      provider: "openai",
      runId: run.id
    });

    await updateRunStatus(run.id, "completed", {
      currentIteration: env.MAX_QA_ITERATIONS,
      currentPhase: "completed",
      finalReport,
      finished: true,
      repoDigest
    });

    await completeRunPhase({
      currentIteration: env.MAX_QA_ITERATIONS,
      message: "Run completed successfully.",
      phaseKey: "completed",
      provider: "system",
      runId: run.id
    });
  } catch (error) {
    const message = sanitizeError(error);
    const latestRun = await getRun(run.id).catch(() => null);

    await failRunPhase({
      currentIteration: latestRun?.current_iteration ?? run.current_iteration,
      errorCode: "run_failed",
      errorDetail: message,
      message,
      phaseKey: latestRun?.current_phase ?? run.current_phase ?? "running",
      provider: "system",
      runId: run.id
    }).catch(() => null);

    await updateRunStatus(run.id, "failed", {
      currentIteration: latestRun?.current_iteration ?? run.current_iteration,
      currentPhase: latestRun?.current_phase ?? run.current_phase ?? "failed",
      errorMessage: message,
      finished: true,
      repoDigest
    }).catch(async () => {
      // Last-resort raw update so the run is never left in an active status
      // when the higher-level updateRunStatus function itself throws.
      await query(
        `update qa_runs
         set status = 'failed', latest_error = $2, finished_at = now(), updated_at = now()
         where id = $1`,
        [run.id, message]
      ).catch(() => null);
    });

    throw error;
  } finally {
    await cleanupRepoDigest(repoDigest);
  }
}
