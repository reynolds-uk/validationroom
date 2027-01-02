// The docs section's sidebar: groups, and one page per topic. The order here
// is also the order of the previous and next links and of /llms-full.txt.

export interface DocsLink {
  href: string;
  label: string;
  /** Where the page's text lives, for /llms-full.txt. Left out for pages that aren't docs text. */
  source?: { kind: "mdx" | "repo"; file: string };
}

export interface DocsGroup {
  title: string;
  links: DocsLink[];
}

const GITHUB = "https://github.com/reynolds-uk/validationroom";
const mdx = (slug: string): DocsLink["source"] => ({
  kind: "mdx",
  file: slug.length === 0 ? "app/docs/page.mdx" : `app/docs/${slug}/page.mdx`,
});
const repo = (file: string): DocsLink["source"] => ({ kind: "repo", file });

export const DOCS_NAV: DocsGroup[] = [
  {
    title: "Start",
    links: [
      { href: "/docs", label: "Quick start", source: mdx("") },
      { href: "/docs/demo", label: "See it work" },
      { href: "/docs/map", label: "The access map", source: mdx("map") },
      { href: "/docs/how-it-works", label: "How it works", source: mdx("how-it-works") },
      { href: "/docs/outcomes", label: "What a result means", source: mdx("outcomes") },
      { href: "/docs/compare", label: "Beside other tools", source: mdx("compare") },
      { href: "/docs/questions", label: "Questions" },
    ],
  },
  {
    title: "Your app",
    links: [
      { href: "/docs/supabase", label: "Supabase apps", source: mdx("supabase") },
      { href: "/docs/test-rls", label: "Test Row Level Security", source: mdx("test-rls") },
      { href: "/docs/without-supabase", label: "Apps without Supabase", source: mdx("without-supabase") },
      { href: "/docs/own-sign-in", label: "Apps with their own sign-in", source: mdx("own-sign-in") },
    ],
  },
  {
    title: "Rules",
    links: [
      { href: "/docs/contract", label: "The rules file", source: mdx("contract") },
      { href: "/docs/checks", label: "Write your own check", source: repo("checks.md") },
      { href: "/docs/models", label: "A second AI checks the first", source: mdx("models") },
    ],
  },
  {
    title: "Run it",
    links: [
      { href: "/docs/agents", label: "With any coding agent", source: repo("mcp.md") },
      { href: "/docs/claude-code", label: "Claude Code plugin", source: mdx("claude-code") },
      { href: "/docs/github-actions", label: "In GitHub Actions", source: repo("action.md") },
      { href: "/docs/vercel", label: "Stop a release", source: repo("vercel.md") },
      { href: "/docs/verify", label: "Rules, in the terminal", source: mdx("verify") },
    ],
  },
  {
    title: "Results",
    links: [
      { href: "/docs/receipts", label: "Receipts", source: mdx("receipts") },
      { href: "/docs/passport", label: "The passport", source: mdx("passport") },
      { href: "/verify", label: "Check a receipt online" },
    ],
  },
  {
    title: "Reference",
    links: [
      { href: "/docs/receipt-format", label: "Receipt format", source: repo("receipt-format.md") },
      { href: "/docs/encryption-check", label: "Encryption check", source: mdx("encryption-check") },
      { href: "/docs/plugin-sdk", label: "Plugin guide" },
      { href: "/docs/threat-model", label: "Threat model" },
      { href: "/plugins", label: "What it tests" },
      { href: "/accuracy", label: "Accuracy" },
      { href: "/spec", label: "Spec" },
      { href: `${GITHUB}/blob/main/CHANGELOG.md`, label: "Changelog" },
    ],
  },
];

/** The pages inside /docs, in reading order. */
export const DOCS_PAGES: DocsLink[] = DOCS_NAV.flatMap((group) => group.links).filter((link) =>
  link.href === "/docs" || link.href.startsWith("/docs/"),
);
