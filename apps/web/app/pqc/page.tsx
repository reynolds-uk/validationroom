import type { Metadata } from "next";
import Link from "next/link";

import { CodeTabs } from "@/components/code-tabs";
import { PqcChecker } from "@/components/pqc-checker";

export const metadata: Metadata = {
  title: "Post-quantum TLS check: does your site offer X25519MLKEM768?",
  description:
    "Check whether a live site offers post-quantum key exchange (X25519MLKEM768, RFC 10024), uses TLS 1.3 and refuses TLS 1.0 and 1.1. Free, no sign-up.",
  alternates: { canonical: "/pqc" },
};

export default function PqcPage() {
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[46rem]">
        <p className="vr-eyebrow">Free check · No sign-up</p>
        <h1 className="vr-heading mt-3 text-3xl font-semibold sm:text-4xl">
          Does your site offer post-quantum key exchange?
        </h1>
        <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
          On the 2nd of December the NSA and CISA urged a faster move to
          post-quantum cryptography. For a web app, the first step is the encrypted connection
          itself. This check makes three ordinary TLS handshakes with your site, the same a browser
          makes, and reports whether it offers the hybrid post-quantum key exchange browsers now use
          (X25519MLKEM768, standardised in RFC 10024), whether it uses TLS 1.3, and whether it still
          accepts TLS 1.0 or 1.1.
        </p>

        <div className="mt-8">
          <PqcChecker />
        </div>

        <section className="mt-12" aria-labelledby="limits-heading">
          <h2 id="limits-heading" className="vr-heading text-xl font-semibold">
            What this doesn&rsquo;t show
          </h2>
          <div className="mt-3 space-y-3 text-[15px] leading-7 text-[var(--muted)]">
            <p>
              It checks the public HTTPS endpoint only. Your backend&rsquo;s connections to its
              database or other services, the tokens your app signs and the data it stores are
              separate questions, and this can&rsquo;t see them from outside.
            </p>
            <p>
              If the site runs on a hosting platform or a CDN, the handshake is with them, so the
              result shows their settings rather than your own server&rsquo;s. Your API, auth and
              database may also use other addresses. The <code>tls</code> rule in a contract can
              check each address your app uses.
            </p>
            <p>
              Offering post-quantum key exchange protects traffic in transit, including traffic
              someone records today to decrypt later. It doesn&rsquo;t make the whole app resistant to
              quantum attacks, and almost every public certificate still uses a classical
              algorithm, because public authorities don&rsquo;t issue post-quantum ones yet.
            </p>
            <p>It&rsquo;s a test at one moment, not a certification.</p>
          </div>
        </section>

        <section className="mt-12" aria-labelledby="about-heading">
          <h2 id="about-heading" className="vr-heading text-xl font-semibold">
            About ValidationRoom
          </h2>
          <p className="mt-3 text-[15px] leading-7 text-[var(--muted)]">
            This check is a free part of ValidationRoom, an open-source tool that tests whether the
            users of a Next.js and Supabase app can reach each other&rsquo;s data.{" "}
            <Link className="underline underline-offset-4 hover:no-underline" href="/">
              See what else it checks
            </Link>
            .
          </p>
        </section>

        <section className="mt-12" aria-labelledby="cli-heading">
          <h2 id="cli-heading" className="vr-heading text-xl font-semibold">
            From your terminal, and in CI
          </h2>
          <p className="mt-3 text-[15px] leading-7 text-[var(--muted)]">
            The same check runs locally with no setup. To keep checking it on every push, add a{" "}
            <code className="font-mono text-[14px]">tls</code> rule to your contract and it becomes
            part of the app&rsquo;s <Link className="underline underline-offset-4 hover:no-underline" href="/p/example/expenses">passport</Link>.
          </p>
          <div className="mt-4">
            <CodeTabs
              tabs={[
                { id: "cli", label: "Terminal", code: "npx validationroom pqc your-app.com" },
                {
                  id: "contract",
                  label: "validationroom.yaml",
                  code: `rules:
  - id: transport
    type: tls
    url: https://your-app.com
    require: [tls13, no_legacy_protocols, pq_key_exchange]
    plain: "The site offers post-quantum key exchange."`,
                },
              ]}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
