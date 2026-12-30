import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  canonicalJson,
  checkReceipt,
  createSigstoreVerifier,
  parseReceiptFile,
} from "@validationroom/sign";
import { NextResponse } from "next/server";

import { getLogReader } from "@/lib/log/cached";
import { getLimiter } from "@/lib/log/limiter";
import { verifyLogEntry } from "@/lib/log/verify";
import { LogNotConfiguredError } from "@/lib/log/supabase";
import { explainVerify, type VerifyFacts } from "@/lib/verify-explain";

export const dynamic = "force-dynamic";

// Sigstore caches its trust root under the home folder by default, which is
// read-only on Vercel, so it goes in the temp folder instead.
const verifier = createSigstoreVerifier({ tufCachePath: join(tmpdir(), "sigstore-tuf") });

/**
 * Checks one receipt: its hash-chain inclusion, its signature, its expiry and
 * whether a newer receipt for the same repo has made it stale. The receipt and
 * its bundle are in the response so `validationroom check <id>` can re-check
 * them offline. The signature, expiry and staleness are checked now;
 * `inclusion.checked_at` says when the hash chain was last read.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const id = new URL(request.url).searchParams.get("id");
  if (id === null || id === "") {
    return NextResponse.json({ error: "Pass ?id=<receipt id>." }, { status: 400 });
  }

  try {
    const log = getLogReader();
    const entry = await log.receipt(id);
    if (entry === undefined) {
      return NextResponse.json(
        { error: `No receipt with id ${id} is in the log.` },
        { status: 404 },
      );
    }
    const [chain, newest] = await Promise.all([log.chain(entry.seq), log.newest(entry.repo)]);
    return NextResponse.json(
      await verifyLogEntry({
        entry,
        chain,
        ...(newest === undefined ? {} : { newest }),
        verifier,
      }),
    );
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("GET /api/verify failed:", error);
    return NextResponse.json({ error: "The receipt could not be checked." }, { status: 500 });
  }
}

/** A receipt file is a few kilobytes; anything far bigger isn't one. */
const MAX_RECEIPT_BYTES = 1024 * 1024;

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return `verify:${forwarded ?? request.headers.get("x-real-ip") ?? "unknown"}`;
}

/**
 * Checks a receipt file sent in the body: a Sigstore bundle around a receipt,
 * or a bare receipt. It checks the signature and expiry, and looks the
 * receipt up in the public log. Nothing sent here is stored.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const limit = getLimiter().check(clientKey(request));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many checks from here. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  const text = await request.text();
  if (text.length === 0) {
    return NextResponse.json({ error: "Send the receipt file as the body." }, { status: 400 });
  }
  if (text.length > MAX_RECEIPT_BYTES) {
    return NextResponse.json({ error: "That file is too big to be a receipt." }, { status: 413 });
  }

  let parsed: ReturnType<typeof parseReceiptFile>;
  try {
    parsed = parseReceiptFile(text);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "That isn't a receipt file." },
      { status: 400 },
    );
  }

  try {
    const result = await checkReceipt({
      receipt: parsed.receipt,
      ...(parsed.bundle === undefined ? {} : { bundle: parsed.bundle }),
      verifier,
    });

    let inLog: VerifyFacts["inLog"];
    try {
      const log = getLogReader();
      // An entry's id is its receipt's run id.
      const entry = await log.receipt(parsed.receipt.run.id);
      if (
        entry !== undefined &&
        canonicalJson(entry.receipt) === canonicalJson(parsed.receipt)
      ) {
        const { inclusion } = await verifyLogEntry({ entry, chain: await log.chain(entry.seq) });
        inLog = { id: entry.id, chainOk: inclusion.ok };
      }
    } catch (error) {
      if (!(error instanceof LogNotConfiguredError)) {
        throw error;
      }
    }

    const facts: VerifyFacts = {
      status: result.status,
      signed: result.signed,
      hasBundle: result.hasBundle,
      ...(result.identity === undefined ? {} : { identity: result.identity }),
      ...(inLog === undefined ? {} : { inLog }),
      expiresAt: parsed.receipt.expires_at,
      problems: result.problems,
      notes:
        inLog === undefined
          ? [
              ...result.notes,
              "it isn't in the public log, which only holds receipts a repo chose to publish",
            ]
          : result.notes,
    };
    return NextResponse.json({
      facts,
      explanation: explainVerify(facts),
      receipt: {
        repo: parsed.receipt.subject.repo,
        commit: parsed.receipt.subject.commit,
        target: parsed.receipt.subject.target,
        run_at: parsed.receipt.run.at,
        expires_at: parsed.receipt.expires_at,
        summary: parsed.receipt.summary,
      },
    });
  } catch (error) {
    console.error("POST /api/verify failed:", error);
    return NextResponse.json({ error: "The receipt could not be checked." }, { status: 500 });
  }
}
