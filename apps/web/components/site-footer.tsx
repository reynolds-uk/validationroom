import Link from "next/link";

import { GITHUB_URL, NPM_URL } from "@/lib/site";

const groups: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Use it",
    links: [
      { href: "/docs", label: "Quick start" },
      { href: "/docs/map", label: "The access map" },
      { href: "/docs/agents", label: "Coding agents" },
      { href: "/docs/github-actions", label: "GitHub Actions" },
      { href: "/docs/contract", label: "Writing rules" },
    ],
  },
  {
    title: "Check it",
    links: [
      { href: "/trust", label: "What it can touch" },
      { href: "/plugins", label: "What it tests" },
      { href: "/accuracy", label: "How well it finds problems" },
      { href: "/p/reynolds-uk/validationroom", label: "Our own results" },
      { href: "/verify", label: "Check a receipt" },
      { href: "/pqc", label: "Encryption check" },
    ],
  },
  {
    title: "The project",
    links: [
      { href: GITHUB_URL, label: "GitHub" },
      { href: NPM_URL, label: "npm" },
      { href: "/spec", label: "Specification" },
      { href: "/legal", label: "Legal" },
    ],
  },
];

const linkClass = "text-[var(--muted)] hover:text-[var(--fg)]";

export function SiteFooter() {
  return (
    <footer className="mt-10 border-t border-[var(--border)]">
      <div className="vr-container grid gap-10 py-12 text-[15px] sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <p className="max-w-[18rem] leading-6 text-[var(--muted)] sm:col-span-3 lg:col-span-1">
          Created by{" "}
          <a
            className="underline underline-offset-4 hover:text-[var(--fg)]"
            href="https://www.valuecreator.io"
            rel="author noopener"
          >
            David Reynolds
          </a>
          . ValidationRoom is open source under the{" "}
          <a
            className="underline underline-offset-4 hover:text-[var(--fg)]"
            href="https://www.apache.org/licenses/LICENSE-2.0"
            rel="noreferrer noopener"
          >
            Apache 2.0 licence
          </a>{" "}
          and run by GIE Capital Limited.
        </p>
        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <p className="font-semibold">{group.title}</p>
            <ul className="mt-3 space-y-2">
              {group.links.map((link) => (
                <li key={link.href}>
                  {link.href.startsWith("http") ? (
                    <a className={linkClass} href={link.href} rel="noreferrer noopener">
                      {link.label}
                    </a>
                  ) : (
                    <Link className={linkClass} href={link.href}>
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
