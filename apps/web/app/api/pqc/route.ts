import { lookup } from "node:dns/promises";

import { describeTls, hostOf, inspectTls, isPublicAddress } from "@validationroom/core";
import { NextResponse } from "next/server";

import { clientIp } from "@/lib/log/request";

// The free post-quantum checker: three ordinary TLS handshakes with a public
// site, the same a browser makes. Guarded so it can't be pointed at private
// addresses or used to hammer a host: HTTPS on 443 only, public addresses
// only (and the vetted address is the one connected to, so DNS can't switch
// it), a short timeout, a per-caller limit and a five-minute cache per site.

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const WINDOW_MS = 60_000;
const PER_WINDOW = 10;
const calls = new Map<string, { count: number; resetAt: number }>();

function allowed(ip: string, now = Date.now()): boolean {
  const entry = calls.get(ip);
  if (entry === undefined || now >= entry.resetAt) {
    calls.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= PER_WINDOW;
}

export async function GET(request: Request): Promise<NextResponse> {
  const site = new URL(request.url).searchParams.get("site") ?? "";
  const host = hostOf(site);
  if (host === undefined) {
    return NextResponse.json({ error: "Give a site, such as example.com." }, { status: 400 });
  }
  if (!allowed(clientIp(request))) {
    return NextResponse.json({ error: "Too many checks. Try again in a minute." }, { status: 429 });
  }

  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return NextResponse.json({ error: `Couldn't find ${host}.` }, { status: 400 });
  }
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
    return NextResponse.json(
      { error: "That site doesn't resolve to a public address, so it isn't checked." },
      { status: 400 },
    );
  }

  const address = addresses[0]?.address;
  const facts = await inspectTls(host, {
    timeoutMs: 5000,
    ...(address === undefined ? {} : { address }),
  });
  return NextResponse.json(
    { facts, summary: describeTls(facts) },
    { headers: { "cache-control": "public, s-maxage=300" } },
  );
}
