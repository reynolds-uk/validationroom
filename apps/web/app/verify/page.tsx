import type { Metadata } from "next";

import { Limits } from "@/components/limits";
import { ReceiptChecker } from "@/components/receipt-checker";

export const metadata: Metadata = {
  title: "Check a ValidationRoom receipt",
  description:
    "Check a ValidationRoom receipt without installing anything: its Sigstore signature, who signed it, its expiry and its place in the public log.",
  alternates: { canonical: "/verify" },
};

export default function VerifyPage() {
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[46rem]">
        <h1 className="vr-heading text-3xl font-semibold sm:text-4xl">Check a receipt</h1>
        <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
          A receipt records one ValidationRoom run: the repo and commit, the rules, what happened
          to each, and when it stops counting. A receipt made in CI is signed with Sigstore, so
          you can tell which workflow in which repo made it and that nobody has changed it since.
          This page checks that for you. The same checks run offline with{" "}
          <code>npx validationroom check</code>.
        </p>

        <div className="mt-8">
          <ReceiptChecker />
        </div>

        <section className="mt-12" aria-labelledby="checks-heading">
          <h2 id="checks-heading" className="vr-heading text-xl font-semibold">
            What is checked
          </h2>
          <div className="mt-3 space-y-3 text-[15px] leading-7 text-[var(--muted)]">
            <p>
              The signature is verified against Sigstore&rsquo;s public trust root, and the
              certificate names the GitHub Actions workflow that signed it. A receipt from a
              laptop has no signature, and this page says so rather than failing it.
            </p>
            <p>
              The expiry is set when the receipt is made. After it, the results may no longer
              describe the code.
            </p>
            <p>
              For a receipt in the public log, the log&rsquo;s hash chain is recomputed from its
              first entry, so an edited or removed entry before it would show. Entries that were
              already checked are read again once a day, and the receipt&rsquo;s page says when that
              last happened. A newer receipt for the same repo
              at another commit makes it stale.
            </p>
          </div>
        </section>

        <Limits />
      </div>
    </div>
  );
}
