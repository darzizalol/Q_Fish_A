import Link from "next/link";

import { RunForm } from "@/components/run-form";

export default function HomePage() {
  return (
    <main className="shell">
      <nav className="nav">
        <Link href="/">Q Fish A</Link>
        <Link href="/runs">Runs</Link>
      </nav>

      <section className="hero">
        <div className="hero-panel hero-copy">
          <span className="eyebrow">Autonomous Frontend QA</span>
          <h1>Point the agent at a URL and let it hunt for UI breakage.</h1>
          <p className="lead">
            Submit a target webpage and its public frontend repository. The worker drives
            TinyFish through five adversarial test loops, stores the evidence in
            Supabase, and assembles a visual report with AI commentary.
          </p>
          <div className="stats-grid">
            <div className="stat">
              <p className="muted">Iterations per run</p>
              <strong>5</strong>
            </div>
            <div className="stat">
              <p className="muted">Evidence types</p>
              <strong>DOM + logs</strong>
            </div>
            <div className="stat">
              <p className="muted">Storage target</p>
              <strong>Supabase</strong>
            </div>
          </div>
        </div>

        <RunForm />
      </section>
    </main>
  );
}
