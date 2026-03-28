import Link from "next/link";

import type { QaRunRecord } from "@/lib/qa/types";

function formatDate(value: string | null) {
  if (!value) {
    return "Not started";
  }

  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

export function RunList({ runs }: { runs: QaRunRecord[] }) {
  if (!runs.length) {
    return <div className="panel empty">No runs yet. Submit a target URL to begin.</div>;
  }

  return (
    <div className="list">
      {runs.map((run) => (
        <Link className="card" href={`/runs/${run.id}`} key={run.id}>
          <div className="card-header">
            <div>
              <strong>{run.target_url}</strong>
              <p className="muted mono">{run.github_url}</p>
            </div>
            <span className={`status ${run.status}`}>{run.status.replace("_", " ")}</span>
          </div>
          <div className="grid-two">
            <div>
              <p className="muted">Iterations</p>
              <strong>{run.current_iteration} / {run.total_iterations}</strong>
            </div>
            <div>
              <p className="muted">Started</p>
              <strong>{formatDate(run.started_at ?? run.created_at)}</strong>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
