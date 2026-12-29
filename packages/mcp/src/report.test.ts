import { describe, expect, it } from "vitest";
import { parseExplanation } from "./report.js";

describe("parseExplanation", () => {
  it("returns undefined when the report has no explanation", () => {
    expect(parseExplanation("# Report\n\nAll rules were not_reproduced.\n")).toBeUndefined();
  });

  it("reads the summary and every fix prompt", () => {
    const report = [
      "# Report",
      "",
      "## Explanation",
      "",
      "Two rules failed.",
      "",
      "### Fix prompt: a",
      "",
      "Fix a first.",
      "",
      "### Fix prompt: b",
      "",
      "Then fix b.",
      "",
    ].join("\n");
    expect(parseExplanation(report)).toEqual({
      summary: "Two rules failed.",
      fixes: [
        { rule: "a", prompt: "Fix a first." },
        { rule: "b", prompt: "Then fix b." },
      ],
    });
  });

  it("keeps a multi-line fix prompt together", () => {
    const report = [
      "## Explanation",
      "",
      "Summary.",
      "",
      "### Fix prompt: expenses",
      "",
      "Scope the policy.",
      "",
      "Add a test for persona B.",
      "",
    ].join("\n");
    expect(parseExplanation(report)).toEqual({
      summary: "Summary.",
      fixes: [{ rule: "expenses", prompt: "Scope the policy.\n\nAdd a test for persona B." }],
    });
  });

  it("stops at the section that follows, so the last prompt holds only its own words", () => {
    const parsed = parseExplanation(
      "# Report\n\n## Explanation\n\nOne thing broke.\n\n### Fix prompt: private-routes\n\nCheck the user first.\n\n## Ways into the data\n\n| Way in | Found |\n",
    );
    expect(parsed?.fixes).toEqual([{ rule: "private-routes", prompt: "Check the user first." }]);
  });

  it("reads a summary-only explanation as no fixes", () => {
    expect(parseExplanation("## Explanation\n\nNothing failed.\n")).toEqual({
      summary: "Nothing failed.",
      fixes: [],
    });
  });
});
