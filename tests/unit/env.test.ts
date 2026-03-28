import assert from "node:assert/strict";
import test from "node:test";

import { normalizeOptionalEnvValue } from "@/lib/env";

test("normalizeOptionalEnvValue converts empty strings to undefined", () => {
  assert.equal(normalizeOptionalEnvValue(""), undefined);
  assert.equal(normalizeOptionalEnvValue("   "), undefined);
});

test("normalizeOptionalEnvValue preserves non-empty strings", () => {
  assert.equal(normalizeOptionalEnvValue("token"), "token");
  assert.equal(normalizeOptionalEnvValue("  token  "), "token");
});
