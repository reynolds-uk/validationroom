import { describe, expect, it } from "vitest";
import type { AppModel, Contract } from "../types/index.js";
import { withSeededApp } from "./index.js";

const contract: Contract = {
  version: "0.1",
  app: { name: "t" },
  rules: [{ id: "api-login", type: "route_auth", routes: ["GET /api/x"] }],
};

const model = {
  tables: [],
  storage_buckets: [],
  auth: {},
  api_routes: [],
} as unknown as AppModel;

// Personas are created and signed in; every DELETE fails.
const deletesFail = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (init?.method === "DELETE") {
    return new Response("boom", { status: 500 });
  }
  if (url.includes("/auth/v1/token")) {
    return Response.json({ access_token: "token" });
  }
  return Response.json({ id: crypto.randomUUID() });
}) as typeof fetch;

const options = {
  runId: "run1",
  supabaseUrl: "http://127.0.0.1:54321",
  anonKey: "anon",
  serviceKey: "service",
  contract,
  model,
  fetchImpl: deletesFail,
};

describe("withSeededApp teardown", () => {
  it("throws a teardown failure when no handler is given", async () => {
    await expect(withSeededApp(options, async () => "done")).rejects.toThrow(/Teardown left/);
  });

  it("keeps the result and reports the failure to the handler", async () => {
    const errors: string[] = [];
    const result = await withSeededApp(
      options,
      async () => "done",
      (error) => errors.push(error.message),
    );
    expect(result).toBe("done");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Teardown left 3 item\(s\) behind/);
  });
});
