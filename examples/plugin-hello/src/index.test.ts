import { describe, expect, it, vi } from "vitest";
import {
  runProbes,
  type AppModel,
  type Contract,
  type PersonaClient,
  type ProbeContext,
  type RestOptions,
  type RestResult,
} from "@validationroom/core";
import { helloPlugin } from "./index.js";

const MODEL: AppModel = {
  tables: [],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};

const CONTRACT: Contract = {
  version: "0.1",
  app: { name: "hello" },
  rules: [{ id: "profiles-private", type: "private", tables: ["public.profiles"] }],
};

function anon(rest: (table: string, options?: RestOptions) => Promise<RestResult>): PersonaClient {
  return {
    name: "anon",
    userId: "",
    role: "anon",
    rest,
    storage: {
      download: vi.fn(async () => ({ status: 200, body: "" })),
      downloadPublic: vi.fn(async () => ({ status: 200, body: "" })),
      list: vi.fn(async () => ({ status: 200, body: [] })),
      upload: vi.fn(async () => ({ status: 200, body: {} })),
      remove: vi.fn(async () => ({ status: 200, body: {} })),
    },
  };
}

function http(): ProbeContext["http"] {
  const client: ProbeContext["http"] = {
    baseUrl: "http://127.0.0.1:3000/",
    as: () => client,
    request: async () => ({ status: 200, headers: {}, body: "" }),
  };
  return client;
}

function context(anonClient: PersonaClient): ProbeContext {
  return { personas: {}, anon: anonClient, http: http() };
}

async function run(anonClient: PersonaClient) {
  return runProbes({
    contract: CONTRACT,
    model: MODEL,
    context: context(anonClient),
    plugins: [helloPlugin],
  });
}

describe("the hello example plugin", () => {
  it("proves a failure when anon reads a row", async () => {
    const result = await run(anon(async () => ({ status: 200, body: [{ id: "1" }] })));

    expect(result.results).toEqual([
      {
        rule: "profiles-private",
        outcome: "proven_fail",
        detail: "anon read 1 row(s) from hello:public.profiles.",
        evidence: "ev_1",
      },
    ]);
    expect(result.evidence[0]?.fingerprint).toEqual({ type: "array", items: 1, fields: ["id"] });
  });

  it("does not reproduce when anon gets nothing", async () => {
    const result = await run(anon(async () => ({ status: 200, body: [] })));

    expect(result.results).toEqual([{ rule: "profiles-private", outcome: "not_reproduced" }]);
  });

  it("is not_tested when the probe cannot run", async () => {
    const result = await run(
      anon(async () => {
        throw new Error("connection refused");
      }),
    );

    expect(result.results[0]?.outcome).toBe("not_tested");
    expect(result.results[0]?.reason).toContain("connection refused");
  });
});
