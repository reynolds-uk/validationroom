import type { Metadata } from "next";
import Link from "next/link";

import { registry } from "@/lib/registry";
import { curly } from "@/lib/typography";
import { NOT_TESTED, WHAT_IT_TESTS } from "@/lib/what-it-tests";

export const metadata: Metadata = {
  title: "What it tests",
  description:
    "Everything ValidationRoom tests in an app: what one user can do to another, what a stranger can reach, roles, secret keys and webhooks, and what it doesn't test yet.",
  alternates: { canonical: "/plugins" },
};

const versions = new Map(registry.map((entry) => [entry.id, entry.version]));

export default function WhatItTestsPage() {
  return (
    <div className="vr-container pt-12 sm:pt-16">
      <div className="max-w-[42rem] pb-12">
        <h1 className="vr-heading text-3xl font-semibold sm:text-4xl">What it tests</h1>
        <p className="mt-5 text-[17px] leading-7 text-[var(--muted)]">
          Start with the{" "}
          <Link href="/docs/map" className="vr-link">
            access map
          </Link>
          , which shows what a stranger can reach and needs no rules. Nearly everything below is a rule
          you can keep in your{" "}
          <Link href="/docs/contract" className="vr-link">
            rules file
          </Link>
          . Most rules send real requests to a copy of your app and go by what came back.
        </p>
      </div>

      {WHAT_IT_TESTS.map((group) => (
        <section key={group.title} className="vr-row" aria-label={group.title}>
          <div className="vr-side">
            <h2>{curly(group.title)}</h2>
            <p>{curly(group.intro)}</p>
          </div>
          <ul className="vr-tested">
            {group.items.map((item) => (
              <li key={`${item.plugin} ${item.rule ?? ""}`}>
                <p>{curly(item.says)}</p>
                <p>
                  {item.worksOn}
                  {item.rule === undefined ? null : (
                    <>
                      , rule type <code>{item.rule}</code>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className="vr-row" aria-label="What it doesn't test yet">
        <div className="vr-side">
          <h2>What it doesn&rsquo;t test yet</h2>
          <p>
            <Link href="/accuracy">How well it finds the rest</Link>
          </p>
        </div>
        <ul className="vr-tested">
          {NOT_TESTED.map((line) => (
            <li key={line}>
              <p>{curly(line)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="vr-row" aria-label="Plugins and versions">
        <div className="vr-side">
          <h2>Plugins and versions</h2>
          <p>
            Each kind of test is a plugin that comes with the tool. A receipt records the version that
            ran, so two receipts with the same version were judged the same way.
          </p>
          <p>
            The tool runs only these. If you want to add one,{" "}
            <Link href="/docs/plugin-sdk">the guide</Link> says how. The list is also at{" "}
            <a href="/api/registry">/api/registry</a>.
          </p>
        </div>
        <table className="vr-versions">
          <caption className="sr-only">The version of each plugin</caption>
          <tbody>
            {[...versions].map(([id, version]) => (
              <tr key={id}>
                <th scope="row">{id}</th>
                <td>{version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
