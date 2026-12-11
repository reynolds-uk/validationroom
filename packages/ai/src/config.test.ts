import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS, modelRoles, readAiConfig } from "./config.js";

describe("readAiConfig", () => {
  it("uses whichever two vendor keys are set", () => {
    const config = readAiConfig({
      ANTHROPIC_API_KEY: "a",
      GOOGLE_GENERATIVE_AI_API_KEY: "g",
    });

    expect(config.vendors).toEqual(["anthropic", "google"]);
    expect(config.models).toEqual(DEFAULT_MODELS);
  });

  it("enables every vendor from one gateway key", () => {
    const config = readAiConfig({ AI_GATEWAY_API_KEY: "gateway" });
    expect(config.vendors).toEqual(["anthropic", "openai", "google"]);
  });

  it("adds the free OpenAI-compatible routes when their keys are set", () => {
    const config = readAiConfig({ OPENROUTER_API_KEY: "or", OPENCODE_API_KEY: "oc" });
    expect(config.vendors).toEqual(["openrouter", "opencode"]);
    expect(config.models.openrouter).toBe("openrouter/free");
  });

  it("doesn't route the free providers through the gateway", () => {
    const config = readAiConfig({ AI_GATEWAY_API_KEY: "gateway", OPENROUTER_API_KEY: "or" });
    expect(config.vendors).toEqual(["anthropic", "openai", "google", "openrouter"]);
  });

  it("reads model and explain overrides", () => {
    const config = readAiConfig({
      OPENAI_API_KEY: "o",
      ANTHROPIC_API_KEY: "a",
      VR_MODEL_OPENAI: "cheaper",
      VR_EXPLAIN_VENDOR: "openai",
    });

    expect(config.models.openai).toBe("cheaper");
    expect(config.explainVendor).toBe("openai");
  });

  it("ignores an explain vendor with no key", () => {
    const config = readAiConfig({ ANTHROPIC_API_KEY: "a", VR_EXPLAIN_VENDOR: "google" });
    expect(config.explainVendor).toBe("anthropic");
  });

  it("has no vendors and no models without keys", () => {
    const config = readAiConfig({});
    expect(config.vendors).toEqual([]);
    expect(modelRoles(config)).toEqual([]);
  });
});

describe("modelRoles", () => {
  it("gives every vendor rules and hypotheses, and one vendor explain", () => {
    const config = readAiConfig({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" });
    const roles = modelRoles(config);

    expect(roles).toEqual([
      {
        vendor: "anthropic",
        model: DEFAULT_MODELS.anthropic,
        roles: ["rules", "hypotheses", "explain"],
      },
      { vendor: "openai", model: DEFAULT_MODELS.openai, roles: ["rules", "hypotheses"] },
    ]);
  });
});
