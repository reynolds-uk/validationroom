"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { DOCS_NAV, DOCS_PAGES } from "@/lib/docs-nav";

function same(path: string, href: string): boolean {
  return path.replace(/\/$/, "") === href.replace(/\/$/, "");
}

function Groups({ path, onPick }: { path: string; onPick?: () => void }) {
  return (
    <div className="space-y-6">
      {DOCS_NAV.map((group) => (
        <div key={group.title}>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--subtle)]">{group.title}</p>
          <ul className="mt-2 space-y-0.5">
            {group.links.map((link) => {
              const current = same(path, link.href);
              const className = `block rounded px-2 py-1 text-sm ${
                current
                  ? "bg-[var(--hover)] font-medium text-[var(--fg)]"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`;
              return (
                <li key={link.href}>
                  {link.href.startsWith("http") ? (
                    <a href={link.href} rel="noreferrer noopener" className={className}>
                      {link.label}
                    </a>
                  ) : (
                    <Link
                      href={link.href}
                      className={className}
                      aria-current={current ? "page" : undefined}
                      onClick={onPick}
                    >
                      {link.label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The docs sidebar. On a narrow screen it folds into a menu above the page. */
export function DocsNav() {
  const path = usePathname() ?? "/docs";
  const [open, setOpen] = useState(false);
  const here = DOCS_PAGES.find((link) => same(path, link.href));
  return (
    <nav aria-label="Docs">
      <div className="lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
        >
          <span>
            <span className="text-[var(--subtle)]">Docs · </span>
            {here?.label ?? "Menu"}
          </span>
          <span aria-hidden="true" className="text-[var(--subtle)]">
            {open ? "Close" : "Menu"}
          </span>
        </button>
        {open ? (
          <div className="mt-3 rounded-lg border border-[var(--border)] p-4">
            <Groups path={path} onPick={() => setOpen(false)} />
          </div>
        ) : null}
      </div>
      <div className="hidden lg:block">
        <Groups path={path} />
      </div>
    </nav>
  );
}

/** Previous and next page, in the sidebar's order. */
export function DocsPager() {
  const path = usePathname() ?? "/docs";
  const index = DOCS_PAGES.findIndex((link) => same(path, link.href));
  if (index === -1) {
    return null;
  }
  const previous = DOCS_PAGES[index - 1];
  const next = DOCS_PAGES[index + 1];
  return (
    <div className="mt-14 flex justify-between gap-4 border-t border-[var(--border)] pt-6 text-sm">
      {previous === undefined ? (
        <span />
      ) : (
        <Link href={previous.href} className="text-[var(--muted)] hover:text-[var(--fg)]">
          ← {previous.label}
        </Link>
      )}
      {next === undefined ? null : (
        <Link href={next.href} className="text-right text-[var(--muted)] hover:text-[var(--fg)]">
          {next.label} →
        </Link>
      )}
    </div>
  );
}

interface Heading {
  id: string;
  text: string;
}

/** The page's own headings, read from the page once it is shown. */
export function DocsOnThisPage() {
  const path = usePathname();
  const [headings, setHeadings] = useState<Heading[]>([]);
  useEffect(() => {
    const found = [...document.querySelectorAll<HTMLElement>("#docs-article h2[id]")].map((element) => ({
      id: element.id,
      text: element.textContent ?? "",
    }));
    setHeadings(found);
  }, [path]);
  if (headings.length < 2) {
    return null;
  }
  return (
    <nav aria-label="On this page" className="text-sm">
      <p className="text-xs font-medium uppercase tracking-wider text-[var(--subtle)]">On this page</p>
      <ul className="mt-2 space-y-1.5">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a href={`#${heading.id}`} className="text-[var(--muted)] hover:text-[var(--fg)]">
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
