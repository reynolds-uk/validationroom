import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { llmsIndex } from "./llms";
import { FAQS, SUMMARY, VERSION } from "./site";

describe("/llms.txt", () => {
  it("follows the llms.txt layout: a title, a one-line summary, then sections of links", () => {
    const text = llmsIndex();
    expect(text.startsWith("# ValidationRoom\n\n> ")).toBe(true);
    expect(text).toContain(`> ${SUMMARY}`);
    expect(text).toMatch(/^## Docs$/m);
    expect(text).toContain("https://validationroom.com/llms-full.txt");
  });

  it("answers every question the homepage answers, at the published version", () => {
    const text = llmsIndex();
    for (const faq of FAQS) {
      expect(text).toContain(`### ${faq.question}`);
      expect(text).toContain(faq.answer);
    }
    expect(text).toContain(`ValidationRoom ${VERSION}`);
  });
});

describe("the site's shared wording", () => {
  it("states the version the CLI is published at", () => {
    const cli = JSON.parse(
      readFileSync(new URL("../../../packages/cli/package.json", import.meta.url), "utf-8"),
    ) as { version: string };
    expect(VERSION).toBe(cli.version);
  });

  it("never calls an app secure, safe, certified or guaranteed", () => {
    const words = /\b(secure|safe|certified|guaranteed)\b/i;
    expect(SUMMARY).not.toMatch(words);
    for (const faq of FAQS) {
      expect(faq.question, faq.question).not.toMatch(words);
      expect(faq.answer, faq.question).not.toMatch(words);
    }
  });
});
