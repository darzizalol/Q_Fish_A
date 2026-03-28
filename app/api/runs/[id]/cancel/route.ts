import { NextResponse } from "next/server";

import { cancelRun, getRunDetail } from "@/lib/db/runs";
import { cancelTinyFishRun } from "@/lib/tinyfish/client";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const detail = await getRunDetail(id);

    if (!detail) {
      return NextResponse.json({ error: "Run not found." }, { status: 404 });
    }

    const activeIteration = [...detail.iterations]
      .reverse()
      .find((iteration) => iteration.tinyfish_run_id && !iteration.completed_at);

    if (activeIteration?.tinyfish_run_id) {
      await cancelTinyFishRun(activeIteration.tinyfish_run_id).catch(() => null);
    }

    const run = await cancelRun(id);
    return NextResponse.json({ data: run });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to cancel run." },
      { status: 500 }
    );
  }
}
