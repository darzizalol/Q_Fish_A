import { buildFinalReport, evaluateIteration } from "@/lib/openai/evaluate-iteration";
import {
  createIteration,
  getRunDetail,
  markIterationCompleted,
  markIterationFailed,
  persistIterationOutputs,
  updateRunStatus
} from "@/lib/db/runs";
import { cleanupRepoDigest, cloneAndDigestRepo } from "@/lib/github/repo";
import { buildFollowUpTinyFishGoal, buildInitialTinyFishGoal } from "@/lib/prompts/tinyfish";
import { extractArtifactCandidates, fallbackFinalReport, findMatchingArtifact } from "@/lib/qa/report";
import { uploadRemoteArtifact } from "@/lib/supabase/storage";
import { executeTinyFishGoal } from "@/lib/tinyfish/client";
import { getServerEnv } from "@/lib/env";
import type { AiIterationEvaluation, QaArtifactRecord, QaRunRecord, RepoDigest } from "@/lib/qa/types";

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
    repoDigest = await cloneAndDigestRepo(run.github_url);
    await updateRunStatus(run.id, "running", {
      currentIteration: 0,
      repoDigest
    });

    let currentGoal = buildInitialTinyFishGoal({
      repoDigest,
      targetUrl: run.target_url
    });

    for (let iterationNumber = 1; iterationNumber <= env.MAX_QA_ITERATIONS; iterationNumber += 1) {
      let retry = 0;
      let completed = false;

      while (!completed && retry < 2) {
        const iteration = await createIteration(run.id, iterationNumber, currentGoal, retry);
        const execution = await executeTinyFishGoal({
          goal: currentGoal,
          url: run.target_url
        });

        if (execution.status === "FAILED" && retry < 1) {
          retry += 1;
          await markIterationFailed(iteration.id, execution);
          continue;
        }

        const extracted = extractArtifactCandidates(execution);
        const artifactUrls = extracted.screenshotUrls;
        const evaluation = await evaluateIteration({
          artifactUrls,
          execution,
          goal: currentGoal,
          iterationNumber,
          repoDigest,
          targetUrl: run.target_url
        });

        await markIterationCompleted(iteration.id, execution, evaluation);
        await persistIterationEvidence({
          evaluation,
          execution,
          iterationId: iteration.id,
          iterationNumber,
          run
        });

        currentGoal = buildFollowUpTinyFishGoal({
          iterationNumber: iterationNumber + 1,
          nextGoal: evaluation.nextGoal,
          previousGoal: currentGoal
        });

        await updateRunStatus(run.id, "running", {
          currentIteration: iterationNumber
        });

        completed = true;
      }
    }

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

    await updateRunStatus(run.id, "completed", {
      currentIteration: env.MAX_QA_ITERATIONS,
      finalReport,
      finished: true,
      repoDigest
    });
  } catch (error) {
    await updateRunStatus(run.id, "failed", {
      errorMessage: error instanceof Error ? error.message : "Unknown worker failure.",
      finished: true,
      repoDigest
    });
    throw error;
  } finally {
    await cleanupRepoDigest(repoDigest);
  }
}
