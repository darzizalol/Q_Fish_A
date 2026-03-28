/**
 * Simulates one full iteration of the QA workflow for a given URL.
 *
 * Does NOT touch the database. Runs the real pipeline:
 *   1. GitHub repo clone + digest
 *   2. TinyFish browser automation (real SSE/async call)
 *   3. OpenAI evaluation (real gpt-4.1 call)
 *   4. Final report generation
 *
 * Logs every payload sent to / received from each service.
 *
 * Usage:
 *   npx tsx scripts/simulate-run.ts \
 *     --url https://nusmods.com/ \
 *     --repo https://github.com/nusmodifications/nusmods
 */

import "../workers/load-env";

import { cloneAndDigestRepo, cleanupRepoDigest } from "@/lib/github/repo";
import { buildInitialTinyFishGoal, buildFollowUpTinyFishGoal } from "@/lib/prompts/tinyfish";
import { executeTinyFishGoal } from "@/lib/tinyfish/client";
import { evaluateIteration, buildFinalReport } from "@/lib/openai/evaluate-iteration";
import { extractArtifactCandidates, fallbackFinalReport } from "@/lib/qa/report";
import { getServerEnv } from "@/lib/env";
import type { AiIterationEvaluation } from "@/lib/qa/types";

// ── CLI args ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string, fallback: string) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
}

const TARGET_URL = getArg("--url", "https://nusmods.com/");
const GITHUB_URL = getArg("--repo", "https://github.com/nusmodifications/nusmods");
const ITERATIONS = Math.min(parseInt(getArg("--iterations", "1"), 10), 3);

// ── Pretty logger ─────────────────────────────────────────────────────────────

const RESET  = "\x1b[0m";
const BOLD   = "\x1b[1m";
const DIM    = "\x1b[2m";
const CYAN   = "\x1b[36m";
const GREEN  = "\x1b[32m";
const YELLOW = "\x1b[33m";
const MAGENTA = "\x1b[35m";
const RED    = "\x1b[31m";
const BLUE   = "\x1b[34m";

function banner(title: string, color = CYAN) {
  const line = "─".repeat(70);
  console.log(`\n${color}${BOLD}${line}`);
  console.log(`  ${title}`);
  console.log(`${line}${RESET}`);
}

function section(label: string, color = DIM) {
  console.log(`\n${color}${BOLD}▶ ${label}${RESET}`);
}

function pretty(obj: unknown, maxLen = 6000): string {
  const s = JSON.stringify(obj, null, 2);
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen) + `\n${DIM}  … [truncated, total ${s.length} chars]${RESET}`;
}

// ── Main simulation ───────────────────────────────────────────────────────────

async function main() {
  const env = getServerEnv();
  const iterations = ITERATIONS;

  banner(`Q Fish A — Dry-run simulation`, CYAN);
  console.log(`${BOLD}Target URL  :${RESET} ${TARGET_URL}`);
  console.log(`${BOLD}GitHub repo :${RESET} ${GITHUB_URL}`);
  console.log(`${BOLD}Iterations  :${RESET} ${iterations}`);
  console.log(`${BOLD}OpenAI model:${RESET} ${env.OPENAI_MODEL}`);
  console.log(`${DIM}(No database writes — observing the real API payloads only)${RESET}`);

  // ── PHASE 1: GitHub clone + digest ─────────────────────────────────────────

  banner("PHASE 1 — GitHub clone & repo digest", BLUE);
  section("Cloning repository…");
  const t0 = Date.now();
  const repoDigest = await cloneAndDigestRepo(GITHUB_URL);
  console.log(`${GREEN}✓ Clone completed in ${Date.now() - t0}ms${RESET}`);

  section("Repo digest produced:");
  console.log(pretty({
    packageName: repoDigest.packageName,
    packageManager: repoDigest.packageManager,
    scripts: repoDigest.scripts,
    routeHints: repoDigest.routeHints,
    componentHints: repoDigest.componentHints,
    readmeExcerptLength: repoDigest.readmeExcerpt?.length ?? 0,
    readmeExcerptPreview: repoDigest.readmeExcerpt?.slice(0, 400)
  }));

  // ── PHASE 2–N: TinyFish → OpenAI iterations ────────────────────────────────

  let currentGoal = buildInitialTinyFishGoal({ repoDigest, targetUrl: TARGET_URL });
  const allEvaluations: AiIterationEvaluation[] = [];
  const allFindings: Array<{ title: string; severity: string; summary: string }> = [];

  for (let i = 1; i <= iterations; i++) {
    banner(`PHASE 2.${i} — TinyFish browser automation (iteration ${i}/${iterations})`, MAGENTA);

    // ── 2a. Show what we send to TinyFish ──────────────────────────────────

    section(`→ SENDING TO TINYFISH:`);
    console.log(`${YELLOW}Endpoint:${RESET} POST https://agent.tinyfish.ai/v1/automation/run-sse`);
    console.log(`${YELLOW}Body:${RESET}`);
    console.log(pretty({ url: TARGET_URL, goal: currentGoal }));

    const tf0 = Date.now();
    let heartbeatCount = 0;

    const execution = await executeTinyFishGoal({
      goal: currentGoal,
      url: TARGET_URL,
      onHeartbeat: async ({ message, meta }) => {
        heartbeatCount++;
        const runId = typeof meta?.run_id === "string" ? meta.run_id : null;
        const status = typeof meta?.status === "string" ? meta.status : null;
        const streamUrl = typeof meta?.streaming_url === "string" ? meta.streaming_url : null;

        if (heartbeatCount <= 3 || heartbeatCount % 10 === 0) {
          console.log(
            `  ${DIM}[heartbeat #${heartbeatCount}]${RESET} ${message}` +
            (runId ? `  ${DIM}run_id=${runId}${RESET}` : "") +
            (status ? `  status=${status}` : "") +
            (streamUrl ? `\n    streaming: ${streamUrl}` : "")
          );
        } else if (heartbeatCount === 4) {
          console.log(`  ${DIM}… (further heartbeats suppressed, showing every 10th)${RESET}`);
        }
      }
    });

    console.log(`\n${GREEN}✓ TinyFish completed in ${Date.now() - tf0}ms${RESET}`);

    // ── 2b. Show what TinyFish returned ────────────────────────────────────

    section(`← RECEIVED FROM TINYFISH:`);
    const extracted = extractArtifactCandidates(execution);
    console.log(pretty({
      runId: execution.runId,
      status: execution.status,
      streamingUrl: execution.streamingUrl,
      error: execution.error,
      progressEventsCount: execution.progressEvents.length,
      screenshotUrlsFound: extracted.screenshotUrls,
      networkEventsFound: extracted.networkEvents.length,
      rawPayloadKeys: Object.keys(execution.rawPayload),
      resultPreview: execution.result
        ? JSON.stringify(execution.result).slice(0, 1000)
        : null
    }));

    if (execution.status === "FAILED") {
      console.log(`${RED}✗ TinyFish reported FAILED — skipping OpenAI for this iteration${RESET}`);
      continue;
    }

    // ── PHASE 3: OpenAI evaluation ────────────────────────────────────────

    banner(`PHASE 3.${i} — OpenAI evaluation (iteration ${i}/${iterations})`, GREEN);

    const openAiPayload = {
      artifactUrls: extracted.screenshotUrls,
      execution,
      goal: currentGoal,
      iterationNumber: i,
      repoDigest,
      targetUrl: TARGET_URL
    };

    section(`→ SENDING TO OPENAI (responses.create):`);
    console.log(`${YELLOW}Model:${RESET} ${env.OPENAI_MODEL}`);
    console.log(`${YELLOW}System prompt (developer role):${RESET}`);
    console.log(`  "You are a senior frontend QA lead reviewing an autonomous browser run. Confirm likely UI and UX bugs, discard weak evidence, and produce a sharper next test instruction."`);
    console.log(`${YELLOW}User message — JSON payload (${JSON.stringify(openAiPayload).length} chars):${RESET}`);
    console.log(pretty({
      artifactUrls: openAiPayload.artifactUrls,
      goal: openAiPayload.goal,
      iterationNumber: openAiPayload.iterationNumber,
      targetUrl: openAiPayload.targetUrl,
      repoDigestSummary: {
        packageName: repoDigest.packageName,
        routeHints: repoDigest.routeHints.slice(0, 5),
        componentHints: repoDigest.componentHints.slice(0, 5)
      },
      executionSummary: {
        status: execution.status,
        progressEventsCount: execution.progressEvents.length,
        screenshotUrls: extracted.screenshotUrls.length,
        resultKeys: execution.result ? Object.keys(execution.result) : []
      }
    }));
    if (extracted.screenshotUrls.length > 0) {
      console.log(`${YELLOW}Image inputs (up to 2 screenshots attached as input_image):${RESET}`);
      extracted.screenshotUrls.slice(0, 2).forEach((url, idx) => {
        console.log(`  [image ${idx + 1}] ${url}`);
      });
    } else {
      console.log(`${DIM}  No screenshot URLs found — text-only evaluation${RESET}`);
    }
    console.log(`${YELLOW}Output format:${RESET} json_schema "qa_iteration_evaluation" (strict)`);

    const ai0 = Date.now();
    const evaluation = await evaluateIteration(openAiPayload);
    console.log(`\n${GREEN}✓ OpenAI responded in ${Date.now() - ai0}ms${RESET}`);

    section(`← RECEIVED FROM OPENAI:`);
    console.log(pretty(evaluation));

    allEvaluations.push(evaluation);
    evaluation.confirmedFindings.forEach((f) =>
      allFindings.push({ title: f.title, severity: f.severity, summary: f.summary })
    );

    // ── Show the handoff: what OpenAI decided for next iteration ─────────

    section("⟳ TINYFISH → OPENAI HANDOFF SUMMARY:");
    console.log(`  continueTesting  : ${BOLD}${evaluation.continueTesting}${RESET}`);
    console.log(`  stopReason       : ${evaluation.stopReason ?? "none"}`);
    console.log(`  confidence       : ${evaluation.confidence}`);
    console.log(`  confirmedFindings: ${evaluation.confirmedFindings.length}`);
    console.log(`  falsePositives   : ${evaluation.falsePositives.length}`);
    console.log(`  nextGoal (→ next TinyFish call):\n${YELLOW}${evaluation.nextGoal}${RESET}`);

    if (!evaluation.continueTesting || i === iterations) break;

    currentGoal = buildFollowUpTinyFishGoal({
      iterationNumber: i + 1,
      nextGoal: evaluation.nextGoal,
      previousGoal: currentGoal
    });
  }

  // ── PHASE 4: Final report ─────────────────────────────────────────────────

  banner("PHASE 4 — Final report (OpenAI)", YELLOW);

  const fakeFindings = allFindings.map((f, idx) => ({
    id: `sim-finding-${idx}`,
    run_id: "sim",
    iteration_id: "sim",
    title: f.title,
    summary: f.summary,
    severity: f.severity as "low" | "medium" | "high" | "critical",
    page_url: TARGET_URL,
    reproduction_steps: "",
    screenshot_artifact_id: null,
    dedupe_key: `sim-${idx}`,
    ai_confidence: null,
    meta: null,
    created_at: new Date().toISOString()
  }));

  const reportPayload = {
    findings: fakeFindings,
    iterations: allEvaluations.map((ev, idx) => ({
      ai_evaluation: ev,
      iteration_number: idx + 1
    })),
    repoDigest,
    targetUrl: TARGET_URL
  };

  section(`→ SENDING TO OPENAI (final report):`);
  console.log(`${YELLOW}Model:${RESET} ${env.OPENAI_MODEL}`);
  console.log(`${YELLOW}System prompt:${RESET} "Create a concise, executive-friendly QA summary with severity rollups and practical next steps."`);
  console.log(`${YELLOW}Findings fed into final report: ${fakeFindings.length}${RESET}`);
  console.log(`${YELLOW}Output format:${RESET} json_schema "qa_final_report" (strict)`);

  let finalReport;
  if (fakeFindings.length > 0) {
    const r0 = Date.now();
    finalReport = await buildFinalReport(reportPayload).catch(() => fallbackFinalReport(fakeFindings));
    console.log(`\n${GREEN}✓ Final report generated in ${Date.now() - r0}ms${RESET}`);
  } else {
    finalReport = fallbackFinalReport(fakeFindings);
    console.log(`${DIM}(No findings — using fallback report, no OpenAI call made)${RESET}`);
  }

  section(`← FINAL REPORT FROM OPENAI:`);
  console.log(pretty(finalReport));

  // ── Summary ───────────────────────────────────────────────────────────────

  banner("SIMULATION COMPLETE", GREEN);
  console.log(`${BOLD}Target URL   :${RESET} ${TARGET_URL}`);
  console.log(`${BOLD}Repo         :${RESET} ${GITHUB_URL}`);
  console.log(`${BOLD}Iterations   :${RESET} ${allEvaluations.length} completed`);
  console.log(`${BOLD}Findings     :${RESET} ${allFindings.length} confirmed`);
  if (allFindings.length > 0) {
    console.log(`\n${BOLD}Confirmed findings:${RESET}`);
    allFindings.forEach((f, i) => {
      const color = f.severity === "critical" ? RED
        : f.severity === "high" ? YELLOW
        : f.severity === "medium" ? CYAN
        : DIM;
      console.log(`  ${i + 1}. [${color}${f.severity.toUpperCase()}${RESET}] ${f.title}`);
      console.log(`     ${DIM}${f.summary.slice(0, 120)}${RESET}`);
    });
  }
  console.log(`\n${BOLD}Executive summary:${RESET}`);
  console.log(`  ${finalReport.executiveSummary}`);
  console.log(`\n${BOLD}Recommended next steps:${RESET}`);
  finalReport.recommendedNextSteps.forEach((s) => console.log(`  • ${s}`));
  console.log();

  await cleanupRepoDigest(repoDigest);
}

main().catch((err) => {
  console.error("\n\x1b[31m✗ Simulation failed:\x1b[0m", err);
  process.exit(1);
});
