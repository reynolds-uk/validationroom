import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Legal",
  description: "Who runs ValidationRoom, the licence for the code, and the limits of a receipt.",
  alternates: { canonical: "/legal" },
};

export default function LegalPage() {
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="max-w-[46rem] text-[15px] leading-7 text-[var(--muted)]">
        <h1 className="vr-heading text-3xl font-semibold text-[var(--fg)] sm:text-4xl">
          Legal
        </h1>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">Who runs this site</h2>
        <p className="mt-3">
          ValidationRoom and validationroom.com are a personal project, built and run by David
          Reynolds in the United Kingdom. He is{" "}
          <a
            className="underline hover:text-[var(--fg)]"
            href="https://github.com/reynolds-uk"
            rel="noreferrer noopener"
          >
            reynolds-uk
          </a>{" "}
          on GitHub.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">The code</h2>
        <p className="mt-3">
          The ValidationRoom code is open source under the{" "}
          <a
            className="underline hover:text-[var(--fg)]"
            href="https://www.apache.org/licenses/LICENSE-2.0"
            rel="noreferrer noopener"
          >
            Apache License 2.0
          </a>
          . It is provided as is, without warranty of any kind, as that licence sets out.
          The licence doesn&apos;t cover the name &quot;ValidationRoom&quot;.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">What a receipt means</h2>
        <p className="mt-3">
          A receipt records the results of specified automated tests of the identified commit on
          the stated date. It is not a certification, and it does not say an app is free of
          problems. Changes after the test can make the results out of date. No duty of care to
          anyone else is taken on by publishing a receipt, except where agreed in writing or
          required by law.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">Reporting a problem</h2>
        <p className="mt-3">
          Report bugs in ValidationRoom through{" "}
          <a
            className="underline hover:text-[var(--fg)]"
            href="https://github.com/reynolds-uk/validationroom/issues"
            rel="noreferrer noopener"
          >
            GitHub issues
          </a>
          . Please report a security problem privately, through{" "}
          <a
            className="underline hover:text-[var(--fg)]"
            href="https://github.com/reynolds-uk/validationroom/security/advisories/new"
            rel="noreferrer noopener"
          >
            GitHub&apos;s private reporting
          </a>
          , not in a public issue.
        </p>
      </div>
    </div>
  );
}
