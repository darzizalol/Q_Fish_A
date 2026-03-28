import type { QaArtifactRecord, QaFindingRecord } from "@/lib/qa/types";

export function ScreenshotGallery({
  artifacts,
  findings
}: {
  artifacts: QaArtifactRecord[];
  findings: QaFindingRecord[];
}) {
  const screenshots = artifacts.filter((artifact) => artifact.kind === "screenshot");

  return (
    <div className="panel">
      <h2>Screenshot evidence</h2>
      {!screenshots.length ? (
        <div className="empty">No screenshot artifacts were captured yet.</div>
      ) : (
        <div className="artifact-grid">
          {screenshots.map((artifact) => {
            const linkedFinding = findings.find(
              (finding) => finding.screenshot_artifact_id === artifact.id
            );

            return (
              <article className="card" key={artifact.id}>
                {artifact.public_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    alt={linkedFinding?.title ?? "QA screenshot"}
                    src={artifact.public_url}
                  />
                ) : (
                  <div className="empty">Stored artifact without a public URL</div>
                )}
                <div className="card-meta">
                  <strong>{linkedFinding?.title ?? "Unlinked screenshot"}</strong>
                  {linkedFinding ? (
                    <span className={`severity ${linkedFinding.severity}`}>
                      {linkedFinding.severity}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
