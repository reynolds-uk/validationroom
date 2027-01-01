import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSigstoreVerifier } from "@validationroom/sign";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Limits } from "@/components/limits";
import { ReceiptView } from "@/components/receipt-view";
import { formatOrdinalDate, formatOrdinalTime } from "@/lib/format";
import { sampleReceipt, sampleReceiptId, sampleRuleText } from "@/lib/sample-receipt";
import { getLogReader } from "@/lib/log/cached";
import type { LogEntry } from "@/lib/log/chain";
import type { ChainState, LogReader, NewestReceipt } from "@/lib/log/reader";
import { LogNotConfiguredError } from "@/lib/log/supabase";
import { verifyLogEntry } from "@/lib/log/verify";
import { explainVerify, type Level, type VerifyExplanation, type VerifyStatus } from "@/lib/verify-explain";

// The receipt and the state of the log come from the cache. The page itself is
// drawn for each visit, so a receipt shows as expired from the moment it is.
export const dynamic = "force-dynamic";

const verifier = createSigstoreVerifier({ tufCachePath: join(tmpdir(), "sigstore-tuf") });

const MARK: Record<Level, { symbol: string; className: string }> = {
  pass: { symbol: "✓", className: "text-[var(--not-reproduced)]" },
  note: { symbol: "!", className: "text-[var(--advisory)]" },
  fail: { symbol: "✗", className: "text-[var(--proven-fail)]" },
};

/** The full check of one log entry, in plain words, or undefined if it couldn't run. */
async function checkEntry(
  entry: LogEntry,
  chain: ChainState,
  newest: NewestReceipt | undefined,
): Promise<(VerifyExplanation & { status: VerifyStatus }) | undefined> {
  try {
    const result = await verifyLogEntry({
      entry,
      chain,
      ...(newest === undefined ? {} : { newest }),
      verifier,
    });
    const explained = explainVerify({
      status: result.status,
      signed: result.signature.ok,
      hasBundle: true,
      ...(result.signature.identity === undefined ? {} : { identity: result.signature.identity }),
      inLog: { id: result.id, chainOk: result.inclusion.ok },
      expiresAt: result.expiry.expires_at,
      problems: result.problems,
      notes: result.notes,
    });
    return { ...explained, status: result.status };
  } catch (error) {
    console.error("Checking receipt failed:", error);
    return undefined;
  }
}

type PageProps = {
  params: Promise<{ id: string }>;
};

function openLog(): LogReader | undefined {
  try {
    return getLogReader();
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return undefined;
    }
    throw error;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Receipt ${id}`,
    description: "A receipt from the ValidationRoom public log.",
  };
}

export default async function ReceiptPage({ params }: PageProps) {
  const { id } = await params;
  // The example on the home page always renders, with or without a log.
  if (id === sampleReceiptId || id === "example") {
    return (
      <div className="vr-container py-12 sm:py-16">
        <div className="mx-auto max-w-[56rem]">
          <h1 className="vr-heading text-2xl font-semibold sm:text-3xl">
            One failure found: one test user could read another user&rsquo;s expenses
          </h1>
          <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
            This is a made-up example showing the format. It is not from a real app.
          </p>
          <div className="mt-8">
            <ReceiptView receipt={sampleReceipt} ruleText={sampleRuleText} example />
          </div>
          <Limits />
        </div>
      </div>
    );
  }
  const log = openLog();
  if (log === undefined) {
    return (
      <div className="vr-container py-12 sm:py-16">
        <div className="mx-auto max-w-[56rem]">
          <h1 className="vr-heading text-2xl font-semibold sm:text-3xl">The log is offline</h1>
          <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
            This deployment is not connected to a receipt log. Set the Supabase URL and keys to read
            receipts here.
          </p>
        </div>
      </div>
    );
  }

  const entry = await log.receipt(id);
  if (entry === undefined) {
    notFound();
  }

  const [chain, newest] = await Promise.all([log.chain(entry.seq), log.newest(entry.repo)]);
  const checked = await checkEntry(entry, chain, newest);

  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[56rem]">
        <h1 className="vr-heading break-all text-2xl font-semibold sm:text-3xl">{entry.id}</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          A public receipt for {entry.repo} at commit <span className="font-mono">{entry.commit.slice(0, 7)}</span>,
          published {formatOrdinalDate(entry.createdAt)}.
        </p>

        {checked === undefined ? null : (
          <section className="vr-card mt-8 p-5 sm:p-6" aria-label="Checks on this receipt">
            <p className="text-xs text-[var(--muted)]">
              Signature and expiry checked as this page loaded. Hash chain last checked on{" "}
              {formatOrdinalTime(chain.checkedAt)}.
            </p>
            <p className={`mt-1 text-lg font-semibold ${MARK[checked.level].className}`}>
              {checked.headline}
            </p>
            <ul className="mt-4 space-y-2 text-sm leading-6">
              {checked.lines.map((line) => (
                <li key={line.text} className="flex gap-2">
                  <span aria-hidden className={MARK[line.level].className}>
                    {MARK[line.level].symbol}
                  </span>
                  <span>{line.text}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-8">
          <ReceiptView
            receipt={entry.receipt}
            {...(checked === undefined ? {} : { checked: checked.status })}
          />
        </div>

        <Limits publicLog />

        <section className="vr-card mt-6 p-5 sm:p-6" aria-label="Log entry">
          <h2 className="text-sm font-semibold">In the log</h2>
          <dl className="mt-3 grid gap-3 text-sm">
            <div>
              <dt className="text-xs text-[var(--muted)]">Hash chain</dt>
              <dd className="mt-0.5">
                {chain.ok
                  ? `Unbroken across ${chain.count} entries when last checked, on ${formatOrdinalTime(chain.checkedAt)}. The log head is ${chain.head.slice(0, 23)}…`
                  : `Broken at ${chain.brokenAt?.id ?? "an unknown entry"}: ${
                      chain.brokenAt?.reason ?? "unknown reason"
                    }`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Entry hash</dt>
              <dd className="mt-0.5 break-all font-mono text-[12px]">{entry.entryHash}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Signing identity</dt>
              <dd className="mt-0.5 break-all font-mono text-[12px]">{entry.identity}</dd>
            </div>
          </dl>
          <p className="mt-4 text-[13px] leading-6 text-[var(--muted)]">
            The same check as JSON, for scripts and <code>npx validationroom check</code>:{" "}
            <a className="vr-link" href={`/api/verify?id=${encodeURIComponent(entry.id)}`}>
              /api/verify?id={entry.id}
            </a>
            . To check a receipt file, use <a className="vr-link" href="/verify">/verify</a>.
          </p>
        </section>
      </div>
    </div>
  );
}
