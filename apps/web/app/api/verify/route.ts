import { createSigstoreVerifier } from "@validationroom/sign";
import { NextResponse } from "next/server";

import { verifyLogEntry } from "@/lib/log/verify";
import { getReadStore, LogNotConfiguredError } from "@/lib/log/supabase";

export const dynamic = "force-dynamic";

const verifier = createSigstoreVerifier();

/**
 * Checks one receipt: its hash-chain inclusion, its signature, its expiry and
 * whether a newer receipt for the same repo has made it stale. The receipt and
 * its bundle are in the response so `validationroom check <id>` can re-check
 * them offline.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const id = new URL(request.url).searchParams.get("id");
  if (id === null || id === "") {
    return NextResponse.json({ error: "Pass ?id=<receipt id>." }, { status: 400 });
  }

  try {
    const entries = await getReadStore().list();
    const result = await verifyLogEntry({ id, entries, verifier });
    if (result === undefined) {
      return NextResponse.json(
        { error: `No receipt with id ${id} is in the log.` },
        { status: 404 },
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("GET /api/verify failed:", error);
    return NextResponse.json({ error: "The receipt could not be checked." }, { status: 500 });
  }
}
