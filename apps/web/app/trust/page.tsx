import Link from "next/link";
import type { Metadata } from "next";

import { GITHUB_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "What ValidationRoom can and can't touch",
  description:
    "What ValidationRoom does on your machine, what it sends to AI models, where your keys are kept, what gets published, and how each of these is checked.",
  alternates: { canonical: "/trust" },
};

const linkClass = "underline underline-offset-4 hover:text-[var(--fg)]";

const sections: { id: string; title: string; body: React.ReactNode }[] = [
  {
    id: "machine",
    title: "Your app and your data",
    body: (
      <>
        <p>
          ValidationRoom only tests a copy of your app on your own machine or in your own CI: the
          local Supabase that <code>validationroom start</code> or <code>supabase start</code> runs,
          and your app&rsquo;s dev server. It
          refuses any Supabase or app address that isn&rsquo;t local, so it can&rsquo;t send a test
          request to your live site or your hosted database. The one exception is the encryption
          check, which makes the same TLS handshake a browser makes with a public address you give
          it.
        </p>
        <p>
          When it tests rules, it creates its own test users and test rows, each marked so they can
          be told apart, and tests those. On a Supabase app it deletes them at the end. On an app
          with its own sign-in and no Supabase, the test users it signs up stay in your local copy.
          The service-role key is used to create those rows, put them back and delete them, and for nothing else; it isn&rsquo;t
          passed to any plugin or AI model.
        </p>
        <p>
          The access map asks your local app&rsquo;s own routes, so what they answer can include data
          already in your local copy. It reads the answer in memory, shows the names of the fields and
          keeps no value. For a route you mark open on purpose, the map file keeps those names. It sends the app nothing but <code>GET</code> requests.
          On a Supabase app it also tries to add, change and delete a test row in each table of your
          local database, and undoes every try.
        </p>
        <p>
          The Claude Code plugin runs a small script when you send a message and when Claude finishes.
          It looks at file sizes and times, and at which program is answering on your app&rsquo;s port.
          It doesn&rsquo;t read your conversation or send anything off your machine.
        </p>
        <p>
          If you supply two test accounts or sessions for an app with its own sign-in, they are read
          from your settings, sent only to your local app and never written down.
        </p>
        <p>
          A few steps work on your machine in other ways. <code>validationroom start</code> applies
          your migrations to the local database itself, so it can work round the ones that
          don&rsquo;t replay. If Supabase can&rsquo;t create a test user, ValidationRoom tries one
          made-up sign-up in the local database and undoes it, to find out why. The secret-keys
          check reads your app&rsquo;s files (the ones git tracks, and the built files a browser
          downloads) and records the kind of key, the file and the line, never the key. The webhook
          check sends your local app&rsquo;s webhook routes a made-up event.
        </p>
        <p>
          If your app&rsquo;s own <code>.env</code> files point at a hosted database, the tests that
          go through the app don&rsquo;t run, because the app would be reading real data. ValidationRoom
          says so and <code>validationroom use-local</code> points the app at the local copy.
        </p>
        <p>
          How it&rsquo;s checked: on every change, CI runs the whole pipeline against twelve sample
          apps on a real local Supabase and records every network connection the run opens. The
          build fails if any goes anywhere but that machine.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "What AI models see",
    body: (
      <>
        <p>
          An AI key is optional. Without one, rules are drafted from your database schema with no
          model involved. With one, the models are sent your database&rsquo;s structure (tables,
          columns, access policies, storage buckets and API routes), your contract, your answers
          about what the app is for, and, for the summary, the results. They never get rows, keys or
          passwords, and they never decide whether a rule passed. Fixed code does that, from what came back.
        </p>
        <p>
          <code>npx validationroom prompts</code> prints every prompt for your app, word for word,
          and sends nothing. Every prompt is also checked just before it is sent. If it looks like
          it holds a key, a token, a database password or test data, it is refused and nothing goes
          out.
        </p>
        <p>
          The models are the ones you choose, called with your own key, so your provider&rsquo;s
          terms apply to what you send them.
        </p>
      </>
    ),
  },
  {
    id: "keys",
    title: "Your keys",
    body: (
      <p>
        Keys you add with <code>/connect</code> are kept in{" "}
        <code className="[overflow-wrap:anywhere]">~/.config/validationroom/credentials.json</code>, readable only by you, and{" "}
        <code>/disconnect</code> removes one. Keys and
        passwords are never written to reports, receipts or logs. ValidationRoom has no server of its
        own that your keys or code pass through.
      </p>
    ),
  },
  {
    id: "setup",
    title: "What setup changes",
    body: (
      <p>
        <code>npx validationroom setup</code> writes only what you agree to: the map file, and for the
        coding agents you tick, an entry in <code>.cursor/hooks.json</code> or{" "}
        <code>.codex/hooks.json</code>, the Claude Code plugin, or a few lines in{" "}
        <code>AGENTS.md</code>. If you let it start your app for a check, that answer is kept on your
        machine and covers the start script as it is now.{" "}
        <code>npx validationroom setup --remove</code> takes everything out except the map.
      </p>
    ),
  },
  {
    id: "published",
    title: "What gets published",
    body: (
      <>
        <p>
          Runs on your machine stay on your machine. The GitHub Action signs each run&rsquo;s
          receipt in your CI. For pushes to main of a public repository it adds the receipt to the
          public log, with a public page and a badge, unless you set <code>publish: false</code>; a
          private repository is only published if you set <code>publish: true</code>. A receipt records
          which rules held and failed at which commit; for a failed run the public log leaves out the
          failure details, so the log never shows anyone how to get into your app.
        </p>
        <p>
          A receipt describes automated tests of one commit on one date. It isn&rsquo;t a
          certification and doesn&rsquo;t say an app has no other problems; the{" "}
          <Link className={linkClass} href="/legal">
            legal page
          </Link>{" "}
          says what it means.
        </p>
      </>
    ),
  },
  {
    id: "releases",
    title: "Checking the software itself",
    body: (
      <>
        <p>
          All the code is open source under the Apache 2.0 licence. From 0.7.1, every version has a
          GitHub release with the package files, their checksums, and a provenance statement signed
          with Sigstore by this repository&rsquo;s release workflow, so you can check a package was
          built from this code. From 0.8.2, the release workflow publishes those same files to npm itself,
          with npm&rsquo;s trusted publishing, so each package on npm carries npm&rsquo;s provenance
          and nothing is published from anyone&rsquo;s laptop.
        </p>
        <p>
          On every change, CodeQL scans the code, OSV-Scanner checks the dependencies for known
          problems, Gitleaks looks for committed secrets, and Dependabot proposes updates.
          ValidationRoom also runs on its own repository. You can see how the project is run on its{" "}
          <a
            className={linkClass}
            href="https://scorecard.dev/viewer/?uri=github.com/reynolds-uk/validationroom"
            rel="noreferrer noopener"
          >
            OpenSSF Scorecard
          </a>
, and its{" "}
          <a
            className={linkClass}
            href="https://www.bestpractices.dev/projects/18053"
            rel="noreferrer noopener"
          >
            OpenSSF Best Practices
          </a>{" "}
          entry, where it has the passing badge. How well it finds problems is on the{" "}
          <Link className={linkClass} href="/accuracy">
            accuracy page
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    id: "report",
    title: "Reporting a problem",
    body: (
      <p>
        Please report a security problem in ValidationRoom privately, through{" "}
        <a
          className={linkClass}
          href={`${GITHUB_URL}/security/advisories/new`}
          rel="noreferrer noopener"
        >
          GitHub&rsquo;s private reporting
        </a>
        . You&rsquo;ll get a reply within five working days, and we aim to release a fix within 30
        days of confirming a problem. The details, and what&rsquo;s in scope, are in{" "}
        <a className={linkClass} href={`${GITHUB_URL}/blob/main/SECURITY.md`} rel="noreferrer noopener">
          SECURITY.md
        </a>
        . The{" "}
        <Link className={linkClass} href="/docs/threat-model">
          threat model
        </Link>{" "}
        sets out what ValidationRoom defends against and what it doesn&rsquo;t.
      </p>
    ),
  },
  {
    id: "who",
    title: "Who runs it",
    body: (
      <p>
        ValidationRoom is a personal project, built and run by David Reynolds. The{" "}
        <Link className={linkClass} href="/legal">
          legal page
        </Link>{" "}
        has the licence and what a receipt means.
      </p>
    ),
  },
];

export default function TrustPage() {
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="max-w-[46rem] text-[15px] leading-7 text-[var(--muted)]">
        <h1 className="vr-heading text-3xl font-semibold text-[var(--fg)] sm:text-4xl">
          What ValidationRoom can and can&rsquo;t touch
        </h1>
        <p className="mt-5 text-[17px]">
          You&rsquo;re running a tool on your app, so you should know exactly what it does. This page
          says what ValidationRoom touches, what it sends and keeps, and how each of those is checked.
        </p>
        {sections.map((section) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}>
            <h2
              id={`${section.id}-heading`}
              className="mt-10 text-lg font-semibold text-[var(--fg)]"
            >
              {section.title}
            </h2>
            <div className="mt-3 space-y-4">{section.body}</div>
          </section>
        ))}
      </div>
    </div>
  );
}
