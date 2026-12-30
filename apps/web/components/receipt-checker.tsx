"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";

import { formatOrdinalDate } from "@/lib/format";
import { receiptIdFrom, type Level, type VerifyExplanation } from "@/lib/verify-explain";

interface Checked {
  explanation: VerifyExplanation;
  receipt: {
    repo: string;
    commit: string;
    target: string;
    run_at: string;
    expires_at: string;
    summary: Record<string, number>;
  };
}

const MARK: Record<Level, { symbol: string; className: string }> = {
  pass: { symbol: "✓", className: "text-[var(--not-reproduced)]" },
  note: { symbol: "!", className: "text-[var(--advisory)]" },
  fail: { symbol: "✗", className: "text-[var(--proven-fail)]" },
};

const OUTCOME_WORDS: Record<string, string> = {
  proven_fail: "failed",
  not_reproduced: "held",
  advisory: "advisory",
  not_tested: "not tested",
  not_applicable: "not applicable",
};

export function ReceiptChecker() {
  const router = useRouter();
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);

  function openReceipt(event: FormEvent) {
    event.preventDefault();
    const receiptId = receiptIdFrom(id);
    if (receiptId.length > 0) {
      router.push(`/r/${encodeURIComponent(receiptId)}`);
    }
  }

  async function checkFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file === undefined) {
      return;
    }
    setBusy(true);
    setError(null);
    setChecked(null);
    try {
      const response = await fetch("/api/verify", { method: "POST", body: await file.text() });
      const body = (await response.json()) as Checked & { error?: string };
      if (!response.ok || body.error !== undefined) {
        setError(body.error ?? "The check didn't finish.");
      } else {
        setChecked(body);
      }
    } catch {
      setError("The check didn't finish.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  const headline = checked === null ? null : MARK[checked.explanation.level];

  return (
    <div className="space-y-8">
      <form onSubmit={openReceipt} className="vr-card p-5 sm:p-6">
        <label htmlFor="receipt-id" className="text-sm font-semibold">
          A receipt in the public log
        </label>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Paste its id or its link. The receipt&rsquo;s page checks its signature as it loads, and
          says when its place in the log was last checked.
        </p>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            id="receipt-id"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="Receipt id or link"
            className="h-11 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-3 font-mono text-sm"
          />
          <button type="submit" disabled={id.trim() === ""} className="vr-btn vr-btn-primary h-11">
            Open
          </button>
        </div>
      </form>

      <div className="vr-card p-5 sm:p-6">
        <label htmlFor="receipt-file" className="text-sm font-semibold">
          A receipt file
        </label>
        <p className="mt-1 text-sm text-[var(--muted)]">
          The <code>.sigstore.json</code> bundle a CI run makes, or a bare receipt. It is checked on
          the server and not kept.
        </p>
        <input
          id="receipt-file"
          type="file"
          accept=".json,application/json"
          onChange={checkFile}
          disabled={busy}
          className="mt-3 block text-sm"
        />
        {busy ? <p className="mt-3 text-sm text-[var(--muted)]">Checking…</p> : null}
      </div>

      {error !== null ? <p className="text-sm text-[var(--proven-fail)]">{error}</p> : null}

      {checked !== null && headline !== null ? (
        <section className="vr-card p-5 sm:p-6" aria-live="polite">
          <p className="font-mono text-sm text-[var(--muted)]">
            {checked.receipt.repo} at {checked.receipt.commit.slice(0, 7)}
          </p>
          <p className={`mt-1 text-lg font-semibold ${headline.className}`}>
            {checked.explanation.headline}
          </p>
          <ul className="mt-4 space-y-2 text-sm leading-6">
            {checked.explanation.lines.map((line) => (
              <li key={line.text} className="flex gap-2">
                <span aria-hidden className={MARK[line.level].className}>
                  {MARK[line.level].symbol}
                </span>
                <span>{line.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-[var(--muted)]">
            Run on {formatOrdinalDate(checked.receipt.run_at)}
            {checked.receipt.target === "ci" ? " in CI" : " on a developer's machine"}, valid until{" "}
            {formatOrdinalDate(checked.receipt.expires_at)}. Rules:{" "}
            {Object.entries(checked.receipt.summary)
              .filter(([, count]) => count > 0)
              .map(([outcome, count]) => `${count} ${OUTCOME_WORDS[outcome] ?? outcome}`)
              .join(", ") || "none"}
            .
          </p>
        </section>
      ) : null}
    </div>
  );
}
