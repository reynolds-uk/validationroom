"use client";

import { useState, type FormEvent } from "react";

type Level = "pass" | "transition" | "fail" | "unknown";

interface Result {
  facts: { host: string; checkedAt: string; openssl: string };
  summary: { pq: "ready" | "not_yet" | "unknown"; lines: { level: Level; text: string }[] };
}

const MARK: Record<Level, { symbol: string; className: string }> = {
  pass: { symbol: "✓", className: "text-[var(--not-reproduced)]" },
  transition: { symbol: "!", className: "text-[var(--advisory)]" },
  fail: { symbol: "✗", className: "text-[var(--proven-fail)]" },
  unknown: { symbol: "–", className: "text-[var(--neutral)]" },
};

const HEADLINE = {
  ready: { text: "Ready for post-quantum key exchange", className: "text-[var(--not-reproduced)]" },
  not_yet: { text: "Not offering post-quantum key exchange yet", className: "text-[var(--advisory)]" },
  unknown: { text: "Couldn't tell", className: "text-[var(--neutral)]" },
} as const;

export function PqcChecker() {
  const [site, setSite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function check(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch(`/api/pqc?site=${encodeURIComponent(site)}`);
      const body = (await response.json()) as Result & { error?: string };
      if (!response.ok || body.error !== undefined) {
        setError(body.error ?? "The check didn't finish.");
      } else {
        setResult(body);
      }
    } catch {
      setError("The check didn't finish.");
    } finally {
      setBusy(false);
    }
  }

  const headline = result === null ? null : HEADLINE[result.summary.pq];

  return (
    <div>
      <form onSubmit={check} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="pqc-site" className="sr-only">
          Site
        </label>
        <input
          id="pqc-site"
          value={site}
          onChange={(event) => setSite(event.target.value)}
          placeholder="your-app.com"
          autoComplete="url"
          inputMode="url"
          className="h-11 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg)] px-3 font-mono text-sm"
        />
        <button type="submit" disabled={busy || site.trim() === ""} className="vr-btn vr-btn-primary h-11">
          {busy ? "Checking…" : "Check"}
        </button>
      </form>

      {error !== null ? <p className="mt-4 text-sm text-[var(--proven-fail)]">{error}</p> : null}

      {result !== null && headline !== null ? (
        <section className="vr-card mt-6 p-5 sm:p-6" aria-live="polite">
          <p className="font-mono text-sm text-[var(--muted)]">{result.facts.host}</p>
          <p className={`mt-1 text-lg font-semibold ${headline.className}`}>{headline.text}</p>
          <ul className="mt-4 space-y-2 text-sm leading-6">
            {result.summary.lines.map((line) => (
              <li key={line.text} className="flex gap-3">
                <span className={`w-3 shrink-0 font-mono ${MARK[line.level].className}`}>
                  {MARK[line.level].symbol}
                </span>
                <span>{line.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-[var(--subtle)]">
            Checked {result.facts.checkedAt.slice(0, 16).replace("T", " ")} UTC with OpenSSL{" "}
            {result.facts.openssl}.
          </p>
        </section>
      ) : null}
    </div>
  );
}
