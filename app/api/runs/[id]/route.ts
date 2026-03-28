import { NextResponse } from "next/server";

import { getRunDetail } from "@/lib/db/runs";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const detail = await getRunDetail(id);

    if (!detail) {
      return NextResponse.json({ error: "Run not found." }, { status: 404 });
    }

    return NextResponse.json({ data: detail });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load run." },
      { status: 500 }
    );
  }
}
