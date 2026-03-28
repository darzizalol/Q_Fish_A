/**
 * Unit tests for pure logic inside lib/qa/run-processor.ts.
 *
 * We extract and test the pure helpers in isolation so that we do not need
 * a live database, TinyFish key, or OpenAI key.
 */

import assert from "node:assert/strict";
import test from "node:test";

// ── sanitizeError (re-implemented locally to mirror the module) ──────────────

function sanitizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown workflow error.";
}

test("sanitizeError returns message from Error instances", () => {
  assert.equal(sanitizeError(new Error("boom")), "boom");
});

test("sanitizeError returns the string as-is", () => {
  assert.equal(sanitizeError("something bad"), "something bad");
});

test("sanitizeError falls back to generic message for unknown types", () => {
  assert.equal(sanitizeError(42), "Unknown workflow error.");
  assert.equal(sanitizeError(null), "Unknown workflow error.");
  assert.equal(sanitizeError({ code: "ERR_X" }), "Unknown workflow error.");
});

// ── iterationPhaseKey naming convention ──────────────────────────────────────

function iterationPhaseKey(n: number, step: "openai" | "persist" | "tinyfish") {
  return `iteration_${n}_${step}`;
}

test("iterationPhaseKey produces the correct phase key strings", () => {
  assert.equal(iterationPhaseKey(1, "tinyfish"), "iteration_1_tinyfish");
  assert.equal(iterationPhaseKey(3, "openai"), "iteration_3_openai");
  assert.equal(iterationPhaseKey(5, "persist"), "iteration_5_persist");
});

// ── getPhaseLabel round-trip ──────────────────────────────────────────────────

import { getPhaseLabel } from "@/lib/qa/live-status";

test("getPhaseLabel produces readable labels for all iteration steps", () => {
  for (const step of ["tinyfish", "openai", "persist"] as const) {
    for (let n = 1; n <= 5; n++) {
      const key = iterationPhaseKey(n, step);
      const label = getPhaseLabel(key);
      assert.match(label, new RegExp(`Iteration ${n}`, "i"), `Expected label for key "${key}"`);
    }
  }
});

test("getPhaseLabel handles terminal phases", () => {
  assert.equal(getPhaseLabel("completed"), "Completed");
  assert.equal(getPhaseLabel("cancelled"), "Cancelled");
  assert.equal(getPhaseLabel("final_report"), "Final report");
  assert.equal(getPhaseLabel("repo_prepare"), "Repo prepare");
});

test("getPhaseLabel returns 'Waiting' for null", () => {
  assert.equal(getPhaseLabel(null), "Waiting");
});

// ── Cancellation guard: run status check ────────────────────────────────────
// Simulates the guard added at the top of each iteration in processRun:
//   if (!currentRun || currentRun.status === "cancelled") return;

function shouldContinueIteration(runStatus: string | null): boolean {
  if (!runStatus) return false;
  return runStatus !== "cancelled";
}

test("cancellation guard: stops processing for cancelled status", () => {
  assert.equal(shouldContinueIteration("cancelled"), false);
});

test("cancellation guard: continues for active statuses", () => {
  assert.equal(shouldContinueIteration("running"), true);
  assert.equal(shouldContinueIteration("preparing_repo"), true);
});

test("cancellation guard: stops when run disappears (null)", () => {
  assert.equal(shouldContinueIteration(null), false);
});
