import { describe, expect, it } from "vitest";
import type { RuleResult } from "@validationroom/core/types";
import { PromptCache } from "./cache.js";
import { explainResults, renderExplanation } from "./explain.js";
import type { ModelClient, ModelRequest } from "./model.js";

const RESULTS: RuleResult[] = [
  { rule: "expenses-owner-only", outcome: "proven_fail", detail: "vr_b read 2 of vr_a's rows." },
  { rule: "profiles-private", outcome: "not_reproduced" },
  { rule: "receipts-bucket", outcome: "not_tested", reason: "Bucket not found." },
];

function client(requests: ModelRequest[], body: unknown): ModelClient {
  return {
    spec: { vendor: "google", model: "cheap" },
    generate: async (request) => {
      requests.push(request);
      return { text: JSON.stringify(body), usage: { inputTokens: 3, outputTokens: 2 } };
    },
  };
}

describe("explainResults", () => {
  it("keeps a fix prompt only for a proven_fail rule", async () => {
    const requests: ModelRequest[] = [];
    const explanation = await explainResults({
      appName: "expenses",
      results: RESULTS,
      client: client(requests, {
        summary: "One rule failed.",
        fixes: [
          { rule: "expenses-owner-only", prompt: "Scope the expenses select to the owner." },
          { rule: "profiles-private", prompt: "This should not be here." },
          { rule: "made-up-rule", prompt: "Neither should this." },
        ],
      }),
      cache: PromptCache.memory(),
    });

    expect(explanation.summary).toBe("One rule failed.");
    expect(explanation.fixes).toEqual([
      { rule: "expenses-owner-only", prompt: "Scope the expenses select to the owner." },
    ]);
  });

  it("sends the judged results only, with no evidence bodies", async () => {
    const requests: ModelRequest[] = [];
    await explainResults({
      appName: "expenses",
      results: RESULTS,
      client: client(requests, { summary: "", fixes: [] }),
      cache: PromptCache.memory(),
    });

    const prompt = requests[0]?.prompt ?? "";
    expect(prompt).toContain("expenses-owner-only");
    expect(prompt).toContain("not_tested");
    expect(prompt).not.toContain("markers");
    expect(prompt).not.toContain("body");
  });

  it("survives a model that returns no JSON object", async () => {
    const bad: ModelClient = {
      spec: { vendor: "google", model: "cheap" },
      generate: async () => ({ text: "plain words", usage: { inputTokens: 1, outputTokens: 1 } }),
    };

    const explanation = await explainResults({
      appName: "expenses",
      results: RESULTS,
      client: bad,
      cache: PromptCache.memory(),
    });
    expect(explanation).toEqual({ summary: "", fixes: [] });
  });
});

describe("renderExplanation", () => {
  it("renders nothing for an empty explanation", () => {
    expect(renderExplanation({ summary: "", fixes: [] })).toBe("");
  });

  it("renders the summary and each fix prompt", () => {
    const text = renderExplanation({
      summary: "One rule failed.",
      fixes: [{ rule: "r", prompt: "Fix it." }],
    });
    expect(text).toContain("## Explanation");
    expect(text).toContain("One rule failed.");
    expect(text).toContain("### Fix prompt: r");
    expect(text).toContain("Fix it.");
  });
});
