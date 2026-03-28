import test from "node:test";
import assert from "node:assert/strict";

import { fallbackFinalReport, summarizeSeverity } from "@/lib/qa/report";
import type { QaFindingRecord } from "@/lib/qa/types";

const findings: QaFindingRecord[] = [
  {
    ai_confidence: 0.9,
    created_at: new Date().toISOString(),
    dedupe_key: "checkout-button",
    id: "1",
    iteration_id: "iter-1",
    meta: null,
    page_url: "https://example.com/cart",
    reproduction_steps: "Open cart and click checkout.",
    run_id: "run-1",
    screenshot_artifact_id: null,
    severity: "high",
    summary: "Checkout button does nothing.",
    title: "Dead checkout CTA"
  },
  {
    ai_confidence: 0.8,
    created_at: new Date().toISOString(),
    dedupe_key: "hero-overlap",
    id: "2",
    iteration_id: "iter-1",
    meta: null,
    page_url: "https://example.com",
    reproduction_steps: "Load the homepage on a narrow viewport.",
    run_id: "run-1",
    screenshot_artifact_id: null,
    severity: "medium",
    summary: "Hero text overlaps the screenshot.",
    title: "Hero overlap"
  }
];

test("summarizeSeverity counts every finding", () => {
  const summary = summarizeSeverity(findings);

  assert.deepEqual(summary, {
    critical: 0,
    high: 1,
    low: 0,
    medium: 1
  });
});

test("fallbackFinalReport carries totals forward", () => {
  const report = fallbackFinalReport(findings);

  assert.equal(report.totalFindings, 2);
  assert.equal(report.severityBreakdown.high, 1);
});
