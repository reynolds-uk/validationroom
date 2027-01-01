import type { Outcome, Receipt } from "@validationroom/core/types";

import { daysUntil, formatOrdinalDate, shortCommit } from "@/lib/format";
import { OUTCOME_WORDS } from "@/lib/outcome-words";
import type { VerifyStatus } from "@/lib/verify-explain";

const PILL_CLASS: Record<Outcome, string> = {
  proven_fail: "vr-pill vr-pill-proven_fail",
  not_reproduced: "vr-pill vr-pill-not_reproduced",
  advisory: "vr-pill vr-pill-advisory",
  not_tested: "vr-pill vr-pill-not_tested",
  not_applicable: "vr-pill vr-pill-not_applicable",
};

const SUMMARY_ORDER: Outcome[] = [
  "proven_fail",
  "not_reproduced",
  "advisory",
  "not_tested",
  "not_applicable",
];

function OutcomePill({ outcome }: { outcome: Outcome }) {
  return (
    <span className={PILL_CLASS[outcome]} title={outcome}>
      {OUTCOME_WORDS[outcome]}
    </span>
  );
}

/** `checked` is what the check of the log entry came to, which knows of a newer receipt or a bad signature. */
function statusOf(expiresAt: string, now: Date, checked?: VerifyStatus) {
  if (checked === "invalid") {
    return {
      valid: false,
      label: "Doesn’t check out",
      detail: "Something about this receipt is wrong. Don’t rely on it.",
    };
  }
  const days = daysUntil(expiresAt, now);
  if (days <= 0) {
    return {
      valid: false,
      label: "Expired",
      detail: `Expired on ${formatOrdinalDate(expiresAt)}.`,
    };
  }
  if (checked === "stale") {
    return {
      valid: false,
      label: "Replaced",
      detail: "There is a newer receipt for a later version of the code. This one is the record of the older version.",
    };
  }
  return {
    valid: true,
    label: "Current",
    detail: `Receipt is current while the code is unchanged, and expires in ${days} ${
      days === 1 ? "day" : "days"
    }. This is about the receipt, not whether the app passed.`,
  };
}

type ReceiptViewProps = {
  receipt: Receipt;
  /** Plain-English rule text, keyed by rule id. Receipts only carry ids. */
  ruleText?: Record<string, string>;
  example?: boolean;
  /** What checking it against the log came to, when that was done. */
  checked?: VerifyStatus;
  now?: Date;
};

export function ReceiptView({
  receipt,
  ruleText = {},
  example = false,
  checked,
  now = new Date(),
}: ReceiptViewProps) {
  const status = statusOf(receipt.expires_at, now, checked);

  return (
    <section className="vr-card p-5 sm:p-6" aria-label={example ? "Example receipt" : "Receipt"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">{example ? "Example receipt" : "Receipt"}</h2>
            {example ? (
              <span className="rounded border border-[var(--border-strong)] px-1.5 py-0.5 text-[13px] text-[var(--muted)]">
                Example
              </span>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-xs text-[var(--muted)]">{receipt.subject.repo}</p>
        </div>
        <p className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <span
            aria-hidden="true"
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{ background: status.valid ? "var(--not-reproduced)" : "var(--neutral)" }}
          />
          {status.label}
        </p>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-[var(--border)] py-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-[var(--muted)]">Commit</dt>
          <dd className="mt-0.5 font-mono text-[13px]">{shortCommit(receipt.subject.commit)}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--muted)]">Tested</dt>
          <dd className="mt-0.5 text-[13px]">{formatOrdinalDate(receipt.run.at)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-[var(--muted)]">Status</dt>
          <dd className="mt-0.5 text-[13px]">{status.detail}</dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap gap-2" aria-label="Outcome counts">
        {SUMMARY_ORDER.map((outcome) => (
          <span key={outcome} className={PILL_CLASS[outcome]} title={outcome}>
            {receipt.summary[outcome]} {OUTCOME_WORDS[outcome]}
          </span>
        ))}
      </div>

      <div
        className="mt-5 overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Rules and outcomes"
      >
        <table className="w-full min-w-[520px] border-collapse text-left text-sm">
          <caption className="sr-only">Rules and outcomes</caption>
          <thead>
            <tr className="border-b border-[var(--border)] text-xs text-[var(--muted)]">
              <th scope="col" className="pb-2 pr-4 font-medium">
                Rule
              </th>
              <th scope="col" className="pb-2 pr-4 font-medium">
                Outcome
              </th>
              <th scope="col" className="pb-2 font-medium">
                Detail
              </th>
            </tr>
          </thead>
          <tbody>
            {receipt.results.map((result) => (
              <tr
                key={result.rule}
                className="border-b border-[var(--border)] align-top last:border-0"
              >
                <td className="py-3 pr-4">
                  <p className="font-medium">{ruleText[result.rule] ?? result.rule}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">{result.rule}</p>
                </td>
                <td className="py-3 pr-4">
                  <OutcomePill outcome={result.outcome} />
                </td>
                <td className="py-3 text-[13px] text-[var(--muted)]">
                  {result.detail ?? result.reason ?? "No further detail recorded."}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-md border border-[var(--border)] p-4">
          <h3 className="text-sm font-semibold">
            Independence
          </h3>
          <p className="mt-2 text-sm">
            Builder vendor:{" "}
            <span className="font-mono text-[13px]">{receipt.independence.builder_vendor}</span>{" "}
            <span className="text-[var(--muted)]">
              ({receipt.independence.builder_vendor_source})
            </span>
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {receipt.independence.models.map((model) => (
              <li key={`${model.vendor}/${model.model}`} className="flex flex-wrap gap-x-2">
                <span className="font-mono text-[13px]">{model.model}</span>
                <span className="text-[var(--muted)]">
                  {model.vendor}, {model.roles.join(", ")}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Cross-vendor: {receipt.independence.cross_vendor ? "yes" : "no"}
          </p>
          <p className="mt-3 border-t border-[var(--border)] pt-3 font-mono text-[11px] text-[var(--muted)]">
            {receipt.plugins.map((plugin) => `${plugin.id} ${plugin.version}`).join(", ")}
          </p>
        </div>

        <div className="rounded-md border border-[var(--border)] p-4">
          <h3 className="text-sm font-semibold">
            Verify yourself
          </h3>
          <pre
            tabIndex={0}
            className="mt-2 overflow-x-auto rounded border border-[var(--border)] bg-[var(--code-bg)] p-3 font-mono text-[12px] leading-5"
          >
            <code>{`npx validationroom check ${receipt.run.id}`}</code>
          </pre>
          <p className="mt-2 text-[13px] text-[var(--muted)]">
            Offline, this checks the signature. Online, it also checks that the receipt is in the
            log.
          </p>
        </div>
      </div>

      <p className="mt-5 border-t border-[var(--border)] pt-4 text-[12px] leading-5 text-[var(--muted)]">
        Records specified automated tests of the identified commit on the stated date. Not a
        certification. Changes after testing may invalidate results.
      </p>
    </section>
  );
}
