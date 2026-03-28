import type { QaIterationRecord } from "@/lib/qa/types";

export function AiCommentaryPanel({
  iterations
}: {
  iterations: QaIterationRecord[];
}) {
  return (
    <div className="panel">
      <h2>AI commentary</h2>
      <div className="timeline">
        {iterations.map((iteration) => (
          <article className="card" key={iteration.id}>
            <div className="card-header">
              <strong>Iteration {iteration.iteration_number}</strong>
              <span className="muted">
                Confidence {iteration.ai_evaluation?.confidence ?? "n/a"}
              </span>
            </div>
            <p>{iteration.ai_evaluation?.iterationSummary ?? "No evaluation available."}</p>
            {iteration.ai_evaluation?.falsePositives?.length ? (
              <p className="muted">
                False positives:{" "}
                {iteration.ai_evaluation.falsePositives
                  .map((item) => item.title)
                  .join(", ")}
              </p>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
