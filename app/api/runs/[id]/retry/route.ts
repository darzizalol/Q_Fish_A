import { NextResponse } from "next/server";

import { retryRun } from "@/lib/db/runs";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const retried = await retryRun(id);

    if (!retried) {
      return NextResponse.json({ error: "Run not found." }, { status: 404 });
    }

    if (retried.kind === "duplicate") {
      return NextResponse.json(
        {
          error: "A run for this target and repo is already in progress.",
          existingRunId: retried.existingRunId
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        id: retried.run.id,
        sourceRunId: retried.sourceRunId
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to retry run." },
      { status: 400 }
    );
  }
}
