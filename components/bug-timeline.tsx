import type { QaFindingRecord, QaIterationRecord } from "@/lib/qa/types";

export function BugTimeline({
  findings,
  iterations
}: {
  findings: QaFindingRecord[];
  iterations: QaIterationRecord[];
}) {
  return (
    <div className="panel">
      <h2>Iteration timeline</h2>
      <div className="timeline">
        {iterations.map((iteration) => {
          const iterationFindings = findings.filter(
            (finding) => finding.iteration_id === iteration.id
          );

          return (
            <article className="card" key={iteration.id}>
              <div className="card-header">
                <div>
                  <strong>Iteration {iteration.iteration_number}</strong>
                  <p className="muted mono">{iteration.goal}</p>
                </div>
                <span className={`status ${iteration.tinyfish_status?.toLowerCase() === "completed" ? "completed" : "running"}`}>
                  {iteration.tinyfish_status ?? "pending"}
                </span>
              </div>
              <p>{iteration.ai_evaluation?.iterationSummary ?? "AI evaluation pending."}</p>
              <p className="muted">
                Next goal: {iteration.ai_evaluation?.nextGoal ?? "Not available yet"}
              </p>
              <div className="inline-list">
                {iterationFindings.map((finding) => (
                  <span className={`severity ${finding.severity}`} key={finding.id}>
                    {finding.title}
                  </span>
                ))}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
