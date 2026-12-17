import { readFile } from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";

import { REPO_PATH, siteLink } from "@/lib/repo-links";
import { slugify } from "@/lib/slug";

// Renders one of the repository's own guides as a docs page, so the guide in
// the repo and the page on the site are the same words. The files are copied
// into content/ at build time by scripts/sync-spec.mjs.

export async function repoDocHtml(file: string): Promise<string> {
  const repoPath = REPO_PATH[file];
  if (repoPath === undefined) {
    throw new Error(`No repository guide is registered as ${file}.`);
  }
  const source = await readFile(path.join(process.cwd(), "content", file), "utf-8");
  const html = await marked.parse(source, { gfm: true });
  return (
    html
      // Scrollable blocks need to be reachable from the keyboard.
      .replaceAll("<pre>", '<pre tabindex="0">')
      .replaceAll("<table>", '<table tabindex="0">')
      // Headings get ids, for the list of what is on the page.
      .replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_all, level: string, inner: string) => {
        // The heading's words without its tags. Only letters and digits reach the id.
        const words = inner
          .split("<")
          .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
          .join("");
        const id = slugify(words);
        return `<h${level} id="${id}">${inner}</h${level}>`;
      })
      .replace(/href="([^"]+)"/g, (_all, href: string) => {
        const target = siteLink(href, repoPath);
        const outside = /^https?:/i.test(target);
        return `href="${target}"${outside ? ' rel="noreferrer noopener"' : ""}`;
      })
  );
}

export async function RepoDoc({ file }: { file: string }) {
  const html = await repoDocHtml(file);
  return <div className="prose-vr" dangerouslySetInnerHTML={{ __html: html }} />;
}
