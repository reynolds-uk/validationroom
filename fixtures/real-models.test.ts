import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { RuleQuestion } from "@validationroom/ai";
import { runInitCommand, runVerify } from "../packages/cli/src/main.js";
import {
  applyFixture,
  connectDatabase,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  resetDatabase,
  startFixtureServer,
  waitForAuth,
} from "./harness.js";

// A one-off check with real model keys, run by hand with `pnpm try:real-models`.
// It reads keys from .env in the repo root (never committed), starts the
// isolation-broken fixture, lets the real models draft the contract, then runs
// verify and expects the seeded isolation flaw to come back as proven_fail.
// Questions from init are answered as the owner would and printed, so the run
// shows what a person would have been asked.

function readDotEnv(): Record<string, string> {
  const path = join(process.cwd(), ".env");
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] && match[2] !== undefined) {
      values[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
  return values;
}

const enabled = process.env["VR_REAL_MODELS"] === "1";

describe.skipIf(!enabled)("real models on the isolation-broken fixture", () => {
  it("drafts a contract that catches the seeded flaw", { timeout: 600_000 }, async () => {
    const local = readLocalSupabase();
    const client = await connectDatabase(local.dbUrl);
    const appDir = prepareAppDir("isolation-broken", "flawed");
    const work = mkdtempSync(join(tmpdir(), "vr-real-"));
    const contractPath = join(work, "validationroom.yaml");
    const outDir = join(work, "out");
    const asked: string[] = [];
    let server: Awaited<ReturnType<typeof startFixtureServer>> | undefined;

    // Always ask the models afresh: a cached proposal from an earlier run
    // would hide what the models say today.
    for (const file of ["rules-cache.json", "ai-cache.json"]) {
      rmSync(join(process.cwd(), ".validationroom", file), { force: true });
    }

    // The local database also holds ValidationRoom's own receipt log. Move it
    // out of the public schema for this run so discovery only sees the
    // expenses app, and move it back afterwards with its rows intact.
    const LOG_TABLES = ["receipts", "log_heads"];
    await client.query("create schema if not exists vr_aside");
    for (const table of LOG_TABLES) {
      await client.query(
        `do $$ begin if to_regclass('public.${table}') is not null then ` +
          `alter table public.${table} set schema vr_aside; end if; end $$;`,
      );
    }

    try {
      await resetDatabase(client);
      await applyFixture(client, local, "isolation-broken", "flawed");
      await waitForAuth(local);
      server = await startFixtureServer(appDir, local);

      const env = {
        ...process.env,
        ...readDotEnv(),
        SUPABASE_URL: local.apiUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: local.anonKey,
        SUPABASE_SERVICE_ROLE_KEY: local.serviceKey,
        DATABASE_URL: local.dbUrl,
        APP_URL: server.url,
      };
      const log = (line: string): void => console.log(line);
      // Stand in for the app owner: keep the rules a model suggested (each
      // user only sees their own data) and take the default where the models
      // disagree on a field. A kept rule still
      // has to be proven by a probe before anything is reported as failing.
      const ask = async (question: RuleQuestion): Promise<string> => {
        const answer = question.kind === "keep" ? "yes" : question.default;
        asked.push(`${question.question} -> ${answer}`);
        console.log(`Question: ${question.question} -> answering "${answer}"`);
        return answer;
      };

      const initArgs = [
        "init",
        "--app-dir",
        join(appDir, "app"),
        "--out",
        contractPath,
        "--app-name",
        "expenses",
      ];
      expect(await runInitCommand(initArgs, env, log, ask)).toBe(0);
      const contractText = readFileSync(contractPath, "utf-8");
      console.log("\nContract drafted by the models:\n" + contractText);
      console.log("Questions and the answers given:\n" + (asked.join("\n") || "none"));

      // The seeded flaw is broken row isolation on public.expenses.
      expect(contractText).toMatch(/type: isolation/);
      expect(contractText).toMatch(/public\.expenses/);

      await runVerify(
        ["verify", "--contract", contractPath, "--app-dir", join(appDir, "app"), "--out", outDir],
        env,
        log,
      );
      const receipt = JSON.parse(readFileSync(join(outDir, "receipt.json"), "utf-8")) as {
        results?: { rule: string; outcome: string }[];
        predicate?: { results?: { rule: string; outcome: string }[] };
      };
      const results = receipt.results ?? receipt.predicate?.results ?? [];
      console.log("\nResults:\n" + results.map((r) => `${r.rule}: ${r.outcome}`).join("\n"));
      expect(results.some((r) => r.outcome === "proven_fail")).toBe(true);

      const costPath = join(process.cwd(), ".validationroom", "cost.json");
      if (existsSync(costPath)) console.log("\nCost log:\n" + readFileSync(costPath, "utf-8"));
    } finally {
      await server?.stop();
      removeAppDir(appDir);
      await resetDatabase(client);
      for (const table of LOG_TABLES) {
        await client.query(
          `do $$ begin if to_regclass('vr_aside.${table}') is not null then ` +
            `alter table vr_aside.${table} set schema public; end if; end $$;`,
        );
      }
      await client.end();
    }
  });
});
