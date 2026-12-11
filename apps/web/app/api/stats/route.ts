import { NextResponse } from "next/server";

import { computeLogStats } from "@/lib/log/stats";
import { getReadStore, LogNotConfiguredError } from "@/lib/log/supabase";
import { firstPartyRegistry } from "@/lib/registry";

export const dynamic = "force-dynamic";

/** The public traction metrics that the receipt log can answer. */
export async function GET(): Promise<NextResponse> {
  try {
    const entries = await getReadStore().list();
    return NextResponse.json(computeLogStats(entries, firstPartyRegistry));
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("GET /api/stats failed:", error);
    return NextResponse.json({ error: "The stats could not be read." }, { status: 500 });
  }
}
