import type { QaRunDetail } from "@/lib/qa/types";
import { summarizeSeverity } from "@/lib/qa/report";

export function ReportSummary({ detail }: { detail: QaRunDetail }) {
  const severity = summarizeSeverity(detail.findings);
  const summary = detail.run.final_report;

  return (
    <>
      <div className="summary-grid">
        <div className="summary-card">
          <p className="muted">Run status</p>
          <strong>{detail.run.status}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Iterations</p>
          <strong>{detail.iterations.length}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Findings</p>
          <strong>{detail.findings.length}</strong>
        </div>
        <div className="summary-card">
          <p className="muted">Non-200 network events</p>
          <strong>{detail.networkEvents.filter((event) => event.status_code && event.status_code >= 400).length}</strong>
        </div>
      </div>

      <div className="panel">
        <div className="card-header">
          <div>
            <h2>Executive summary</h2>
            <p className="muted">
              Severity split: low {severity.low}, medium {severity.medium}, high {severity.high},
              critical {severity.critical}
            </p>
          </div>
        </div>
        <p>{summary?.executiveSummary ?? "Final report pending."}</p>
        {summary?.keyThemes?.length ? (
          <div className="inline-list">
            {summary.keyThemes.map((theme) => (
              <span className="severity medium" key={theme}>
                {theme}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
}
