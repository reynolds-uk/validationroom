import Link from "next/link";

import { ThemeToggle } from "./theme-toggle";

const GITHUB_URL = "https://github.com/reynolds-uk/validationroom";

const links = [
  { href: "/docs", label: "Docs" },
  { href: "/#faq", label: "Questions" },
  { href: "/pqc", label: "Encryption check" },
  { href: "/trust", label: "Trust" },
  { href: GITHUB_URL, label: "GitHub", external: true },
];

function NavLinks() {
  return (
    <nav aria-label="Primary" className="flex items-center gap-5 text-sm">
      {links.map((link) =>
        link.external ? (
          <a
            key={link.href}
            href={link.href}
            className="text-[var(--muted)] hover:text-[var(--fg)]"
            rel="noreferrer noopener"
          >
            {link.label}
          </a>
        ) : (
          <Link
            key={link.href}
            href={link.href}
            className="text-[var(--muted)] hover:text-[var(--fg)]"
          >
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}

function Monogram() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6.5 3.5h-3v13h3M13.5 3.5h3v13h-3" />
      <path d="M7.4 10.2l1.9 1.9 3.5-3.8" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-[var(--border)]">
      <div className="vr-container flex items-center justify-between gap-4 py-4">
        <Link href="/" className="flex items-center gap-2 text-[15px] font-semibold">
          <span className="text-[var(--muted)]">
            <Monogram />
          </span>
          <span>ValidationRoom</span>
        </Link>
        <div className="hidden md:flex md:items-center md:gap-6">
          <NavLinks />
          <ThemeToggle />
        </div>
        <div className="md:hidden">
          <ThemeToggle />
        </div>
      </div>
      <div className="vr-container pb-3 md:hidden">
        <NavLinks />
      </div>
    </header>
  );
}
