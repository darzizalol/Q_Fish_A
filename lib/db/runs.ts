import type { PoolClient } from "pg";

import { query, withTransaction } from "@/lib/db";
import type {
  AiIterationEvaluation,
  FinalReport,
  QaArtifactRecord,
  QaFindingRecord,
  QaIterationRecord,
  QaNetworkEventRecord,
  QaRunDetail,
  QaRunRecord,
  QaRunStatus,
  RepoDigest,
  TinyFishExecutionResult
} from "@/lib/qa/types";

interface CreateRunParams {
  targetUrl: string;
  githubUrl: string;
  totalIterations: number;
}

export async function createRun(params: CreateRunParams) {
  const duplicate = await query<{ id: string }>(
    `
      select id
      from qa_runs
      where target_url = $1
        and github_url = $2
        and status in ('queued', 'preparing_repo', 'running')
      limit 1
    `,
    [params.targetUrl, params.githubUrl]
  );

  if (duplicate.rowCount) {
    throw new Error("A run for this target and repo is already in progress.");
  }

  const result = await query<QaRunRecord>(
    `
      insert into qa_runs (target_url, github_url, total_iterations)
      values ($1, $2, $3)
      returning *
    `,
    [params.targetUrl, params.githubUrl, params.totalIterations]
  );

  return result.rows[0];
}

export async function listRuns(limit = 20) {
  const result = await query<QaRunRecord>(
    `
      select *
      from qa_runs
      order by created_at desc
      limit $1
    `,
    [limit]
  );

  return result.rows;
}

export async function getRun(runId: string) {
  const result = await query<QaRunRecord>(
    `
      select *
      from qa_runs
      where id = $1
      limit 1
    `,
    [runId]
  );

  return result.rows[0] ?? null;
}

export async function getRunDetail(runId: string): Promise<QaRunDetail | null> {
  const [runResult, iterationResult, findingResult, artifactResult, networkResult] =
    await Promise.all([
      query<QaRunRecord>("select * from qa_runs where id = $1 limit 1", [runId]),
      query<QaIterationRecord>(
        `
          select *
          from qa_iterations
          where run_id = $1
          order by iteration_number asc, created_at asc
        `,
        [runId]
      ),
      query<QaFindingRecord>(
        `
          select *
          from qa_findings
          where run_id = $1
          order by created_at asc
        `,
        [runId]
      ),
      query<QaArtifactRecord>(
        `
          select *
          from qa_artifacts
          where run_id = $1
          order by created_at asc
        `,
        [runId]
      ),
      query<QaNetworkEventRecord>(
        `
          select *
          from qa_network_events
          where run_id = $1
          order by created_at asc
        `,
        [runId]
      )
    ]);

  if (!runResult.rowCount) {
    return null;
  }

  return {
    artifacts: artifactResult.rows,
    findings: findingResult.rows,
    iterations: iterationResult.rows,
    networkEvents: networkResult.rows,
    run: runResult.rows[0]
  };
}

export async function cancelRun(runId: string) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set status = 'cancelled', updated_at = now(), finished_at = now()
      where id = $1
      returning *
    `,
    [runId]
  );

  return result.rows[0] ?? null;
}

export async function claimNextQueuedRun() {
  return withTransaction(async (client) => {
    const run = await client.query<QaRunRecord>(
      `
        select *
        from qa_runs
        where status = 'queued'
        order by created_at asc
        for update skip locked
        limit 1
      `
    );

    if (!run.rowCount) {
      return null;
    }

    const claimed = await client.query<QaRunRecord>(
      `
        update qa_runs
        set status = 'preparing_repo', started_at = coalesce(started_at, now()), updated_at = now()
        where id = $1
        returning *
      `,
      [run.rows[0].id]
    );

    return claimed.rows[0];
  });
}

export async function updateRunStatus(
  runId: string,
  status: QaRunStatus,
  extras: {
    currentIteration?: number;
    errorMessage?: string | null;
    repoDigest?: RepoDigest | null;
    finalReport?: FinalReport | null;
    finished?: boolean;
  } = {}
) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set status = $2,
          current_iteration = coalesce($3, current_iteration),
          latest_error = coalesce($4, latest_error),
          repo_digest = coalesce($5::jsonb, repo_digest),
          final_report = coalesce($6::jsonb, final_report),
          finished_at = case when $7 then now() else finished_at end,
          updated_at = now()
      where id = $1
      returning *
    `,
    [
      runId,
      status,
      extras.currentIteration ?? null,
      extras.errorMessage ?? null,
      extras.repoDigest ? JSON.stringify(extras.repoDigest) : null,
      extras.finalReport ? JSON.stringify(extras.finalReport) : null,
      extras.finished ?? false
    ]
  );

  return result.rows[0];
}

export async function createIteration(
  runId: string,
  iterationNumber: number,
  goal: string,
  retryCount = 0
) {
  const result = await query<QaIterationRecord>(
    `
      insert into qa_iterations (run_id, iteration_number, goal, retry_count)
      values ($1, $2, $3, $4)
      returning *
    `,
    [runId, iterationNumber, goal, retryCount]
  );

  return result.rows[0];
}

export async function markIterationCompleted(
  iterationId: string,
  tinyfish: TinyFishExecutionResult,
  evaluation: AiIterationEvaluation
) {
  const result = await query<QaIterationRecord>(
    `
      update qa_iterations
      set tinyfish_run_id = $2,
          tinyfish_status = $3,
          tinyfish_streaming_url = $4,
          tinyfish_result = $5::jsonb,
          ai_evaluation = $6::jsonb,
          completed_at = now()
      where id = $1
      returning *
    `,
    [
      iterationId,
      tinyfish.runId,
      tinyfish.status,
      tinyfish.streamingUrl,
      JSON.stringify(tinyfish.rawPayload),
      JSON.stringify(evaluation)
    ]
  );

  return result.rows[0];
}

export async function markIterationFailed(
  iterationId: string,
  tinyfish: TinyFishExecutionResult
) {
  const result = await query<QaIterationRecord>(
    `
      update qa_iterations
      set tinyfish_run_id = $2,
          tinyfish_status = $3,
          tinyfish_streaming_url = $4,
          tinyfish_result = $5::jsonb,
          completed_at = now()
      where id = $1
      returning *
    `,
    [
      iterationId,
      tinyfish.runId,
      tinyfish.status,
      tinyfish.streamingUrl,
      JSON.stringify(tinyfish.rawPayload)
    ]
  );

  return result.rows[0];
}

export async function insertArtifacts(
  client: PoolClient,
  artifacts: Array<{
    runId: string;
    iterationId: string | null;
    kind: string;
    path: string;
    publicUrl: string | null;
    sourceUrl: string | null;
    mimeType: string | null;
    meta: Record<string, unknown> | null;
  }>
) {
  const inserted: QaArtifactRecord[] = [];

  for (const artifact of artifacts) {
    const result = await client.query<QaArtifactRecord>(
      `
        insert into qa_artifacts
          (run_id, iteration_id, kind, path, public_url, source_url, mime_type, meta)
        values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
        returning *
      `,
      [
        artifact.runId,
        artifact.iterationId,
        artifact.kind,
        artifact.path,
        artifact.publicUrl,
        artifact.sourceUrl,
        artifact.mimeType,
        artifact.meta ? JSON.stringify(artifact.meta) : null
      ]
    );

    inserted.push(result.rows[0]);
  }

  return inserted;
}

export async function insertFindings(
  client: PoolClient,
  findings: Array<{
    runId: string;
    iterationId: string | null;
    title: string;
    summary: string;
    severity: string;
    pageUrl: string | null;
    reproductionSteps: string;
    screenshotArtifactId: string | null;
    dedupeKey: string;
    aiConfidence: number | null;
    meta: Record<string, unknown> | null;
  }>
) {
  for (const finding of findings) {
    await client.query(
      `
        insert into qa_findings
          (
            run_id,
            iteration_id,
            title,
            summary,
            severity,
            page_url,
            reproduction_steps,
            screenshot_artifact_id,
            dedupe_key,
            ai_confidence,
            meta
          )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
        
        on conflict (run_id, dedupe_key) do update
        set summary = excluded.summary,
            severity = excluded.severity,
            page_url = excluded.page_url,
            reproduction_steps = excluded.reproduction_steps,
            screenshot_artifact_id = coalesce(excluded.screenshot_artifact_id, qa_findings.screenshot_artifact_id),
            ai_confidence = excluded.ai_confidence,
            meta = excluded.meta
      `,
      [
        finding.runId,
        finding.iterationId,
        finding.title,
        finding.summary,
        finding.severity,
        finding.pageUrl,
        finding.reproductionSteps,
        finding.screenshotArtifactId,
        finding.dedupeKey,
        finding.aiConfidence,
        finding.meta ? JSON.stringify(finding.meta) : null
      ]
    );
  }
}

export async function insertNetworkEvents(
  client: PoolClient,
  events: Array<{
    runId: string;
    iterationId: string | null;
    requestUrl: string;
    method: string | null;
    statusCode: number | null;
    ok: boolean | null;
    resourceType: string | null;
    meta: Record<string, unknown> | null;
  }>
) {
  for (const event of events) {
    await client.query(
      `
        insert into qa_network_events
          (run_id, iteration_id, request_url, method, status_code, ok, resource_type, meta)
        values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
      `,
      [
        event.runId,
        event.iterationId,
        event.requestUrl,
        event.method,
        event.statusCode,
        event.ok,
        event.resourceType,
        event.meta ? JSON.stringify(event.meta) : null
      ]
    );
  }
}

export async function persistIterationOutputs(params: {
  runId: string;
  iterationId: string;
  artifacts: Array<{
    kind: string;
    path: string;
    publicUrl: string | null;
    sourceUrl: string | null;
    mimeType: string | null;
    meta: Record<string, unknown> | null;
  }>;
  findings: Array<{
    title: string;
    summary: string;
    severity: string;
    pageUrl: string | null;
    reproductionSteps: string;
    screenshotArtifactId: string | null;
    dedupeKey: string;
    aiConfidence: number | null;
    meta: Record<string, unknown> | null;
  }>;
  networkEvents: Array<{
    requestUrl: string;
    method: string | null;
    statusCode: number | null;
    ok: boolean | null;
    resourceType: string | null;
    meta: Record<string, unknown> | null;
  }>;
}) {
  await withTransaction(async (client) => {
    const insertedArtifacts = await insertArtifacts(
      client,
      params.artifacts.map((artifact) => ({
        ...artifact,
        iterationId: params.iterationId,
        runId: params.runId
      }))
    );

    await insertFindings(
      client,
      params.findings.map((finding) => {
        const artifactPath =
          finding.meta && typeof finding.meta.artifactPath === "string"
            ? finding.meta.artifactPath
            : null;

        return {
          ...finding,
          screenshotArtifactId:
            finding.screenshotArtifactId ??
            insertedArtifacts.find((artifact) => artifact.path === artifactPath)?.id ??
            null,
          iterationId: params.iterationId,
          runId: params.runId
        };
      })
    );

    await insertNetworkEvents(
      client,
      params.networkEvents.map((event) => ({
        ...event,
        iterationId: params.iterationId,
        runId: params.runId
      }))
    );

    return insertedArtifacts;
  });
}
