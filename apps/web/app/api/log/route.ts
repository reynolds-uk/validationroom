import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSigstoreVerifier } from "@validationroom/sign";
import { NextResponse } from "next/server";

import { refreshLog } from "@/lib/log/cached";
import { getLimiter } from "@/lib/log/limiter";
import { handlePublish } from "@/lib/log/publish";
import { clientIp } from "@/lib/log/request";
import { getWriteStore, LogNotConfiguredError } from "@/lib/log/supabase";

export const dynamic = "force-dynamic";

// Sigstore caches its trust root under the home folder by default, which is
// read-only on Vercel, so it goes in the temp folder instead.
const verifier = createSigstoreVerifier({ tufCachePath: join(tmpdir(), "sigstore-tuf") });

/**
 * Accepts a Sigstore-signed receipt bundle and appends it to the log. The
 * signature must verify and its identity must belong to the receipt's repo.
 */
export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = undefined;
  }

  try {
    const result = await handlePublish(body, {
      verifier,
      store: getWriteStore(),
      limiter: getLimiter(),
      ip: clientIp(request),
    });
    if (result.status === 201) {
      refreshLog();
    }
    const headers: Record<string, string> = {};
    if (result.status === 429 && result.body.retry_after_s !== undefined) {
      headers["retry-after"] = String(result.body.retry_after_s);
    }
    return NextResponse.json(result.body, { status: result.status, headers });
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("POST /api/log failed:", error);
    return NextResponse.json({ error: "The log could not record the receipt." }, { status: 500 });
  }
}
