"use client";

import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";

export function RunForm() {
  const router = useRouter();
  const [targetUrl, setTargetUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const response = await fetch("/api/runs", {
        body: JSON.stringify({ githubUrl, targetUrl }),
        headers: {
          "Content-Type": "application/json"
        },
        method: "POST"
      });

      const payload = (await response.json()) as {
        error?: string;
        existingRunId?: string;
        id?: string;
      };

      if (response.status === 409 && payload.existingRunId) {
        startTransition(() => {
          router.push(`/runs/${payload.existingRunId}`);
          router.refresh();
        });
        return;
      }

      if (!response.ok || !payload.id) {
        throw new Error(payload.error ?? "Unable to queue the run.");
      }

      startTransition(() => {
        router.push(`/runs/${payload.id}`);
        router.refresh();
      });
    } catch (submissionError) {
      setError(
        submissionError instanceof Error
          ? submissionError.message
          : "Unable to queue the run."
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="run-form hero-panel" onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="target-url">Target webpage URL</label>
        <input
          id="target-url"
          onChange={(event) => setTargetUrl(event.target.value)}
          placeholder="https://example.com"
          required
          type="url"
          value={targetUrl}
        />
      </div>
      <div className="field">
        <label htmlFor="github-url">Frontend GitHub repository</label>
        <input
          id="github-url"
          onChange={(event) => setGithubUrl(event.target.value)}
          placeholder="https://github.com/org/repo"
          required
          type="url"
          value={githubUrl}
        />
      </div>
      <div className="button-row">
        <button className="button" disabled={pending} type="submit">
          {pending ? "Queueing run..." : "Launch chaotic QA"}
        </button>
        <a className="button-secondary" href="/runs">
          View previous runs
        </a>
      </div>
      {error ? <p className="muted">{error}</p> : null}
    </form>
  );
}
