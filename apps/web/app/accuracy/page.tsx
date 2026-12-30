import Link from "next/link";
import type { Metadata } from "next";

import { REAL_APPS, SAMPLE_APPS } from "@/lib/accuracy";
import { GITHUB_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "How well ValidationRoom finds problems",
  description:
    "The sample apps ValidationRoom is tested against on every change, which planted flaws it finds and which fixed copies it passes, and what happened on 26 real apps.",
  alternates: { canonical: "/accuracy" },
};

const linkClass = "underline underline-offset-4 hover:text-[var(--fg)]";

export default function AccuracyPage() {
  const totalRules = SAMPLE_APPS.reduce((sum, app) => sum + app.rules, 0) * 2;
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="max-w-[52rem] text-[15px] leading-7 text-[var(--muted)]">
        <h1 className="vr-heading text-3xl font-semibold text-[var(--fg)] sm:text-4xl">
          How well it finds problems
        </h1>
        <p className="mt-5 text-[17px]">
          A tool like this is only worth using if it finds real problems and doesn&rsquo;t cry wolf.
          This page shows what it&rsquo;s tested against, and what happened when we tried it on apps
          we didn&rsquo;t write.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">Sample apps, on every change</h2>
        <p className="mt-3">
          The repository has a small expenses app built on Next.js and Supabase, in six versions.
          Each has one flaw planted in it, and each has a fixed copy. On every change to
          ValidationRoom, CI starts a real local Supabase, runs the whole pipeline on all twelve, and
          fails the build unless every rule comes out as expected: the rules that should catch the
          flaw fail on the flawed copy, and every rule holds on the fixed copy. That&rsquo;s{" "}
          {totalRules} rule results checked each time. No AI model is involved, so the results are
          the same on every run.
        </p>

        <div className="mt-6 overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--surface,transparent)] text-[var(--fg)]">
              <tr className="border-b border-[var(--border)]">
                <th className="p-3 font-semibold">Planted flaw</th>
                <th className="p-3 font-semibold">Flawed copy</th>
                <th className="p-3 font-semibold">Fixed copy</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_APPS.map((app) => (
                <tr key={app.variant} className="border-b border-[var(--border)] last:border-0">
                  <td className="p-3 align-top">{app.flaw}</td>
                  <td className="p-3 align-top">
                    <span>Fails </span>
                    {app.caughtBy.map((rule, index) => (
                      <span key={rule}>
                        {index > 0 ? " and " : ""}
                        <code>{rule}</code>
                      </span>
                    ))}
                    <span>. The other {app.rules - app.caughtBy.length} rules hold.</span>
                  </td>
                  <td className="p-3 align-top">All {app.rules} rules hold</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4">
          The first row is caught twice: by the check that one user can&rsquo;t read another&rsquo;s
          rows, and by a two-step journey where one user records an expense and another tries to
          read it. The apps and their expected results are in the{" "}
          <a className={linkClass} href={`${GITHUB_URL}/tree/main/fixtures`} rel="noreferrer noopener">
            fixtures folder
          </a>
          , and you can run them yourself with <code>pnpm fixtures</code>.
        </p>
        <p className="mt-4">
          Three smaller apps cover teams and roles: one where people belong to an organisation, one
          where each user has a company on their profile, and one with staff who can see everybody&rsquo;s
          support tickets. There the rules about teams are the ones <code>init</code> drafts by itself.
          Each app has to pass as it is, and then again with one mistake at a time put in, such as anyone
          being able to add themselves to an organisation. A small shop with no database does the same for
          webhooks and secret keys.
        </p>
        <p className="mt-4">
          These are our own apps, so they show that each kind of check works, not how often real
          apps have these problems.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">Real apps we didn&rsquo;t write</h2>
        <p className="mt-3">
          We ran it on {REAL_APPS.tried} public apps on Supabase, {REAL_APPS.builtWithLovable} of them
          built with Lovable, with rules drafted from each app&rsquo;s schema and no AI model. <code>validationroom start</code> built a local copy of
          every one. For {REAL_APPS.workedRound} of them that meant working round migrations that
          don&rsquo;t replay on a fresh database, which stopped <code>supabase start</code>.{" "}
          {REAL_APPS.ranEndToEnd} ran from start to finish, including {REAL_APPS.noUserTable} with no
          table tied to a user in the local copy, which got only the checks every app gets, such as the one for secret
          keys. In {REAL_APPS.testUsersRefused}, Supabase couldn&rsquo;t create test users, because
          the app&rsquo;s sign-up trigger fails on the local copy: in two it needs a table that was
          made in the dashboard and isn&rsquo;t in any migration, and in one it tries to make the
          same profile row twice. ValidationRoom now names the missing table, or the duplicate row,
          in its message. We left out apps with no migrations in their repo, because there is nothing
          to build a copy from.
        </p>
        <p className="mt-4">
          Across the {REAL_APPS.ranEndToEnd} that ran, {REAL_APPS.rules} rules were tested:{" "}
          {REAL_APPS.held} held, {REAL_APPS.failed} failed, and {REAL_APPS.notTested} couldn&rsquo;t
          be tested, each with a reason. A failure only counts with evidence: for{" "}
          {REAL_APPS.failed - REAL_APPS.secretKeys} of them, a real request that did something the
          rule says it shouldn&rsquo;t, and for {REAL_APPS.secretKeys}, the key itself in a
          committed file. We haven&rsquo;t yet checked each one with the app&rsquo;s owner, so we
          don&rsquo;t claim a false-alarm rate. In {REAL_APPS.mayDiffer} of the apps that ran, the
          local copy of some tables may not match the live app, and those apps&rsquo; reports mark
          the results on them. One of the failures is an app whose Supabase service-role key is
          written into scripts committed to its public repo. We don&rsquo;t say which apps failed, or
          how.
        </p>

        <h2 className="mt-10 text-lg font-semibold text-[var(--fg)]">What this doesn&rsquo;t show</h2>
        <p className="mt-3">
          A rule that holds means test users couldn&rsquo;t break it, not that the app has no other
          problems: only the rules in the contract are tested. Rules not tested are listed with the
          reason, never counted as passes. The{" "}
          <Link className={linkClass} href="/trust">
            trust page
          </Link>{" "}
          says what ValidationRoom touches while it does this.
        </p>
      </div>
    </div>
  );
}
