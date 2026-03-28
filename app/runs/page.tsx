import Link from "next/link";

import { RunList } from "@/components/run-list";
import { listRuns } from "@/lib/db/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function RunsPage() {
  const runs = await listRuns().catch(() => []);

  return (
    <main className="shell">
      <nav className="nav">
        <Link href="/">Q Fish A</Link>
        <Link href="/runs">Runs</Link>
      </nav>
      <div className="stack">
        <div>
          <p className="eyebrow">Run History</p>
          <h1 className="page-title">Autonomous QA sessions</h1>
          <p className="lead">
            Review queued, running, failed, and completed runs from the Supabase-backed
            execution log.
          </p>
        </div>
        <RunList runs={runs} />
      </div>
    </main>
  );
}
