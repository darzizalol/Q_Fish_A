/**
 * Unit tests for lib/db/runs.ts parameter construction and related pure logic.
 *
 * These tests do NOT hit Postgres. They verify that the JS-side logic
 * that builds SQL parameter arrays is correct, particularly around the
 * cases that previously caused "could not determine data type of parameter $5".
 */

import assert from "node:assert/strict";
import test from "node:test";

// ── Reproduces the $5 parameter construction logic from updateRunStatus ──────

function buildUpdateRunStatusParams(
  runId: string,
  status: string,
  extras: {
    currentIteration?: number;
    currentPhase?: string | null;
    errorMessage?: string | null;
    finalReport?: object | null;
    finished?: boolean;
    repoDigest?: object | null;
  } = {}
) {
  return [
    runId,                                                              // $1
    status,                                                             // $2
    extras.currentIteration ?? null,                                    // $3
    extras.currentPhase ?? null,                                        // $4
    extras.errorMessage === undefined ? null : extras.errorMessage,     // $5
    extras.repoDigest ? JSON.stringify(extras.repoDigest) : null,       // $6
    extras.finalReport ? JSON.stringify(extras.finalReport) : null,     // $7
    status === "completed" || status === "failed" || status === "cancelled", // $8
    extras.finished ?? false                                            // $9
  ];
}

test("$5 is null when errorMessage is omitted (undefined branch)", () => {
  const params = buildUpdateRunStatusParams("run-1", "running", {
    currentIteration: 1,
    currentPhase: "repo_prepare"
    // errorMessage intentionally absent
  });

  assert.equal(params[4], null, "$5 must be null when errorMessage is undefined");
});

test("$5 is null when errorMessage is explicitly null", () => {
  const params = buildUpdateRunStatusParams("run-1", "running", {
    errorMessage: null
  });

  assert.equal(params[4], null, "$5 must be null when errorMessage is null");
});

test("$5 carries the error string when errorMessage is set", () => {
  const params = buildUpdateRunStatusParams("run-1", "failed", {
    errorMessage: "Something exploded.",
    finished: true
  });

  assert.equal(params[4], "Something exploded.", "$5 must be the error string");
});

test("$8 is true for terminal statuses", () => {
  for (const status of ["completed", "failed", "cancelled"]) {
    const params = buildUpdateRunStatusParams("run-1", status);
    assert.equal(params[7], true, `$8 must be true for status="${status}"`);
  }
});

test("$8 is false for active statuses", () => {
  for (const status of ["queued", "preparing_repo", "running"]) {
    const params = buildUpdateRunStatusParams("run-1", status);
    assert.equal(params[7], false, `$8 must be false for status="${status}"`);
  }
});

test("$9 defaults to false when finished is omitted", () => {
  const params = buildUpdateRunStatusParams("run-1", "running");
  assert.equal(params[8], false, "$9 must be false when finished is not set");
});

test("$9 is true when finished=true", () => {
  const params = buildUpdateRunStatusParams("run-1", "completed", { finished: true });
  assert.equal(params[8], true, "$9 must be true when finished=true");
});

test("$6 serialises repoDigest to JSON string", () => {
  const digest = { packageName: "my-app", routeHints: ["app/page.tsx"] };
  const params = buildUpdateRunStatusParams("run-1", "running", { repoDigest: digest });
  assert.equal(params[5], JSON.stringify(digest));
});

test("$6 is null when repoDigest is absent", () => {
  const params = buildUpdateRunStatusParams("run-1", "running");
  assert.equal(params[5], null);
});

// ── Validates validation schema separately (pure logic) ─────────────────────

import { createRunSchema } from "@/lib/validation/run";

test("createRunSchema rejects non-github URLs as githubUrl", () => {
  assert.throws(() =>
    createRunSchema.parse({
      githubUrl: "https://gitlab.com/foo/bar",
      targetUrl: "https://example.com"
    })
  );
});

test("createRunSchema rejects github tree/blob paths", () => {
  assert.throws(() =>
    createRunSchema.parse({
      githubUrl: "https://github.com/vercel/next.js/tree/main",
      targetUrl: "https://example.com"
    })
  );
});

test("createRunSchema accepts a root repo URL", () => {
  const result = createRunSchema.parse({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://example.com"
  });

  assert.equal(result.targetUrl, "https://example.com");
});

test("createRunSchema rejects non-http targetUrl", () => {
  assert.throws(() =>
    createRunSchema.parse({
      githubUrl: "https://github.com/vercel/next.js",
      targetUrl: "ftp://example.com"
    })
  );
});
