import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Limits } from "@/components/limits";
import { ReceiptView } from "@/components/receipt-view";
import { formatOrdinalDate } from "@/lib/format";
import { sampleReceipt, sampleReceiptId, sampleRuleText } from "@/lib/sample-receipt";
import { verifyChain, type LogEntry } from "@/lib/log/chain";
import { getReadStore, LogNotConfiguredError } from "@/lib/log/supabase";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

async function loadEntries(): Promise<LogEntry[] | undefined> {
  try {
    return await getReadStore().list();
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
          <p className="vr-eyebrow">Example receipt</p>
          <h1 className="vr-heading mt-3 text-2xl font-semibold sm:text-3xl">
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
  const entries = await loadEntries();
  if (entries === undefined) {
    return (
      <div className="vr-container py-12 sm:py-16">
        <div className="mx-auto max-w-[56rem]">
          <p className="vr-eyebrow">Public receipt</p>
          <h1 className="vr-heading mt-3 text-2xl font-semibold sm:text-3xl">The log is offline</h1>
          <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
            This deployment is not connected to a receipt log. Set the Supabase URL and keys to read
            receipts here.
          </p>
        </div>
      </div>
    );
  }

  const entry = entries.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    notFound();
  }

  const chain = verifyChain(entries);

  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[56rem]">
        <p className="vr-eyebrow">Public receipt</p>
        <h1 className="vr-heading mt-3 break-all text-2xl font-semibold sm:text-3xl">{entry.id}</h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          {entry.repo} at commit <span className="font-mono">{entry.commit.slice(0, 7)}</span>,
          published {formatOrdinalDate(entry.createdAt)}.
        </p>

        <div className="mt-8">
          <ReceiptView receipt={entry.receipt} />
        </div>

        <Limits />

        <section className="vr-card mt-6 p-5 sm:p-6" aria-label="Log entry">
          <h2 className="text-sm font-semibold">In the log</h2>
          <dl className="mt-3 grid gap-3 text-sm">
            <div>
              <dt className="text-xs text-[var(--muted)]">Hash chain</dt>
              <dd className="mt-0.5">
                {chain.ok
                  ? `Unbroken. The log head is ${chain.head.slice(0, 23)}…`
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
            The signature, expiry and staleness are checked on request at{" "}
            <a className="vr-link" href={`/api/verify?id=${encodeURIComponent(entry.id)}`}>
              /api/verify?id={entry.id}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
