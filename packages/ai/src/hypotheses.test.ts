import { describe, expect, it } from "vitest";
import type { AppModel, Contract, ProbePlugin } from "@validationroom/core";
import { PromptCache } from "./cache.js";
import type { ModelClient, Vendor } from "./model.js";
import {
  proposeHypotheses,
  validateHypotheses,
  type ConcernProposal,
  type HypothesisProposal,
} from "./hypotheses.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const CONTRACT: Contract = {
  version: "0.1",
  app: { name: "test" },
  rules: [
    {
      id: "expenses-owner-only",
      type: "isolation",
      table: "public.expenses",
      owner: "user_id",
      operations: ["select"],
    },
  ],
};

function plugin(accepts: boolean): ProbePlugin {
  return {
    id: "vr/test",
    version: "0.1.0",
    handles: ["isolation"],
    permissions: { targets: ["supabase-rest"], needsServiceRole: false },
    plan: (rule, _model, hypotheses) => {
      const extra = accepts ? hypotheses[0]?.case : undefined;
      return [
        {
          id: "base",
          rule: rule.id,
          persona: "vr_a",
          description: "base case",
          ...(extra === undefined ? {} : { params: extra }),
        },
      ];
    },
    run: async () => {
      throw new Error("not run in this test");
    },
    judge: () => ({ outcome: "not_reproduced" }),
  };
}

function proposal(vendor: Vendor): HypothesisProposal {
  return { vendor, rule: "expenses-owner-only", case: { persona: "vr_b" } };
}

describe("validateHypotheses", () => {
  it("keeps a case that changes what the plugin plans", () => {
    const result = validateHypotheses({
      proposals: [proposal("anthropic"), proposal("openai")],
      concerns: [],
      contract: CONTRACT,
      model: MODEL,
      plugins: [plugin(true)],
    });

    expect(result.hypotheses).toHaveLength(1);
    expect(result.hypotheses[0]).toEqual({
      rule: "expenses-owner-only",
      case: { persona: "vr_b" },
    });
    expect(result.advisories).toEqual([]);
  });

  it("drops a case the plugin ignores and only advises when two vendors raised it", () => {
    const result = validateHypotheses({
      proposals: [proposal("anthropic"), proposal("openai")],
      concerns: [],
      contract: CONTRACT,
      model: MODEL,
      plugins: [plugin(false)],
    });

    expect(result.hypotheses).toEqual([]);
    expect(result.dropped).toHaveLength(2);
    expect(result.advisories).toHaveLength(1);
    expect(result.advisories[0]?.detail).toContain("raised by anthropic, openai");
  });

  it("does not advise on a concern only one vendor raised", () => {
    const result = validateHypotheses({
      proposals: [proposal("anthropic")],
      concerns: [],
      contract: CONTRACT,
      model: MODEL,
      plugins: [plugin(false)],
    });

    expect(result.advisories).toEqual([]);
  });

  it("keeps a shared free-text concern from two vendors", () => {
    const concerns: ConcernProposal[] = [
      { vendor: "anthropic", concern: "The owner column may be nullable." },
      { vendor: "google", concern: "the owner column may be nullable." },
    ];
    const result = validateHypotheses({
      proposals: [],
      concerns,
      contract: CONTRACT,
      model: MODEL,
      plugins: [plugin(true)],
    });

    expect(result.advisories).toHaveLength(1);
    expect(result.advisories[0]?.detail).toContain("anthropic, google");
  });

  it("drops a case for a rule that is not in the contract", () => {
    const result = validateHypotheses({
      proposals: [{ vendor: "openai", rule: "ghost", case: {} }],
      concerns: [],
      contract: CONTRACT,
      model: MODEL,
      plugins: [plugin(true)],
    });

    expect(result.dropped[0]?.reason).toContain("not in the contract");
  });
});

function client(vendor: Vendor, body: unknown): ModelClient {
  return {
    spec: { vendor, model: `${vendor}-cheap` },
    generate: async () => ({
      text: JSON.stringify(body),
      usage: { inputTokens: 1, outputTokens: 1 },
    }),
  };
}

describe("proposeHypotheses", () => {
  it("reads cases and concerns from every vendor", async () => {
    const result = await proposeHypotheses({
      contract: CONTRACT,
      appModel: MODEL,
      clients: [
        client("anthropic", {
          hypotheses: [{ rule: "expenses-owner-only", case: { persona: "vr_b" } }],
          concerns: ["Check the admin role."],
        }),
        client("openai", { hypotheses: [], concerns: [] }),
      ],
      cache: PromptCache.memory(),
    });

    expect(result.hypotheses).toEqual([
      { vendor: "anthropic", rule: "expenses-owner-only", case: { persona: "vr_b" } },
    ]);
    expect(result.concerns).toEqual([{ vendor: "anthropic", concern: "Check the admin role." }]);
  });

  it("keeps going when one vendor fails", async () => {
    const failing: ModelClient = {
      spec: { vendor: "google", model: "cheap" },
      generate: async () => {
        throw new Error("no key");
      },
    };

    const result = await proposeHypotheses({
      contract: CONTRACT,
      appModel: MODEL,
      clients: [client("anthropic", { hypotheses: [], concerns: [] }), failing],
      cache: PromptCache.memory(),
    });
    expect(result.hypotheses).toEqual([]);
  });
});
