import { readFile } from "node:fs/promises";
import path from "node:path";
import { marked } from "marked";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Spec",
  description:
    "The ValidationRoom v0.1 specification: scope, principles, the contract, the receipt and the definition of done.",
};

export const dynamic = "force-static";

export default async function SpecPage() {
  const source = await readFile(path.join(process.cwd(), "content", "spec.md"), "utf-8");
  const html = await marked.parse(source, { gfm: true });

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
