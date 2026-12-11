import { readFile } from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Spec",
  description:
    "The ValidationRoom specification: scope, principles, the contract, the receipt, the passport and the plugin interface.",
  alternates: { canonical: "/spec" },
};

export const dynamic = "force-static";

export default async function SpecPage() {
  const source = await readFile(path.join(process.cwd(), "content", "spec.md"), "utf-8");
  const html = (await marked.parse(source, { gfm: true }))
    // Scrollable blocks need to be reachable from the keyboard.
    .replaceAll("<pre>", '<pre tabindex="0">')
    .replaceAll("<table>", '<table tabindex="0">')
    // One table in SPEC.md has a header row of empty cells, which says nothing to a reader.
    .replace(/<thead>\s*<tr>\s*(<th[^>]*><\/th>\s*)+<\/tr>\s*<\/thead>/g, "");

  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[46rem]">
        <p className="mb-8 text-sm text-[var(--muted)]">
          The specification is the source of truth for the build. This page renders the
          repository&rsquo;s SPEC.md.
        </p>
        <article className="prose-vr" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}
