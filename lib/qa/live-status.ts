import type {
  QaLiveRunStatus,
  QaRunDetail,
  QaRunEventRecord,
  QaRunRecord
} from "@/lib/qa/types";

const ACTIVE_RUN_STATUSES = new Set(["queued", "preparing_repo", "running"]);

function phaseThresholdMs(phaseKey: string | null) {
  if (!phaseKey || phaseKey === "queued") {
    return 30_000;
  }

  if (phaseKey === "repo_prepare") {
    return 120_000;
  }

  if (phaseKey.includes("_tinyfish")) {
    return 180_000;
  }

  if (phaseKey.includes("_openai")) {
    return 90_000;
  }

  if (phaseKey.includes("_persist") || phaseKey === "final_report") {
    return 60_000;
  }

  return 60_000;
}

export function getPhaseLabel(phaseKey: string | null) {
  if (!phaseKey) {
    return "Waiting";
  }

  if (phaseKey === "queued") {
    return "Queued";
  }

  if (phaseKey === "repo_prepare") {
    return "Repo prepare";
  }

  if (phaseKey === "final_report") {
    return "Final report";
  }

  if (phaseKey === "completed") {
    return "Completed";
  }

  if (phaseKey === "cancelled") {
    return "Cancelled";
  }

  const match = /^iteration_(\d+)_(tinyfish|openai|persist)$/.exec(phaseKey);

  if (match) {
    const [, iteration, step] = match;
    return `Iteration ${iteration} ${step}`;
  }

  return phaseKey.replaceAll("_", " ");
}

export function deriveLiveRunStatus(run: QaRunRecord, events: QaRunEventRecord[]): QaLiveRunStatus {
  const currentPhaseStartedAt = run.phase_started_at
    ? new Date(run.phase_started_at).getTime()
    : null;
  const lastHeartbeatAt = run.last_heartbeat_at
    ? new Date(run.last_heartbeat_at).getTime()
    : null;
  const now = Date.now();
  const isActive = ACTIVE_RUN_STATUSES.has(run.status);
  const isWaitingForWorkerClaim = run.status === "queued";
  const phaseElapsedMs = currentPhaseStartedAt ? now - currentPhaseStartedAt : null;
  const lastTouchMs = lastHeartbeatAt ?? currentPhaseStartedAt;
  const exceededThreshold =
    !isWaitingForWorkerClaim &&
    isActive &&
    lastTouchMs !== null &&
    now - lastTouchMs > phaseThresholdMs(run.current_phase);
  const completedPhases = events
    .filter((event) => event.state === "completed")
    .map((event) => event.phase_key);

  return {
    completedPhases: Array.from(new Set(completedPhases)),
    currentIteration: run.current_iteration,
    currentPhase: run.current_phase,
    currentPhaseLabel: getPhaseLabel(run.current_phase),
    isActive,
    isStuck:
      !isWaitingForWorkerClaim && Boolean(run.stuck_at || exceededThreshold),
    lastHeartbeatAt: run.last_heartbeat_at,
    phaseElapsedMs,
    stuckReason: isWaitingForWorkerClaim
      ? null
      : (run.stuck_reason ??
        (exceededThreshold && run.current_phase
          ? `No heartbeat received while ${getPhaseLabel(run.current_phase)} was running.`
          : null))
  };
}

export function isTerminalRunStatus(status: QaRunRecord["status"]) {
  return status === "completed" || status === "failed" || status === "cancelled";
}

export function shouldAutoPoll(detail: QaRunDetail) {
  return !isTerminalRunStatus(detail.run.status) || detail.liveStatus.isStuck;
}
