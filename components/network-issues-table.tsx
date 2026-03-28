import type { QaNetworkEventRecord } from "@/lib/qa/types";

export function NetworkIssuesTable({
  networkEvents
}: {
  networkEvents: QaNetworkEventRecord[];
}) {
  if (!networkEvents.length) {
    return (
      <div className="panel">
        <h2>Network issues</h2>
        <div className="empty">No network anomalies were stored for this run.</div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h2>Network issues</h2>
      <div className="table">
        {networkEvents.map((event) => (
          <article className="card" key={event.id}>
            <div className="card-header">
              <strong>{event.request_url}</strong>
              <span className={`severity ${event.status_code && event.status_code >= 500 ? "critical" : "medium"}`}>
                {event.status_code ?? "unknown"}
              </span>
            </div>
            <div className="card-meta muted">
              <span>{event.method ?? "GET"}</span>
              <span>{event.resource_type ?? "unknown"}</span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
