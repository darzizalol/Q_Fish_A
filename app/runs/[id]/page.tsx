import Link from "next/link";
import { notFound } from "next/navigation";

import { AiCommentaryPanel } from "@/components/ai-commentary-panel";
import { BugTimeline } from "@/components/bug-timeline";
import { NetworkIssuesTable } from "@/components/network-issues-table";
import { ReportSummary } from "@/components/report-summary";
import { RunStatusTerminal } from "@/components/run-status-terminal";
import { ScreenshotGallery } from "@/components/screenshot-gallery";
import { getRunDetail } from "@/lib/db/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function RunDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getRunDetail(id).catch(() => null);

  if (!detail) {
    notFound();
  }

  return (
    <main className="shell">
      <nav className="nav">
        <Link href="/">Q Fish A</Link>
        <Link href="/runs">Runs</Link>
      </nav>

      <div className="stack">
        <div className="card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Run detail</p>
              <h1 className="page-title">{detail.run.target_url}</h1>
              <p className="muted mono">{detail.run.github_url}</p>
            </div>
            <span className={`status ${detail.run.status}`}>
              {detail.run.status.replace("_", " ")}
            </span>
          </div>
          {detail.run.latest_error ? <p>{detail.run.latest_error}</p> : null}
        </div>

        <ReportSummary detail={detail} />
        <RunStatusTerminal initialDetail={detail} />

        <div className="detail-grid">
          <BugTimeline findings={detail.findings} iterations={detail.iterations} />
          <AiCommentaryPanel iterations={detail.iterations} />
        </div>

        <ScreenshotGallery artifacts={detail.artifacts} findings={detail.findings} />

        <div className="detail-grid">
          <NetworkIssuesTable networkEvents={detail.networkEvents} />
          <div className="panel">
            <h2>Findings</h2>
            {!detail.findings.length ? (
              <div className="empty">No confirmed findings yet.</div>
            ) : (
              <div className="table">
                {detail.findings.map((finding) => (
                  <article className="card" key={finding.id}>
                    <div className="card-header">
                      <strong>{finding.title}</strong>
                      <span className={`severity ${finding.severity}`}>
                        {finding.severity}
                      </span>
                    </div>
                    <p>{finding.summary}</p>
                    <p className="muted">Repro: {finding.reproduction_steps}</p>
                    {finding.page_url ? (
                      <p className="muted mono">{finding.page_url}</p>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <details>
            <summary className="raw-report-summary">
              <h2 className="raw-report-title">Raw report payload</h2>
            </summary>
            <pre className="code-block">
              {JSON.stringify(
                {
                  finalReport: detail.run.final_report,
                  iterations: detail.iterations.map((iteration) => ({
                    aiEvaluation: iteration.ai_evaluation,
                    iteration: iteration.iteration_number,
                    tinyfishResult: iteration.tinyfish_result
                  })),
                  repoDigest: detail.run.repo_digest
                },
                null,
                2
              )}
            </pre>
          </details>
        </div>
      </div>
    </main>
  );
}
