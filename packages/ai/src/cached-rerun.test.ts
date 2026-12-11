import { describe, expect, it } from "vitest";
import type { AppModel, Contract } from "@validationroom/core";
import { PromptCache } from "./cache.js";
import { explainResults } from "./explain.js";
import { proposeHypotheses } from "./hypotheses.js";
import type { ModelClient } from "./model.js";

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

function countingClient(body: unknown): { client: ModelClient; calls: () => number } {
  let calls = 0;
  return {
    client: {
      spec: { vendor: "anthropic", model: "cheap" },
      generate: async () => {
        calls += 1;
        return { text: JSON.stringify(body), usage: { inputTokens: 1, outputTokens: 1 } };
      },
    },
    calls: () => calls,
  };
}

describe("a cached re-run", () => {
  it("makes no new hypothesis call when the app model is unchanged", async () => {
    const { client, calls } = countingClient({ hypotheses: [], concerns: [] });
    const cache = PromptCache.memory();

    await proposeHypotheses({ contract: CONTRACT, appModel: MODEL, clients: [client], cache });
    await proposeHypotheses({ contract: CONTRACT, appModel: MODEL, clients: [client], cache });

    expect(calls()).toBe(1);
  });

  it("makes at most one explain call when only the results changed", async () => {
    const { client, calls } = countingClient({ summary: "done", fixes: [] });
    const cache = PromptCache.memory();

    await explainResults({
      appName: "test",
      results: [{ rule: "r", outcome: "not_reproduced" }],
      client,
      cache,
    });
    await explainResults({
      appName: "test",
      results: [{ rule: "r", outcome: "not_reproduced" }],
      client,
      cache,
    });
    expect(calls()).toBe(1);

    await explainResults({
      appName: "test",
      results: [{ rule: "r", outcome: "proven_fail" }],
      client,
      cache,
    });
    expect(calls()).toBe(2);
  });
});
