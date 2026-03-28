import test from "node:test";
import assert from "node:assert/strict";

import { buildFollowUpTinyFishGoal, buildInitialTinyFishGoal } from "@/lib/prompts/tinyfish";

test("initial prompt contains the chaotic tester persona", () => {
  const prompt = buildInitialTinyFishGoal({
    repoDigest: null,
    targetUrl: "https://example.com"
  });

  assert.match(prompt, /chaotic Frontend QA Engineer/i);
  assert.match(prompt, /https:\/\/example\.com/);
});

test("follow-up prompt references the refined goal", () => {
  const prompt = buildFollowUpTinyFishGoal({
    iterationNumber: 3,
    nextGoal: "Stress the pricing modal and checkout edge cases.",
    previousGoal: "Test the homepage CTA."
  });

  assert.match(prompt, /pricing modal/i);
  assert.match(prompt, /iteration 3/i);
});
