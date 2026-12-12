import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../packages/cli/src/main.js";
import {
  applyFixture,
  connectDatabase,
  contractSourceFor,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  resetDatabase,
  waitForAuth,
  type LocalSupabase,
} from "./harness.js";

// The CLI end to end, in-process, against the local Supabase: the same
// commands a person types, on the isolation-broken fixture. Runs with
// VR_FIXTURES=1 (`pnpm fixtures`), after `supabase start`. No AI key is set,
// so nothing is sent to a model.

const enabled = process.env["VR_FIXTURES"] === "1";

describe.skipIf(!enabled)("the CLI on a fixture app", () => {
  let supabase: LocalSupabase;
  let client: Client;
  let appDir: string;
  let home: string;
  let env: Record<string, string>;

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    await resetDatabase(client);
    await applyFixture(client, supabase, "isolation-broken", "flawed");
    await waitForAuth(supabase);
    appDir = prepareAppDir("isolation-broken", "flawed");
    writeFileSync(join(appDir, "validationroom.yaml"), contractSourceFor("isolation-broken", "flawed"));
    home = mkdtempSync(join(tmpdir(), "vr-home-"));
    // Only what the commands need: the local Supabase, and a home folder with
    // no saved keys. No AI keys, so no model is called.
    env = {
      HOME: home,
      NO_COLOR: "1",
      SUPABASE_URL: supabase.apiUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
      DATABASE_URL: supabase.dbUrl,
      PATH: process.env["PATH"] ?? "",
    };
  }, 120_000);

  afterAll(async () => {
    await resetDatabase(client);
    await client.end();
    removeAppDir(appDir);
    rmSync(home, { recursive: true, force: true });
  });

  async function run(argv: string[]): Promise<{ code: number; text: string }> {
    const lines: string[] = [];
    const code = await main(argv, env, (line) => lines.push(line), (line) => lines.push(line));
    return { code, text: lines.join("\n") };
  }

  it("verify finds the planted leak and writes a report and receipt", async () => {
    const out = join(appDir, ".validationroom");
    const { code, text } = await run([
      "verify",
      "--app-dir",
      appDir,
      "--contract",
      join(appDir, "validationroom.yaml"),
      "--out",
      out,
      // Nothing listens here, so the route rule can't be tested; the database rules can.
      "--app-url",
      "http://127.0.0.1:9",
      "--app-uses-local-supabase",
      "--commit",
      "0000000000000000000000000000000000000000",
      "--repo",
      "fixtures/expenses",
    ]);

    expect(code, text).toBe(1);
    const receipt = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as {
      results: { rule: string; outcome: string }[];
    };
    const outcomes = Object.fromEntries(receipt.results.map((result) => [result.rule, result.outcome]));
    expect(outcomes["expenses-owner-only"]).toBe("proven_fail");
    expect(outcomes["profiles-private"]).toBe("not_reproduced");
    const report = readFileSync(join(out, "report.md"), "utf-8");
    expect(report).toContain("## What broke");
    expect(report).not.toContain(supabase.serviceKey);
    expect(existsSync(join(out, "passport.json"))).toBe(true);

    const passport = await run(["passport", "--app-dir", appDir, "--out", out]);
    expect(passport.code).toBe(0);
    expect(passport.text.length).toBeGreaterThan(0);
  }, 180_000);

  it("init drafts rules from the schema alone", async () => {
    const drafted = join(appDir, "drafted.yaml");
    const { code, text } = await run([
      "init",
      "--no-ai",
      "--app-dir",
      appDir,
      "--out",
      drafted,
      "--app-name",
      "expenses",
    ]);
    expect(code, text).toBe(0);
    const contract = readFileSync(drafted, "utf-8");
    expect(contract).toContain("type: isolation");
    expect(contract).toContain("public.expenses");
  }, 120_000);

  it("prompts prints what would be sent and sends nothing", async () => {
    const { code, text } = await run([
      "prompts",
      "--app-dir",
      appDir,
      "--contract",
      join(appDir, "validationroom.yaml"),
    ]);
    expect(code, text).toBe(0);
    expect(text).not.toContain(supabase.serviceKey);
    expect(text).not.toContain(supabase.anonKey);
  }, 60_000);

  it("doctor reports on the app folder", async () => {
    const { text } = await run(["doctor", "--app-dir", appDir]);
    expect(text).toContain("Supabase");
  }, 60_000);
});
