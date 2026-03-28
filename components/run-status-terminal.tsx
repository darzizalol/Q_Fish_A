"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { getPhaseLabel, shouldAutoPoll } from "@/lib/qa/live-status";
import type { QaRunDetail, QaRunEventRecord } from "@/lib/qa/types";

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function formatElapsed(ms: number | null) {
  if (ms === null) {
    return "n/a";
  }

  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}m ${seconds}s`;
}

function uniquePhaseKeys(detail: QaRunDetail) {
  const phaseKeys = detail.events.map((event) => event.phase_key);

  if (detail.liveStatus.currentPhase) {
    phaseKeys.push(detail.liveStatus.currentPhase);
  }

  return Array.from(new Set(phaseKeys));
}

function eventStateForPhase(detail: QaRunDetail, phaseKey: string) {
  const matchingEvents = detail.events.filter((event) => event.phase_key === phaseKey);
  const latest = matchingEvents.at(-1);

  if (!latest && detail.liveStatus.currentPhase === phaseKey) {
    return detail.liveStatus.isStuck ? "failed" : "started";
  }

  if (!latest) {
    return "info";
  }

  if (detail.liveStatus.isStuck && detail.liveStatus.currentPhase === phaseKey) {
    return "failed";
  }

  return latest.state;
}

function canCancel(detail: QaRunDetail) {
  return (
    detail.run.status === "queued" ||
    detail.run.status === "preparing_repo" ||
    detail.run.status === "running" ||
    detail.liveStatus.isStuck
  );
}

function canRetry(detail: QaRunDetail) {
  return (
    detail.run.status === "completed" ||
    detail.run.status === "failed" ||
    detail.run.status === "cancelled"
  );
}

function terminalLines(detail: QaRunDetail) {
  const lines = [...detail.events];

  if (detail.liveStatus.isStuck && detail.liveStatus.stuckReason) {
    lines.push({
      created_at: detail.run.updated_at,
      error_code: "stuck",
      error_detail: detail.liveStatus.stuckReason,
      id: `stuck-${detail.run.id}`,
      iteration_number: detail.run.current_iteration || null,
      message: detail.liveStatus.stuckReason,
      meta: null,
      phase_key: detail.liveStatus.currentPhase ?? "unknown",
      provider: "system",
      run_id: detail.run.id,
      state: "failed"
    } satisfies QaRunEventRecord);
  }

  return lines;
}

export function RunStatusTerminal({ initialDetail }: { initialDetail: QaRunDetail }) {
  const router = useRouter();
  const [detail, setDetail] = useState(initialDetail);
  const [pendingAction, setPendingAction] = useState<"cancel" | "retry" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  refreshRef.current = async () => {
    const response = await fetch(`/api/runs/${detail.run.id}`, { cache: "no-store" });

    if (!response.ok) {
      return;
    }

    const payload = (await response.json()) as { data?: QaRunDetail };

    if (payload.data !== undefined) {
      const nextDetail = payload.data;
      startTransition(() => {
        setDetail(nextDetail);
      });
    }
  };

  useEffect(() => {
    if (!shouldAutoPoll(detail)) {
      return;
    }

    const interval = window.setInterval(() => {
      void refreshRef.current();
    }, 3000);

    return () => window.clearInterval(interval);
  }, [detail]);

  async function handleCancel() {
    setPendingAction("cancel");
    setActionError(null);

    try {
      const response = await fetch(`/api/runs/${detail.run.id}/cancel`, {
        method: "POST"
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to cancel this run.");
      }

      await refreshRef.current();
      router.refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to cancel this run.");
    } finally {
      setPendingAction(null);
    }
  }

  async function handleRetry() {
    setPendingAction("retry");
    setActionError(null);

    try {
      const response = await fetch(`/api/runs/${detail.run.id}/retry`, {
        method: "POST"
      });
      const payload = (await response.json()) as {
        error?: string;
        existingRunId?: string;
        id?: string;
      };

      if (response.status === 409 && payload.existingRunId) {
        router.push(`/runs/${payload.existingRunId}`);
        router.refresh();
        return;
      }

      if (!response.ok || !payload.id) {
        throw new Error(payload.error ?? "Unable to retry this run.");
      }

      router.push(`/runs/${payload.id}`);
      router.refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to retry this run.");
    } finally {
      setPendingAction(null);
    }
  }

  const phases = uniquePhaseKeys(detail);
  const lines = terminalLines(detail);

  return (
    <section className="panel">
      <div className="card-header">
        <div>
          <h2>Run terminal</h2>
          <p className="muted">
            Tracking the active workflow phase, provider responses, and stuck detection in
            near real time.
          </p>
        </div>
        <div className="button-row">
          {canCancel(detail) ? (
            <button
              className="button-secondary"
              disabled={pendingAction !== null}
              onClick={handleCancel}
              type="button"
            >
              {pendingAction === "cancel" ? "Cancelling..." : "Cancel run"}
            </button>
          ) : null}
          {canRetry(detail) ? (
            <button
              className="button"
              disabled={pendingAction !== null}
              onClick={handleRetry}
              type="button"
            >
              {pendingAction === "retry" ? "Retrying..." : "Retry run"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="terminal-summary-grid">
        <div className="summary-card">
          <p className="muted">Current phase</p>
          <strong>{detail.liveStatus.currentPhaseLabel ?? "Waiting"}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Current iteration</p>
          <strong>{detail.liveStatus.currentIteration}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Phase elapsed</p>
          <strong>{formatElapsed(detail.liveStatus.phaseElapsedMs)}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Heartbeat</p>
          <strong>
            {detail.liveStatus.lastHeartbeatAt
              ? formatTimestamp(detail.liveStatus.lastHeartbeatAt)
              : "n/a"}
          </strong>
        </div>
      </div>

      <div className="phase-rail">
        {phases.map((phaseKey) => {
          const phaseState = eventStateForPhase(detail, phaseKey);
          const isCurrent = detail.liveStatus.currentPhase === phaseKey;

          return (
            <article className={`phase-chip ${isCurrent ? "current" : ""}`} key={phaseKey}>
              <span className={`status ${phaseState === "completed" ? "completed" : phaseState === "failed" ? "failed" : phaseState === "cancelled" ? "cancelled" : "running"}`}>
                {phaseState}
              </span>
              <strong>{getPhaseLabel(phaseKey)}</strong>
            </article>
          );
        })}
      </div>

      <div className="terminal-expand-row">
        <button
          className="terminal-expand-btn"
          onClick={() => setIsExpanded((v) => !v)}
          type="button"
        >
          {isExpanded ? "Collapse" : "Expand"}
        </button>
      </div>

      <div className={`terminal-shell${isExpanded ? " expanded" : ""}`}>
        {lines.length ? (
          lines.map((event) => (
            <div className="terminal-line" key={event.id}>
              <span className="terminal-time" data-label="Time">{formatTimestamp(event.created_at)}</span>
              <span className="terminal-phase" data-label="Phase">{getPhaseLabel(event.phase_key)}</span>
              <span className={`terminal-badge ${event.state}`} data-label="State">{event.state}</span>
              <span className="terminal-provider" data-label="Provider">{event.provider}</span>
              <span className="terminal-message" data-label="Message">
                {event.message}
                {event.error_detail ? ` (${event.error_detail})` : ""}
              </span>
            </div>
          ))
        ) : (
          <div className="empty">No terminal events have been recorded yet.</div>
        )}
      </div>

      {detail.liveStatus.isStuck ? (
        <p className="terminal-alert">
          Stuck detected: {detail.liveStatus.stuckReason ?? "No heartbeat received."}
        </p>
      ) : null}
      {actionError ? <p className="terminal-alert">{actionError}</p> : null}
    </section>
  );
}
