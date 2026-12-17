import path from "node:path";

import { GITHUB_URL } from "./site";

/** Where each copied file lives in the repository, so its relative links can point back there. */
export const REPO_PATH: Record<string, string> = {
  "checks.md": "docs/checks.md",
  "mcp.md": "docs/mcp.md",
  "vercel.md": "docs/vercel.md",
  "receipt-format.md": "docs/receipt-format.md",
  "action.md": "action/README.md",
};

/** Pages of the site that a repository guide links to as a file. */
const SITE_PAGE: Record<string, string> = {
  "docs/checks.md": "/docs/checks",
  "docs/mcp.md": "/docs/agents",
  "docs/vercel.md": "/docs/vercel",
  "docs/receipt-format.md": "/docs/receipt-format",
  "docs/threat-model.md": "/docs/threat-model",
  "action/README.md": "/docs/github-actions",
};

/** A link written relative to the guide's own folder, as a link that works on the site. */
export function siteLink(href: string, repoPath: string): string {
  if (/^(?:[a-z]+:|\/|#)/i.test(href)) {
    return href;
  }
  const [file = "", hash] = href.split("#");
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(repoPath), file));
  const page = SITE_PAGE[resolved];
  const suffix = hash === undefined ? "" : `#${hash}`;
  if (page !== undefined) {
    return `${page}${suffix}`;
  }
  const kind = /\.[a-z0-9]+$/i.test(resolved) ? "blob" : "tree";
  return `${GITHUB_URL}/${kind}/main/${resolved}${suffix}`;
}
