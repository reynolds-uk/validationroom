import { describe, expect, it } from "vitest";
import type { LanguageModel } from "ai";
import type { AppModel, Contract, RuleResult } from "@validationroom/core";
import { explainPrompt } from "./explain.js";
import { aiSdkClientForModel } from "./gateway.js";
import { hypothesesPrompt } from "./hypotheses.js";
import { findSecrets } from "./prompt-guard.js";
import { rulesPrompt } from "./rules.js";

// Fake values in the shape of real ones. None of them is a working credential.
// Each is put together at run time so secret scanners don't flag this file.
const join = (...parts: string[]): string => parts.join("");
const SECRETS: Record<string, string> = {
  "a JSON Web Token": join("eyJ", "hbGciOiJIUzI1NiJ9", ".eyJ", "yb2xlIjoic2VydmljZV9yb2xlIn0", ".c2lnbmF0dXJl"),
  "a Supabase secret key": join("sb_", "secret_", "FAKEFAKEFAKEFAKE"),
  "an Anthropic key": join("sk-", "ant-", "FAKEFAKEFAKEFAKEFAKE"),
  "a Google API key": join("AI", "za", "FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE"),
  "a GitHub token": join("gh", "p_", "FAKEFAKEFAKEFAKEFAKEFAKE"),
  "a database URL with a password": join("postgresql://postgres:", "hunter2", "@db.example.co:5432/postgres"),
  "a private key": join("-----BEGIN RSA ", "PRIVATE KEY-----"),
  "a seeded test row": join("VR-", "vr_mxj6ru67c979db", "-A"),
};

const MODEL: AppModel = {
  tables: [
    {
      schema: "public",
      name: "expenses",
      columns: [
        { name: "id", data_type: "uuid", nullable: false },
        { name: "user_id", data_type: "uuid", nullable: false },
      ],
      rls_enabled: true,
      policies: [],
    },
  ],
  storage_buckets: [{ id: "receipts", name: "receipts", public: false }],
  auth: { anon_key_enabled: true },
  api_routes: [{ path: "/api/expenses/[id]", methods: ["GET"] }],
};

const CONTRACT: Contract = {
  version: "0.1",
  app: { name: "expenses", intent: { never: ["staff see each other's claims"] } },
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

const RESULTS = [
  {
    rule: "expenses-owner-only",
    outcome: "proven_fail",
    detail: "vr_b read 1 row of vr_a's in public.expenses.",
  },
] as unknown as RuleResult[];

describe("prompt guard", () => {
  it("finds each kind of secret, and test-row data", () => {
    for (const [name, value] of Object.entries(SECRETS)) {
      expect(findSecrets(`here it is: ${value}`), name).toContain(name);
    }
  });

  it("passes the prompts ValidationRoom builds", () => {
    expect(findSecrets(rulesPrompt(MODEL, CONTRACT.app.intent))).toEqual([]);
    expect(findSecrets(hypothesesPrompt(CONTRACT, MODEL))).toEqual([]);
    expect(findSecrets(explainPrompt("expenses", RESULTS))).toEqual([]);
  });

  it("refuses to send a prompt with a secret in it, before any request is made", async () => {
    const client = aiSdkClientForModel(
      { vendor: "anthropic", model: "cheap" },
      {} as LanguageModel,
    );
    await expect(
      client.generate({
        role: "rules",
        system: "Propose rules.",
        prompt: `The service key is ${SECRETS["a Supabase secret key"] ?? ""}`,
      }),
    ).rejects.toThrow(/Refused to send a prompt to anthropic: it looks like it contains a Supabase secret key\. Nothing was sent\./);
  });
});
