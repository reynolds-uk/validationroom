import { NextResponse } from "next/server";

import { getLogStats } from "@/lib/log/cached";
import { LogNotConfiguredError } from "@/lib/log/supabase";

export const dynamic = "force-dynamic";

/** The public traction metrics that the receipt log can answer, and when they were counted. */
export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json(await getLogStats());
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("GET /api/stats failed:", error);
    return NextResponse.json({ error: "The stats could not be read." }, { status: 500 });
  }
}
