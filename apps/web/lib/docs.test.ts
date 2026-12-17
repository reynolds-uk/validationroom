import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DOCS_NAV, DOCS_PAGES } from "./docs-nav";
import { REPO_PATH, siteLink } from "./repo-links";
import { slugify } from "./slug";

describe("the docs sidebar", () => {
  it("has no page twice, and every docs page it names exists", () => {
    const hrefs = DOCS_NAV.flatMap((group) => group.links).map((link) => link.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const page of DOCS_PAGES) {
      const slug = page.href.replace(/^\/docs\/?/, "");
      const folder = new URL(`../app/docs/${slug}${slug.length === 0 ? "" : "/"}`, import.meta.url);
      const found = ["page.mdx", "page.tsx"].some((file) => existsSync(new URL(file, folder)));
      expect(found, page.href).toBe(true);
    }
  });

  it("knows where each page's words come from, and the repository has each guide", () => {
    for (const page of DOCS_PAGES) {
      if (page.source?.kind === "mdx") {
        expect(existsSync(new URL(`../${page.source.file}`, import.meta.url)), page.source.file).toBe(true);
      }
      if (page.source?.kind === "repo") {
        const repoPath = REPO_PATH[page.source.file];
        expect(repoPath, page.source.file).toBeDefined();
        expect(existsSync(new URL(`../../../${repoPath ?? ""}`, import.meta.url)), repoPath).toBe(true);
      }
    }
  });
});

describe("links in a guide from the repository", () => {
  it("point at the site's own page when there is one, and at GitHub otherwise", () => {
    expect(siteLink("../docs/vercel.md", "action/README.md")).toBe("/docs/vercel");
    expect(siteLink("receipt-format.md#results", "docs/checks.md")).toBe("/docs/receipt-format#results");
    expect(siteLink("../examples/release-gate", "docs/vercel.md")).toBe(
      "https://github.com/reynolds-uk/validationroom/tree/main/examples/release-gate",
    );
    expect(siteLink("../examples/release-gate/validationroom.yml", "docs/vercel.md")).toBe(
      "https://github.com/reynolds-uk/validationroom/blob/main/examples/release-gate/validationroom.yml",
    );
  });

  it("leaves a full address, a site path and a place on the page alone", () => {
    for (const href of ["https://vercel.com/docs", "/docs", "#steps", "mailto:a@b.c"]) {
      expect(siteLink(href, "docs/vercel.md")).toBe(href);
    }
  });
});

describe("slugify", () => {
  it("makes a heading into an id", () => {
    expect(slugify("What you need")).toBe("what-you-need");
    expect(slugify("When migrations don&#39;t replay")).toBe("when-migrations-don-t-replay");
    expect(slugify("  `init` & verify  ")).toBe("init-verify");
  });
});
