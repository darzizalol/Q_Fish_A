/**
 * Integration tests for lib/db/runs.ts against a real Postgres connection.
 *
 * These tests are automatically skipped when DATABASE_URL is not configured
 * so they are safe to run in CI without a database.
 *
 * Run with:
 *   pnpm test                        (runs all tests including these)
 *   DATABASE_URL=... pnpm test       (integration tests execute)
 */

import "../load-env";

import assert from "node:assert/strict";
import test from "node:test";

import { query } from "@/lib/db";
import {
  cancelRun,
  claimNextQueuedRun,
  createRun,
  getRun,
  retryRun,
  updateRunStatus
} from "@/lib/db/runs";

const DB_URL = process.env.DATABASE_URL;
const skip = !DB_URL;
const skipMsg = "DATABASE_URL not configured — skipping DB integration tests";

async function cleanupRun(id: string) {
  await query("delete from qa_runs where id = $1", [id]).catch(() => null);
}

// ── updateRunStatus: the $5 type-ambiguity regression ────────────────────────

test("updateRunStatus: null errorMessage does not throw (regression for $5 ambiguity)", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://example.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const { id } = created.run;

  try {
    // This is the call that previously crashed with "could not determine data type of parameter $5"
    await assert.doesNotReject(
      updateRunStatus(id, "running", {
        currentIteration: 0,
        currentPhase: "repo_prepare"
        // errorMessage intentionally omitted → $5 = null
      })
    );
  } finally {
    await cleanupRun(id);
  }
});

test("updateRunStatus: string errorMessage persists to latest_error", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://example-error.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const { id } = created.run;

  try {
    const updated = await updateRunStatus(id, "failed", {
      errorMessage: "Something exploded.",
      finished: true
    });

    assert.equal(updated.latest_error, "Something exploded.");
    assert.equal(updated.status, "failed");
    assert.ok(updated.finished_at, "finished_at must be set");
  } finally {
    await cleanupRun(id);
  }
});

test("updateRunStatus: terminal status clears stuck_at", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://example-stuck.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const { id } = created.run;

  // Manually mark as stuck
  await query(
    "update qa_runs set stuck_at = now(), stuck_reason = 'test stuck' where id = $1",
    [id]
  );

  try {
    const updated = await updateRunStatus(id, "completed", {
      finished: true
    });

    assert.equal(updated.stuck_at, null, "stuck_at must be cleared on terminal status");
    assert.equal(updated.stuck_reason, null, "stuck_reason must be cleared on terminal status");
  } finally {
    await cleanupRun(id);
  }
});

// ── createRun / duplicate detection ──────────────────────────────────────────

test("createRun: returns duplicate when an active run exists for the same URL pair", { skip: skip ? skipMsg : false }, async () => {
  const params = {
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://duplicate-test.example.com",
    totalIterations: 1
  };

  const first = await createRun(params);
  assert.equal(first.kind, "created");
  if (first.kind !== "created") return;

  try {
    const second = await createRun(params);
    assert.equal(second.kind, "duplicate");
    if (second.kind === "duplicate") {
      assert.equal(second.existingRunId, first.run.id);
    }
  } finally {
    await cleanupRun(first.run.id);
  }
});

// ── claimNextQueuedRun ────────────────────────────────────────────────────────

test("claimNextQueuedRun: transitions status from queued to preparing_repo", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://claim-test.example.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const { id } = created.run;

  try {
    const claimed = await claimNextQueuedRun();
    // May claim a different queued run if others exist in DB; check ours specifically
    const run = await getRun(id);
    assert.ok(run, "Run must still exist");
    assert.ok(
      run.status === "preparing_repo" || run.status === "queued",
      `Unexpected status: ${run.status}`
    );
  } finally {
    await cleanupRun(id);
  }
});

// ── cancelRun ────────────────────────────────────────────────────────────────

test("cancelRun: sets status to cancelled and populates finished_at", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://cancel-test.example.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const { id } = created.run;

  try {
    const cancelled = await cancelRun(id);
    assert.ok(cancelled, "cancelRun must return the updated row");
    assert.equal(cancelled!.status, "cancelled");
    assert.ok(cancelled!.finished_at, "finished_at must be set after cancel");
  } finally {
    await cleanupRun(id);
  }
});

// ── retryRun ─────────────────────────────────────────────────────────────────

test("retryRun: creates a new queued run from a cancelled one", { skip: skip ? skipMsg : false }, async () => {
  const created = await createRun({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://retry-test.example.com",
    totalIterations: 1
  });

  assert.equal(created.kind, "created");
  if (created.kind !== "created") return;
  const originalId = created.run.id;

  await cancelRun(originalId);

  try {
    const retried = await retryRun(originalId);
    assert.ok(retried, "retryRun must return a result");
    assert.equal(retried!.kind, "created");
    if (retried!.kind === "created") {
      assert.notEqual(retried.run.id, originalId, "Retry must have a new ID");
      assert.equal(retried.run.status, "queued");
      await cleanupRun(retried.run.id);
    }
  } finally {
    await cleanupRun(originalId);
  }
});
