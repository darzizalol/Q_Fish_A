import { NextResponse } from "next/server";

import { createRun, listRuns } from "@/lib/db/runs";
import { getServerEnv, isServerEnvConfigured } from "@/lib/env";
import { createRunSchema } from "@/lib/validation/run";

export const runtime = "nodejs";

export async function GET() {
  try {
    if (!getServerEnv().DATABASE_URL) {
      return NextResponse.json({ data: [] });
    }

    const runs = await listRuns();
    return NextResponse.json({ data: runs });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load runs." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    if (!isServerEnvConfigured()) {
      return NextResponse.json(
        {
          error:
            "Missing server environment variables. Configure Supabase, TinyFish, and OpenAI credentials first."
        },
        { status: 500 }
      );
    }

    const payload = createRunSchema.parse(await request.json());
    const run = await createRun({
      githubUrl: payload.githubUrl,
      targetUrl: payload.targetUrl,
      totalIterations: getServerEnv().MAX_QA_ITERATIONS
    });

    if (run.kind === "duplicate") {
      return NextResponse.json(
        {
          error: "A run for this target and repo is already in progress.",
          existingRunId: run.existingRunId
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ id: run.run.id, run: run.run }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to create run." },
      { status: 400 }
    );
  }
}
