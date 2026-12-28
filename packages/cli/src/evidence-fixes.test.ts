import { describe, expect, it } from "vitest";
import { renderExplanation } from "@validationroom/ai";
import { parseExplanation } from "@validationroom/mcp";
import type { Contract, EvidenceEntry, Rule, RuleResult } from "@validationroom/core";
import { fixesFromEvidence } from "./evidence-fixes.js";

const rules = [
  { id: "own-rows", type: "isolation", table: "public.expenses", owner: "user_id", operations: ["select"], plain: "Users only see their own expenses." },
  { id: "admin-rows", type: "role_access", table: "public.expenses", role: "admin", operations: ["select"] },
  { id: "hidden", type: "private", tables: ["public.profiles", "public.logs"], signed_in: true },
  { id: "files", type: "storage_private", bucket: "receipts" },
  { id: "routes", type: "route_auth", routes: ["GET /api/notes"] },
  { id: "by-id", type: "route_isolation", table: "public.expenses", routes: ["GET /api/expenses/[id]"] },
  { id: "plan", type: "protected_columns", table: "public.profiles", owner: "id", columns: ["plan"] },
  { id: "hooks", type: "webhook_signature", routes: ["POST /api/hook"] },
  { id: "keys", type: "client_secrets" },
  { id: "text", type: "private_content", routes: ["GET /"], must_not_contain: ["x"] },
  { id: "line", type: "tls", hosts: ["example.com"] },
  { id: "twice", type: "journey", steps: [] },
] as unknown as Rule[];
const contract = { version: "0.1", app: { name: "a" }, rules } as unknown as Contract;
const evidence = [
  { id: "ev-1", rule: "own-rows", persona: "vr_b", request: "GET supabase:/rest/v1/expenses", status: 200 },
] as unknown as EvidenceEntry[];

describe("fixesFromEvidence", () => {
  it("says what should be true, the request that got through and what to change", () => {
    const results: RuleResult[] = [{ rule: "own-rows", outcome: "proven_fail", evidence: "ev-1", detail: "1 row came back." }];
    const prompt = fixesFromEvidence(contract, results, evidence)?.fixes[0]?.prompt ?? "";
    expect(prompt).toContain("isn't: Users only see their own expenses.");
    expect(prompt).toContain("The request: GET supabase:/rest/v1/expenses, sent as a different test user. It answered 200. 1 row came back.");
    expect(prompt).toContain("Turn on row level security for public.expenses");
    expect(prompt).toContain("Then run: npx validationroom verify");
  });

  it("has something to do for every type of rule, and survives the trip through the report", () => {
    const results = rules.map((rule): RuleResult => ({ rule: rule.id, outcome: "proven_fail" }));
    const fixes = fixesFromEvidence(contract, results, []);
    expect(fixes?.fixes).toHaveLength(rules.length);
    const read = parseExplanation(`# Report\n\n${fixes === undefined ? "" : renderExplanation(fixes)}`);
    expect(read?.fixes).toEqual(fixes?.fixes);
    expect(read?.summary).toContain("No AI model wrote them.");
  });

  it("says nothing when no rule broke", () => {
    expect(fixesFromEvidence(contract, [{ rule: "own-rows", outcome: "not_reproduced" }], [])).toBeUndefined();
  });
});
