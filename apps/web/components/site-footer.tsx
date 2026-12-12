import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--border)]">
      <div className="vr-container flex flex-col gap-4 py-10 text-sm text-[var(--muted)] sm:flex-row sm:items-center sm:justify-between">
        <p>
          Open source ·{" "}
          <a
            className="hover:text-[var(--fg)]"
            href="https://www.apache.org/licenses/LICENSE-2.0"
            rel="noreferrer noopener"
          >
            Apache-2.0
          </a>
        </p>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-5">
          <a
            className="hover:text-[var(--fg)]"
            href="https://github.com/reynolds-uk/validationroom"
            rel="noreferrer noopener"
          >
            GitHub
          </a>
          <Link className="hover:text-[var(--fg)]" href="/spec">
            Spec
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/docs">
            Docs
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/plugins">
            Plugins
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/trust">
            Trust
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/accuracy">
            Accuracy
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/verify">
            Check a receipt
          </Link>
          <Link className="hover:text-[var(--fg)]" href="/legal">
            Legal
          </Link>
          <a
            className="hover:text-[var(--fg)]"
            href="https://www.bestpractices.dev/projects/18053"
            rel="noreferrer noopener"
          >
            OpenSSF Best Practices: passing
          </a>
        </nav>
      </div>
    </footer>
  );
}
