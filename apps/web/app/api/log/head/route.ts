import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { verifyChain } from "@/lib/log/chain";
import { getLogReader } from "@/lib/log/cached";
import { getReadStore, getWriteStore, LogNotConfiguredError } from "@/lib/log/supabase";

export const dynamic = "force-dynamic";

function sameSecret(given: string | null, expected: string): boolean {
  if (given === null) {
    return false;
  }
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * The log's current head, plus the heads published so far. Anyone can read
 * this and compare it with the log to spot a changed past. `checked_at` says
 * when the chain was last read.
 */
export async function GET(): Promise<NextResponse> {
  try {
    const [chain, published] = await Promise.all([
      getLogReader().chain(),
      getReadStore().listHeads(),
    ]);
    return NextResponse.json({
      head: chain.head,
      entry_count: chain.count,
      chain_ok: chain.ok,
      checked_at: chain.checkedAt,
      published,
    });
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("GET /api/log/head failed:", error);
    return NextResponse.json({ error: "The log head could not be read." }, { status: 500 });
  }
}

/**
 * Publishes the current head. The daily workflow calls this, so the head is
 * recorded outside the append path and a rewritten log shows up as a
 * difference. It reads the whole log, uncached, and is the only thing that
 * does. Guarded by LOG_HEAD_SECRET.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const secret = process.env["LOG_HEAD_SECRET"];
  if (secret === undefined || secret === "") {
    return NextResponse.json({ error: "LOG_HEAD_SECRET is not set." }, { status: 503 });
  }
  if (!sameSecret(request.headers.get("x-vr-log-head-secret"), secret)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const store = getWriteStore();
    const chain = verifyChain(await store.list());
    if (!chain.ok) {
      return NextResponse.json(
        {
          error: `The log chain does not verify at ${chain.brokenAt?.id ?? "an unknown entry"}: ${
            chain.brokenAt?.reason ?? "unknown break"
          }`,
        },
        { status: 409 },
      );
    }
    const head = await store.appendHead(chain.head, chain.count);
    return NextResponse.json(head, { status: 201 });
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("POST /api/log/head failed:", error);
    return NextResponse.json({ error: "The log head could not be published." }, { status: 500 });
  }
}
