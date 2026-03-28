import type { PoolClient } from "pg";

import { query, withTransaction } from "@/lib/db";
import { deriveLiveRunStatus } from "@/lib/qa/live-status";
import type {
  AiIterationEvaluation,
  FinalReport,
  QaArtifactRecord,
  QaFindingRecord,
  QaIterationRecord,
  QaRunDetail,
  QaRunEventRecord,
  QaRunEventProvider,
  QaRunEventState,
  QaRunRecord,
  QaRunStatus,
  QaNetworkEventRecord,
  RepoDigest,
  TinyFishExecutionResult
} from "@/lib/qa/types";

interface CreateRunParams {
  targetUrl: string;
  githubUrl: string;
  totalIterations: number;
}

type CreateRunResult =
  | { existingRunId: string; kind: "duplicate" }
  | { kind: "created"; run: QaRunRecord };

interface AppendRunEventParams {
  runId: string;
  iterationNumber?: number | null;
  phaseKey: string;
  state: QaRunEventState;
  message: string;
  provider: QaRunEventProvider;
  errorCode?: string | null;
  errorDetail?: string | null;
  meta?: Record<string, unknown> | null;
}

const ACTIVE_STATUSES = new Set<QaRunStatus>(["queued", "preparing_repo", "running"]);

export async function appendRunEvent(params: AppendRunEventParams) {
  const result = await query<QaRunEventRecord>(
    `
      insert into qa_run_events
        (
          run_id,
          iteration_number,
          phase_key,
          state,
          message,
          provider,
          error_code,
          error_detail,
          meta
        )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
      returning *
    `,
    [
      params.runId,
      params.iterationNumber ?? null,
      params.phaseKey,
      params.state,
      params.message,
      params.provider,
      params.errorCode ?? null,
      params.errorDetail ?? null,
      params.meta ? JSON.stringify(params.meta) : null
    ]
  );

  return result.rows[0];
}

export async function touchRunHeartbeat(
  runId: string,
  extras: { currentIteration?: number; currentPhase?: string | null } = {}
) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set current_iteration = coalesce($2, current_iteration),
          current_phase = coalesce($3, current_phase),
          last_heartbeat_at = now(),
          updated_at = now()
      where id = $1
      returning *
    `,
    [runId, extras.currentIteration ?? null, extras.currentPhase ?? null]
  );

  return result.rows[0];
}

export async function beginRunPhase(params: {
  runId: string;
  currentIteration?: number;
  message: string;
  phaseKey: string;
  provider: QaRunEventProvider;
  state?: QaRunStatus;
  meta?: Record<string, unknown> | null;
}) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set status = coalesce($2, status),
          current_phase = $3,
          current_iteration = coalesce($4, current_iteration),
          phase_started_at = now(),
          last_heartbeat_at = now(),
          stuck_at = null,
          stuck_reason = null,
          updated_at = now()
      where id = $1
      returning *
    `,
    [
      params.runId,
      params.state ?? null,
      params.phaseKey,
      params.currentIteration ?? null
    ]
  );

  await appendRunEvent({
    iterationNumber: params.currentIteration ?? null,
    message: params.message,
    meta: params.meta,
    phaseKey: params.phaseKey,
    provider: params.provider,
    runId: params.runId,
    state: "started"
  });

  return result.rows[0];
}

export async function heartbeatRunPhase(params: {
  runId: string;
  currentIteration?: number;
  message: string;
  phaseKey: string;
  provider: QaRunEventProvider;
  meta?: Record<string, unknown> | null;
}) {
  await touchRunHeartbeat(params.runId, {
    currentIteration: params.currentIteration,
    currentPhase: params.phaseKey
  });

  return appendRunEvent({
    iterationNumber: params.currentIteration ?? null,
    message: params.message,
    meta: params.meta,
    phaseKey: params.phaseKey,
    provider: params.provider,
    runId: params.runId,
    state: "heartbeat"
  });
}

export async function completeRunPhase(params: {
  runId: string;
  currentIteration?: number;
  message: string;
  phaseKey: string;
  provider: QaRunEventProvider;
  meta?: Record<string, unknown> | null;
}) {
  await touchRunHeartbeat(params.runId, {
    currentIteration: params.currentIteration,
    currentPhase: params.phaseKey
  });

  return appendRunEvent({
    iterationNumber: params.currentIteration ?? null,
    message: params.message,
    meta: params.meta,
    phaseKey: params.phaseKey,
    provider: params.provider,
    runId: params.runId,
    state: "completed"
  });
}

export async function failRunPhase(params: {
  runId: string;
  currentIteration?: number;
  message: string;
  phaseKey: string;
  provider: QaRunEventProvider;
  errorCode?: string | null;
  errorDetail?: string | null;
  meta?: Record<string, unknown> | null;
}) {
  await query(
    `
      update qa_runs
      set latest_error = $2,
          last_heartbeat_at = now(),
          updated_at = now()
      where id = $1
    `,
    [params.runId, params.message]
  );

  return appendRunEvent({
    errorCode: params.errorCode ?? null,
    errorDetail: params.errorDetail ?? null,
    iterationNumber: params.currentIteration ?? null,
    message: params.message,
    meta: params.meta,
    phaseKey: params.phaseKey,
    provider: params.provider,
    runId: params.runId,
    state: "failed"
  });
}

export async function markRunStuck(runId: string, reason: string) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set stuck_at = coalesce(stuck_at, now()),
          stuck_reason = $2,
          updated_at = now()
      where id = $1
      returning *
    `,
    [runId, reason]
  );

  return result.rows[0];
}

export async function createRun(params: CreateRunParams): Promise<CreateRunResult> {
  const duplicate = await query<{ id: string }>(
    `
      select id
      from qa_runs
      where target_url = $1
        and github_url = $2
        and status in ('queued', 'preparing_repo', 'running')
      order by created_at desc
      limit 1
    `,
    [params.targetUrl, params.githubUrl]
  );

  if (duplicate.rowCount) {
    return {
      existingRunId: duplicate.rows[0].id,
      kind: "duplicate"
    };
  }

  const result = await query<QaRunRecord>(
    `
      insert into qa_runs
        (
          target_url,
          github_url,
          total_iterations,
          current_phase,
          phase_started_at,
          last_heartbeat_at
        )
      values ($1, $2, $3, 'queued', now(), now())
      returning *
    `,
    [params.targetUrl, params.githubUrl, params.totalIterations]
  );

  const run = result.rows[0];

  await appendRunEvent({
    message: "Run queued and waiting for the worker to claim it.",
    phaseKey: "queued",
    provider: "system",
    runId: run.id,
    state: "started"
  });

  return {
    kind: "created",
    run
  };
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

async function maybePersistStuckState(run: QaRunRecord, events: QaRunEventRecord[]) {
  const liveStatus = deriveLiveRunStatus(run, events);

  if (liveStatus.isStuck && !run.stuck_at && ACTIVE_STATUSES.has(run.status)) {
    const updatedRun = await markRunStuck(
      run.id,
      liveStatus.stuckReason ?? "No heartbeat received from the active phase."
    );

    return {
      liveStatus: deriveLiveRunStatus(updatedRun, events),
      run: updatedRun
    };
  }

  return { liveStatus, run };
}

export async function getRunDetail(runId: string): Promise<QaRunDetail | null> {
  const [
    runResult,
    iterationResult,
    findingResult,
    artifactResult,
    networkResult,
    eventResult
  ] = await Promise.all([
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
    ),
    query<QaRunEventRecord>(
      `
        select *
        from qa_run_events
        where run_id = $1
        order by created_at asc
      `,
      [runId]
    )
  ]);

  if (!runResult.rowCount) {
    return null;
  }

  const resolved = await maybePersistStuckState(runResult.rows[0], eventResult.rows);

  return {
    artifacts: artifactResult.rows,
    events: eventResult.rows,
    findings: findingResult.rows,
    iterations: iterationResult.rows,
    liveStatus: resolved.liveStatus,
    networkEvents: networkResult.rows,
    run: resolved.run
  };
}

export async function cancelRun(runId: string) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set status = 'cancelled',
          current_phase = 'cancelled',
          last_heartbeat_at = now(),
          finished_at = now(),
          stuck_at = null,
          stuck_reason = null,
          updated_at = now()
      where id = $1
      returning *
    `,
    [runId]
  );

  if (!result.rowCount) {
    return null;
  }

  await appendRunEvent({
    message: "Run cancelled by the operator.",
    phaseKey: "cancelled",
    provider: "system",
    runId,
    state: "cancelled"
  });

  return result.rows[0];
}

export async function retryRun(runId: string) {
  const source = await getRun(runId);

  if (!source) {
    return null;
  }

  if (ACTIVE_STATUSES.has(source.status)) {
    throw new Error("Only completed, failed, or cancelled runs can be retried.");
  }

  const created = await createRun({
    githubUrl: source.github_url,
    targetUrl: source.target_url,
    totalIterations: source.total_iterations
  });

  if (created.kind !== "created") {
    return {
      existingRunId: created.existingRunId,
      kind: "duplicate" as const
    };
  }

  await appendRunEvent({
    message: "Retry run created from a previous execution.",
    meta: {
      sourceRunId: runId
    },
    phaseKey: "queued",
    provider: "system",
    runId: created.run.id,
    state: "info"
  });

  return {
    kind: "created" as const,
    run: created.run,
    sourceRunId: runId
  };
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
        set status = 'preparing_repo',
            started_at = coalesce(started_at, now()),
            last_heartbeat_at = now(),
            updated_at = now()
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
    currentPhase?: string | null;
    errorMessage?: string | null;
    finalReport?: FinalReport | null;
    finished?: boolean;
    repoDigest?: RepoDigest | null;
  } = {}
) {
  const result = await query<QaRunRecord>(
    `
      update qa_runs
      set status = $2,
          current_iteration = coalesce($3, current_iteration),
          current_phase = coalesce($4, current_phase),
          latest_error = case when $5::text is null then latest_error else $5::text end,
          repo_digest = coalesce($6::jsonb, repo_digest),
          final_report = coalesce($7::jsonb, final_report),
          last_heartbeat_at = now(),
          stuck_at = case when $8::boolean then null else stuck_at end,
          stuck_reason = case when $8::boolean then null else stuck_reason end,
          finished_at = case when $9::boolean then now() else finished_at end,
          updated_at = now()
      where id = $1
      returning *
    `,
    [
      runId,
      status,
      extras.currentIteration ?? null,
      extras.currentPhase ?? null,
      extras.errorMessage === undefined ? null : extras.errorMessage,
      extras.repoDigest ? JSON.stringify(extras.repoDigest) : null,
      extras.finalReport ? JSON.stringify(extras.finalReport) : null,
      status === "completed" || status === "failed" || status === "cancelled",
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

export async function updateIterationRuntime(
  iterationId: string,
  extras: {
    tinyfishRunId?: string | null;
    tinyfishStatus?: string | null;
    tinyfishStreamingUrl?: string | null;
  }
) {
  const result = await query<QaIterationRecord>(
    `
      update qa_iterations
      set tinyfish_run_id = coalesce($2, tinyfish_run_id),
          tinyfish_status = coalesce($3, tinyfish_status),
          tinyfish_streaming_url = coalesce($4, tinyfish_streaming_url)
      where id = $1
      returning *
    `,
    [
      iterationId,
      extras.tinyfishRunId ?? null,
      extras.tinyfishStatus ?? null,
      extras.tinyfishStreamingUrl ?? null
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
  });
}
