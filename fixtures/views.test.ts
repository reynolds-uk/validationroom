import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discoverApp } from "../packages/core/src/index.js";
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

// Views over tables with row level security, on the local Supabase: one that
// runs with its owner's rights and shows every row, one that only shows totals
// above a threshold the test data never reaches, and one that runs with the
// caller's rights. Runs with VR_FIXTURES=1, after `supabase start`.

const enabled = process.env["VR_FIXTURES"] === "1";

const VIEW_RULES = `
  - id: totals-view
    type: private
    signed_in: true
    tables: [public.expense_totals]
  - id: busy-view
    type: private
    signed_in: true
    tables: [public.busy_users]
  - id: own-view
    type: private
    tables: [public.my_expenses]
`;

describe.skipIf(!enabled)("views over tables with row level security", () => {
  let supabase: LocalSupabase;
  let client: Client;
  let appDir: string;
  let home: string;

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    await resetDatabase(client);
    await applyFixture(client, supabase, "isolation-broken", "fixed");
    await client.query(`
      create view public.expense_totals as
        select user_id, count(*) as n from public.expenses group by 1;
      create view public.busy_users as
        select user_id from public.expenses group by 1 having count(*) >= 1000;
      create view public.my_expenses with (security_invoker = true) as
        select * from public.expenses;
      notify pgrst, 'reload schema';
    `);
    await waitForAuth(supabase);
    // PostgREST serves the views once it has reloaded its schema.
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const response = await fetch(`${supabase.apiUrl}/rest/v1/my_expenses?limit=0`, {
        headers: { apikey: supabase.anonKey },
      });
      if (response.status !== 404) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    appDir = prepareAppDir("isolation-broken", "fixed");
    writeFileSync(
      join(appDir, "validationroom.yaml"),
      contractSourceFor("isolation-broken", "fixed").replace(/\nrules:\n/, `\nrules:${VIEW_RULES}`),
    );
    home = mkdtempSync(join(tmpdir(), "vr-home-"));
  }, 120_000);

  afterAll(async () => {
    await resetDatabase(client);
    await client.end();
    removeAppDir(appDir);
    rmSync(home, { recursive: true, force: true });
  });

  it("discovery says whose rights each view runs with and who may read it", async () => {
    const model = await discoverApp({
      supabaseUrl: supabase.apiUrl,
      anonKey: supabase.anonKey,
      dbUrl: supabase.dbUrl,
      appDir,
    });
    const views = Object.fromEntries((model.views ?? []).map((view) => [view.name, view]));
    expect(views["expense_totals"]).toMatchObject({
      security_invoker: false,
      anon_can_select: true,
      base_tables: ["public.expenses"],
    });
    expect(views["my_expenses"]?.security_invoker).toBe(true);
  }, 60_000);

  it("verify reads the views as a visitor and as test users", async () => {
    const out = join(appDir, ".validationroom");
    const lines: string[] = [];
    const env = {
      HOME: home,
      NO_COLOR: "1",
      SUPABASE_URL: supabase.apiUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
      DATABASE_URL: supabase.dbUrl,
      PATH: process.env["PATH"] ?? "",
    };
    await main(
      [
        "verify",
        "--app-dir",
        appDir,
        "--contract",
        join(appDir, "validationroom.yaml"),
        "--out",
        out,
        "--app-url",
        "http://127.0.0.1:9",
        "--app-uses-local-supabase",
        "--commit",
        "0000000000000000000000000000000000000000",
        "--repo",
        "fixtures/expenses",
      ],
      env,
      (line) => lines.push(line),
      (line) => lines.push(line),
    );
    const text = lines.join("\n");
    const receipt = JSON.parse(readFileSync(join(out, "receipt.json"), "utf-8")) as {
      results: { rule: string; outcome: string; detail?: string; reason?: string }[];
    };
    const byRule = Object.fromEntries(receipt.results.map((result) => [result.rule, result]));
    // The view that runs as its owner hands every user's totals to a visitor.
    expect(byRule["totals-view"]?.outcome, text).toBe("proven_fail");
    expect(byRule["totals-view"]?.detail).toContain("read a row from the view public.expense_totals");
    // Nothing came out of the thresholded view, but it would show real rows.
    expect(byRule["busy-view"]?.outcome, text).toBe("not_tested");
    expect(byRule["busy-view"]?.reason).toContain("runs with its owner's rights");
    // The caller's-rights view gives a visitor nothing, as the table does.
    expect(byRule["own-view"]?.outcome, text).toBe("not_reproduced");
    expect(text).toContain("Worth a look");
  }, 180_000);
});
