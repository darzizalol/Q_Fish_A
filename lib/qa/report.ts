import type {
  FinalReport,
  FindingSeverity,
  QaArtifactRecord,
  QaFindingRecord,
  TinyFishExecutionResult
} from "@/lib/qa/types";

export function extractArtifactCandidates(execution: TinyFishExecutionResult) {
  const screenshots = new Set<string>();
  const networkEvents: Array<{
    meta: Record<string, unknown>;
    method: string | null;
    ok: boolean | null;
    requestUrl: string;
    resourceType: string | null;
    statusCode: number | null;
  }> = [];

  const visit = (value: unknown) => {
    if (!value) {
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }

    if (typeof value !== "object") {
      return;
    }

    const record = value as Record<string, unknown>;

    for (const [key, inner] of Object.entries(record)) {
      if (
        typeof inner === "string" &&
        /^https?:\/\//.test(inner) &&
        (key.toLowerCase().includes("screenshot") ||
          inner.includes(".png") ||
          inner.includes(".jpg") ||
          inner.includes(".jpeg"))
      ) {
        screenshots.add(inner);
      }

      if (
        typeof inner === "object" &&
        inner &&
        ("status" in inner || "status_code" in inner) &&
        ("url" in inner || "request_url" in inner)
      ) {
        const network = inner as Record<string, unknown>;
        const statusCode = Number(network.status_code ?? network.status ?? 0) || null;
        networkEvents.push({
          meta: network,
          method:
            typeof network.method === "string" ? network.method : null,
          ok:
            typeof network.ok === "boolean"
              ? network.ok
              : statusCode !== null
                ? statusCode >= 200 && statusCode < 300
                : null,
          requestUrl:
            typeof network.request_url === "string"
              ? network.request_url
              : typeof network.url === "string"
                ? network.url
                : "unknown",
          resourceType:
            typeof network.resource_type === "string" ? network.resource_type : null,
          statusCode
        });
      }

      visit(inner);
    }
  };

  visit(execution.rawPayload);

  return {
    networkEvents,
    screenshotUrls: Array.from(screenshots)
  };
}

export function summarizeSeverity(findings: QaFindingRecord[]): Record<FindingSeverity, number> {
  return findings.reduce<Record<FindingSeverity, number>>(
    (acc, finding) => {
      acc[finding.severity] += 1;
      return acc;
    },
    { critical: 0, high: 0, low: 0, medium: 0 }
  );
}

export function findMatchingArtifact(
  hint: string | null,
  artifacts: QaArtifactRecord[]
) {
  if (!hint) {
    return null;
  }

  const normalizedHint = hint.toLowerCase();

  return (
    artifacts.find((artifact) =>
      [artifact.path, artifact.public_url, artifact.source_url]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(normalizedHint))
    ) ?? null
  );
}

export function fallbackFinalReport(findings: QaFindingRecord[]): FinalReport {
  const severityBreakdown = summarizeSeverity(findings);

  return {
    executiveSummary:
      findings.length > 0
        ? `The autonomous QA run surfaced ${findings.length} likely frontend issues across the target flows.`
        : "The autonomous QA run completed without any confirmed frontend issues.",
    keyThemes:
      findings.length > 0
        ? Array.from(new Set(findings.map((finding) => finding.title))).slice(0, 5)
        : ["No confirmed issues"],
    recommendedNextSteps:
      findings.length > 0
        ? [
            "Fix the highest-severity findings first.",
            "Re-run the autonomous QA workflow after patches land.",
            "Add regression coverage for the affected UI paths."
          ]
        : ["Expand the test prompt to cover more user flows and edge cases."],
    severityBreakdown,
    totalFindings: findings.length
  };
}
