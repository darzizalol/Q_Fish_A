import test from "node:test";
import assert from "node:assert/strict";

import { createRunSchema } from "@/lib/validation/run";

test("createRunSchema accepts valid public URLs", () => {
  const parsed = createRunSchema.parse({
    githubUrl: "https://github.com/vercel/next.js",
    targetUrl: "https://example.com"
  });

  assert.equal(parsed.githubUrl, "https://github.com/vercel/next.js");
});

test("createRunSchema rejects blob links", () => {
  assert.throws(() =>
    createRunSchema.parse({
      githubUrl: "https://github.com/vercel/next.js/blob/main/README.md",
      targetUrl: "https://example.com"
    })
  );
});
