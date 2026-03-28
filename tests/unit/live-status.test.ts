import assert from "node:assert/strict";
import test from "node:test";

import { deriveLiveRunStatus, getPhaseLabel } from "@/lib/qa/live-status";
import type { QaRunEventRecord, QaRunRecord } from "@/lib/qa/types";

function makeRun(overrides: Partial<QaRunRecord> = {}): QaRunRecord {
  return {
    created_at: new Date().toISOString(),
    current_iteration: 1,
    current_phase: "iteration_1_tinyfish",
    final_report: null,
    finished_at: null,
    github_url: "https://github.com/vercel/next.js",
    id: "run-1",
    last_heartbeat_at: new Date(Date.now() - 10_000).toISOString(),
    latest_error: null,
    phase_started_at: new Date(Date.now() - 20_000).toISOString(),
    repo_digest: null,
    started_at: new Date().toISOString(),
    status: "running",
    stuck_at: null,
    stuck_reason: null,
    target_url: "https://example.com",
    total_iterations: 5,
    updated_at: new Date().toISOString(),
    ...overrides
  };
}

function makeEvent(overrides: Partial<QaRunEventRecord> = {}): QaRunEventRecord {
  return {
    created_at: new Date().toISOString(),
    error_code: null,
    error_detail: null,
    id: "event-1",
    iteration_number: 1,
    message: "TinyFish completed.",
    meta: null,
    phase_key: "iteration_1_tinyfish",
    provider: "tinyfish",
    run_id: "run-1",
    state: "completed",
    ...overrides
  };
}

test("deriveLiveRunStatus reports completed phases from events", () => {
  const liveStatus = deriveLiveRunStatus(makeRun(), [makeEvent()]);

  assert.deepEqual(liveStatus.completedPhases, ["iteration_1_tinyfish"]);
  assert.equal(liveStatus.isStuck, false);
});

test("deriveLiveRunStatus marks stale active phase as stuck", () => {
  const liveStatus = deriveLiveRunStatus(
    makeRun({
      last_heartbeat_at: new Date(Date.now() - 240_000).toISOString()
    }),
    []
  );

  assert.equal(liveStatus.isStuck, true);
  assert.match(liveStatus.stuckReason ?? "", /No heartbeat received/i);
});

test("deriveLiveRunStatus does not mark queued runs stuck while waiting for worker", () => {
  const liveStatus = deriveLiveRunStatus(
    makeRun({
      status: "queued",
      current_phase: "queued",
      current_iteration: 0,
      last_heartbeat_at: new Date(Date.now() - 600_000).toISOString(),
      phase_started_at: new Date(Date.now() - 600_000).toISOString(),
      started_at: null
    }),
    []
  );

  assert.equal(liveStatus.isStuck, false);
  assert.equal(liveStatus.stuckReason, null);
});

test("getPhaseLabel formats iteration phase keys", () => {
  assert.equal(getPhaseLabel("iteration_2_openai"), "Iteration 2 openai");
  assert.equal(getPhaseLabel("repo_prepare"), "Repo prepare");
});
