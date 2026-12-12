import { describe, expect, it } from "vitest";
import { MockLanguageModelV3 } from "ai/test";
import type { AiConfig } from "./config.js";
import { aiSdkClientForModel, createAiClients, resolveLanguageModel } from "./gateway.js";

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

const SCHEMA = {
  type: "object",
  required: ["rules"],
  properties: { rules: { type: "array", items: { type: "object" } } },
};

describe("structured requests to models without strict output", () => {
  it("asks again for plain JSON when the vendor is OpenAI-compatible", async () => {
    const model = mockModel('Here you go:\n```json\n{"rules": []}\n```');
    const client = aiSdkClientForModel({ vendor: "openrouter", model: "mock" }, model);

    const response = await client.generate({ role: "rules", system: "s", prompt: "p", schema: SCHEMA });

    expect(JSON.parse(response.text)).toEqual({ rules: [] });
    expect(model.doGenerateCalls.length).toBeGreaterThanOrEqual(2);
    const lastPrompt = JSON.stringify(model.doGenerateCalls.at(-1)?.prompt);
    expect(lastPrompt).toContain("Reply with one JSON object only");
  });

  it("passes the error on for vendors with structured output", async () => {
    const client = aiSdkClientForModel(
      { vendor: "anthropic", model: "mock" },
      mockModel("not json at all"),
    );

    await expect(
      client.generate({ role: "rules", system: "s", prompt: "p", schema: SCHEMA }),
    ).rejects.toThrow();
  });
});

function config(overrides: Partial<AiConfig>): AiConfig {
  return {
    vendorKeys: {},
    models: {
      anthropic: "claude-haiku-4-5",
      openai: "gpt-5-mini",
      google: "gemini-2.5-flash",
      openrouter: "openrouter/free",
      opencode: "free",
    },
    explainVendor: "anthropic",
    vendors: [],
    ...overrides,
  };
}

// Building a model sends nothing; these keys are placeholders.
describe("resolveLanguageModel", () => {
  it("builds a direct client for each vendor with a key", () => {
    const keys = {
      anthropic: "test-a",
      openai: "test-o",
      google: "test-g",
      openrouter: "test-r",
      opencode: "test-z",
    };
    for (const vendor of ["anthropic", "openai", "google", "openrouter", "opencode"] as const) {
      const model = resolveLanguageModel(
        { vendor, model: "m" },
        config({ vendorKeys: { [vendor]: keys[vendor] } }),
      );
      expect(model).toBeDefined();
    }
  });

  it("uses the gateway for the vendors it serves", () => {
    const model = resolveLanguageModel(
      { vendor: "anthropic", model: "m" },
      config({ gatewayApiKey: "test-gw" }),
    );
    expect(model).toMatchObject({ modelId: "anthropic/m" });
  });

  it("says which key is missing", () => {
    expect(() => resolveLanguageModel({ vendor: "openai", model: "m" }, config({}))).toThrow(
      /No API key for openai/,
    );
    expect(() =>
      resolveLanguageModel({ vendor: "openrouter", model: "m" }, config({ gatewayApiKey: "test-gw" })),
    ).toThrow(/No API key for OpenRouter/);
  });

  it("refuses a vendor it has no provider for", () => {
    expect(() =>
      resolveLanguageModel(
        { vendor: "mistral" as never, model: "m" },
        config({ vendorKeys: { ["mistral" as never]: "test-m" } }),
      ),
    ).toThrow(/No provider for mistral/);
  });
});

describe("createAiClients", () => {
  it("makes one client per configured vendor, in order", () => {
    const clients = createAiClients(
      config({
        vendorKeys: { google: "test-g", anthropic: "test-a" },
        vendors: ["google", "anthropic"],
      }),
    );
    expect(clients.map((client) => client.spec)).toEqual([
      { vendor: "google", model: "gemini-2.5-flash" },
      { vendor: "anthropic", model: "claude-haiku-4-5" },
    ]);
  });
});
