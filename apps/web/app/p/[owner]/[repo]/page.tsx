import type { Metadata } from "next";
import Link from "next/link";

import { Limits } from "@/components/limits";
import { formatOrdinalDate } from "@/lib/format";
import { getReadStore, LogNotConfiguredError } from "@/lib/log/supabase";
import { buildPassport, STATUS_LABEL, type PassportRun, type PublicPassport } from "@/lib/passport";
import { samplePassportRepo, samplePassportRuns } from "@/lib/sample-passport";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ owner: string; repo: string }>;
};

const SITE = "https://validationroom.com";

function isExample(owner: string, repo: string): boolean {
  return owner === "example" && repo === "expenses";
}

async function loadRuns(repo: string): Promise<PassportRun[] | undefined> {
  try {
    const entries = await getReadStore().list();
    return entries
      .filter((entry) => entry.repo === repo)
      .map((entry) => ({
        id: entry.id,
        commit: entry.commit,
        createdAt: entry.createdAt,
        receipt: entry.receipt,
      }));
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return undefined;
    }
    throw error;
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { owner, repo } = await params;
  return {
    title: `${owner}/${repo} passport`,
    description: `The ValidationRoom passport for ${owner}/${repo}: its published receipts and where it stands.`,
  };
}

const STATUS_CLASS: Record<PublicPassport["status"], string> = {
  passing: "text-[var(--not-reproduced)]",
  failing: "text-[var(--proven-fail)]",
  expired: "text-[var(--neutral)]",
  none: "text-[var(--neutral)]",
};

export default async function PassportPage({ params }: PageProps) {
  const { owner, repo } = await params;
  const example = isExample(owner, repo);
  const repoName = example ? samplePassportRepo : `github.com/${owner}/${repo}`;
  const runs = example ? samplePassportRuns : await loadRuns(repoName);

  if (runs === undefined) {
    return (
      <div className="vr-container py-12 sm:py-16">
        <div className="mx-auto max-w-[56rem]">
          <h1 className="vr-heading text-2xl font-semibold sm:text-3xl">The log is offline</h1>
          <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
            Public passports are read from the receipt log, which this deployment isn&rsquo;t
            connected to yet. <Link className="underline underline-offset-4 hover:no-underline" href="/p/example/expenses">See an example</Link>.
          </p>
        </div>
      </div>
    );
  }

  const passport = buildPassport(repoName, runs);
  const app = passport.app;
  const badgePath = `/p/${owner}/${repo}/badge.svg`;
  const declared: [string, string | undefined][] = [
    ["Production URL", "url" in app ? app.url : undefined],
    ["Owner", "owner" in app ? app.owner : undefined],
    ["Data", "data" in app ? app.data : undefined],
  ];

  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[56rem]">
        <h1 className="vr-heading text-2xl font-semibold sm:text-3xl">{app.name}</h1>
        <p className="mt-2 text-[15px] text-[var(--muted)]">
          {example ? "Example passport" : "The passport"} for{" "}
          <span className="font-mono text-sm">{passport.repo}</span>
        </p>
        {example ? (
          <p className="mt-4 text-[15px] leading-7 text-[var(--muted)]">
            This is a made-up example showing the format. The first run found a failure; the next
            commit fixed it.
          </p>
        ) : null}

        <section className="vr-card mt-8 p-5 sm:p-6" aria-label="Status">
          <p className={`text-lg font-semibold ${STATUS_CLASS[passport.status]}`}>
            {passport.status === "none"
              ? "No published receipts yet"
              : `${STATUS_LABEL[passport.status][0]?.toUpperCase()}${STATUS_LABEL[passport.status].slice(1)}`}
          </p>
          {passport.latest !== undefined ? (
            <p className="mt-1 text-sm text-[var(--muted)]">
              Latest run at commit{" "}
              <span className="font-mono">{passport.latest.commit.slice(0, 7)}</span>,{" "}
              {formatOrdinalDate(passport.latest.createdAt)}. It covers that commit only, and
              expires on {formatOrdinalDate(passport.latest.receipt.expires_at)}.
            </p>
          ) : null}
          <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-3">
            {declared.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-[var(--subtle)]">{label} (declared)</dt>
                <dd className="mt-0.5 break-all">{value ?? "Not given"}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="mt-8" aria-labelledby="history-heading">
          <h2 id="history-heading" className="text-sm font-semibold">
            History
          </h2>
          <ol className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
            {passport.runs.map((run) => (
              <li key={run.id} className="grid gap-1 p-4 text-sm sm:grid-cols-[9rem_6rem_1fr]">
                <span>{formatOrdinalDate(run.createdAt)}</span>
                <span className="font-mono text-[var(--muted)]">{run.commit.slice(0, 7)}</span>
                <span className="text-[var(--muted)]">
                  {run.receipt.summary.proven_fail} failed, {run.receipt.summary.not_reproduced}{" "}
                  held, {run.receipt.summary.not_tested} not tested.{" "}
                  <Link className="underline underline-offset-4 hover:no-underline" href={`/r/${example ? "example" : run.id}`}>
                    receipt
                  </Link>
                </span>
              </li>
            ))}
          </ol>
          {passport.runs.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--muted)]">
              Receipts appear here when the repo&rsquo;s CI publishes a signed one.
            </p>
          ) : null}
        </section>

        <Limits publicLog={!example} />

        <section className="mt-8" aria-labelledby="badge-heading">
          <h2 id="badge-heading" className="text-sm font-semibold">
            Badge
          </h2>
          <img className="mt-3" src={badgePath} alt={`ValidationRoom: ${STATUS_LABEL[passport.status]}`} />
          <pre className="vr-code mt-3">
            <code>{`[![ValidationRoom](${SITE}${badgePath})](${SITE}/p/${owner}/${repo})`}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
