import { describe, expect, it } from "vitest";
import { MockLanguageModelV3 } from "ai/test";
import { aiSdkClientForModel } from "./gateway.js";

function mockModel(text: string): MockLanguageModelV3 {
  return new MockLanguageModelV3({
    doGenerate: {
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 5, text: 5, reasoning: 0 },
      },
      warnings: [],
    },
  });
}

describe("aiSdkClientForModel", () => {
  it("returns text for a plain request and maps usage", async () => {
    const client = aiSdkClientForModel({ vendor: "anthropic", model: "mock" }, mockModel("hello"));
    const response = await client.generate({ role: "explain", system: "s", prompt: "p" });

    expect(response.text).toBe("hello");
    expect(response.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
  });

  it("parses a structured answer to JSON text", async () => {
    const client = aiSdkClientForModel(
      { vendor: "openai", model: "mock" },
      mockModel(JSON.stringify({ rules: [{ type: "private", tables: ["public.expenses"] }] })),
    );
    const response = await client.generate({
      role: "rules",
      system: "s",
      prompt: "p",
      schema: {
        type: "object",
        required: ["rules"],
        properties: { rules: { type: "array", items: { type: "object" } } },
      },
    });

    expect(JSON.parse(response.text)).toEqual({
      rules: [{ type: "private", tables: ["public.expenses"] }],
    });
  });
});

describe("extractJson", () => {
  it("reads a JSON object out of a fenced or chatty reply", async () => {
    const { extractJson } = await import("./gateway.js");
    expect(extractJson('Sure!\n```json\n{"rules": []}\n```\nHope that helps.')).toBe('{"rules": []}');
    expect(extractJson('{"a": {"b": 1}}')).toBe('{"a": {"b": 1}}');
  });
});
