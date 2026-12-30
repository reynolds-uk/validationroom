import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftRulesFromSchema } from "../packages/ai/src/draft.js";
import { discoverApp, verifyContract, type Contract, type ProbePlugin, type Rule } from "../packages/core/src/index.js";
import { supabaseAnonPlugin } from "../plugins/supabase-anon/src/index.js";
import { protectedColumnsPlugin, supabaseIsolationPlugin, supabaseTeamsPlugin } from "../plugins/supabase-isolation/src/index.js";
import { connectDatabase, readLocalSupabase, resetDatabase, waitForAuth, type LocalSupabase } from "./harness.js";

// Sample apps with teams, on the local Supabase. The rules aren't written for
// the test: they are the ones init drafts from the schema with no AI model. Each
// app holds every rule as it should be, and then one policy at a time is
// broken the way people break them. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const PLUGINS: ProbePlugin[] = [supabaseIsolationPlugin, supabaseTeamsPlugin, supabaseAnonPlugin, protectedColumnsPlugin];
const TABLES = ["comments", "tasks", "projects", "organization_members", "organizations", "invoices", "profiles", "companies", "tickets"];
const sql = (name: string): string => readFileSync(fileURLToPath(new URL(`./teams/${name}.sql`, import.meta.url)), "utf-8");

interface Flaw {
  name: string;
  sql: string;
  /** The rules that must fail, with what the detail must say. */
  breaks: Record<string, string>;
}

const APPS: { app: string; tables: string[]; drafted: string[]; flaws: Flaw[] }[] = [
  {
    app: "members",
    tables: ["organizations", "organization_members", "projects", "comments", "tasks"],
    drafted: ["comments-team-only", "organization_members-team-only", "organizations-team-only", "projects-team-only", "tasks-team-only"],
    flaws: [
      {
        name: "anyone signed in can read projects",
        sql: `create policy "oops" on public.projects for select using (auth.uid() is not null)`,
        breaks: { "projects-team-only": "read another team's row" },
      },
      {
        name: "anyone can add themselves to an organisation",
        sql: `create policy "oops" on public.organization_members for insert with check (user_id = auth.uid())`,
        breaks: { "organization_members-team-only": "added themselves to another team" },
      },
      {
        name: "tasks are open to every signed-in user",
        sql: `create policy "oops" on public.tasks for all to authenticated using (true)`,
        breaks: { "tasks-team-only": "read another team's row" },
      },
      {
        name: "anyone can add a project to another organisation, and can't read it back",
        sql: `create policy "oops" on public.projects for insert with check (created_by = auth.uid())`,
        breaks: { "projects-team-only": "added a row to another team" },
      },
    ],
  },
  {
    app: "profiles",
    tables: ["companies", "profiles", "invoices"],
    drafted: ["companies-team-only", "invoices-team-only", "profiles-team-only"],
    flaws: [
      {
        name: "people can change the company on their own profile",
        sql: `grant update on public.profiles to authenticated`,
        breaks: { "profiles-team-only": "moved themselves into another team" },
      },
      {
        name: "row level security was never turned on for invoices",
        sql: `alter table public.invoices disable row level security`,
        breaks: { "invoices-team-only": "read another team's row", "invoices-not-public": "" },
      },
    ],
  },
];

const TICKETS: Rule[] = [
  {
    id: "tickets-owner-only",
    type: "isolation",
    table: "public.tickets",
    owner: "user_id",
    operations: ["select", "insert"],
  },
  { id: "admin-reads-tickets", type: "role_access", table: "public.tickets", role: "admin", operations: ["select"] },
];

describe.skipIf(!enabled)("sample apps with teams and roles", () => {
  let supabase: LocalSupabase;
  let client: Client;
  let appDir: string;

  const clear = (): Promise<unknown> =>
    client.query(`
      ${TABLES.map((table) => `drop table if exists public.${table} cascade;`).join("\n")}
      drop function if exists public.is_org_member(uuid);
      drop function if exists public.my_company();
      drop function if exists public.can_see_tickets();
    `);

  /** Builds the app, breaks it if asked, and waits until the API serves its tables. */
  const build = async (app: string, tables: string[], flaw = ""): Promise<void> => {
    await clear();
    await client.query(`${sql(app)};\n${flaw};\nnotify pgrst, 'reload schema';`);
    for (const table of tables) {
      for (let attempt = 0; ; attempt += 1) {
        const response = await fetch(`${supabase.apiUrl}/rest/v1/${table}?limit=0`, {
          headers: { apikey: supabase.serviceKey, Authorization: `Bearer ${supabase.serviceKey}` },
        });
        if (response.ok) {
          break;
        }
        if (attempt > 50) {
          throw new Error(`The API didn't serve ${table} in time.`);
        }
        await new Promise((wait) => setTimeout(wait, 200));
      }
    }
  };

  const discover = () =>
    discoverApp({ supabaseUrl: supabase.apiUrl, anonKey: supabase.anonKey, dbUrl: supabase.dbUrl, appDir });

  const verify = async (rules: Rule[]) => {
    const contract: Contract = { version: "0.1", app: { name: "teams" }, rules: rules as [Rule, ...Rule[]] };
    const run = await verifyContract({
      appDir,
      contractPath: "validationroom.yaml",
      contract,
      contractSource: JSON.stringify(contract),
      supabaseUrl: supabase.apiUrl,
      anonKey: supabase.anonKey,
      serviceKey: supabase.serviceKey,
      dbUrl: supabase.dbUrl,
      appUrl: "http://127.0.0.1:9",
      plugins: PLUGINS,
    });
    expect(run.teardownWarning).toBeUndefined();
    const left = await client.query("select count(*)::int as n from auth.users where email like 'vr\\_%@example.test'");
    expect(left.rows[0]?.n, "test users left behind").toBe(0);
    return run.receipt.results;
  };
  const failures = (results: Awaited<ReturnType<typeof verify>>): Record<string, string> =>
    Object.fromEntries(results.filter((result) => result.outcome === "proven_fail").map((result) => [result.rule, result.detail ?? ""]));
  const untested = (results: Awaited<ReturnType<typeof verify>>): string[] =>
    results.filter((result) => result.outcome === "not_tested").map((result) => `${result.rule}: ${result.reason ?? ""}`);

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    appDir = mkdtempSync(join(tmpdir(), "vr-teams-"));
    await resetDatabase(client);
    await waitForAuth(supabase);
  }, 120_000);

  afterAll(async () => {
    await clear();
    await client.query("notify pgrst, 'reload schema'");
    await client.end();
    rmSync(appDir, { recursive: true, force: true });
  });

  for (const { app, tables, drafted, flaws } of APPS) {
    it(`${app}: every drafted rule holds when the app is right`, async () => {
      await build(app, tables);
      const rules = draftRulesFromSchema(await discover());
      expect(rules.filter((rule) => rule.type === "team_isolation").map((rule) => rule.id).sort()).toEqual(drafted);
      const results = await verify(rules);
      expect(untested(results)).toEqual([]);
      expect(failures(results)).toEqual({});
    }, 120_000);

    for (const flaw of flaws) {
      it(`${app}: ${flaw.name}`, async () => {
        await build(app, tables, flaw.sql);
        const results = await verify(draftRulesFromSchema(await discover()));
        const failed = failures(results);
        // Nothing else fails: what the test got through was put back before the next rule.
        expect(Object.keys(failed).sort()).toEqual(Object.keys(flaw.breaks).sort());
        for (const [rule, says] of Object.entries(flaw.breaks)) {
          expect(failed[rule]).toContain(says);
        }
        expect(untested(results)).toEqual([]);
      }, 120_000);
    }
  }

  it("tickets: staff can reach them, other users can't, and both faults are caught", async () => {
    await build("tickets", ["tickets"]);
    const right = await verify(TICKETS);
    expect([failures(right), untested(right)]).toEqual([{}, []]);

    await build("tickets", ["tickets"], `drop policy "tickets_admin" on public.tickets`);
    expect(Object.keys(failures(await verify(TICKETS)))).toEqual(["admin-reads-tickets"]);

    // A table the app keeps to itself: nobody can read their own row back, and the refusal is still an answer.
    await build("tickets", ["tickets"], "revoke all on public.tickets from anon, authenticated");
    const kept = await verify([{ ...TICKETS[0], operations: ["select", "update", "delete"] } as Rule]);
    expect([failures(kept), untested(kept)]).toEqual([{}, []]);

    // Kept from everybody by having no policy: a delete answers that it touched nothing.
    await build("tickets", ["tickets"], `drop policy "tickets_select" on public.tickets; drop policy "tickets_admin" on public.tickets`);
    const silent = await verify([{ ...TICKETS[0], operations: ["select", "update", "delete"] } as Rule]);
    expect([failures(silent), untested(silent)]).toEqual([{}, []]);

    // The same when what they lack is the function the table's policies call.
    await build(
      "tickets",
      ["tickets"],
      `create function public.can_see_tickets() returns boolean language sql stable as 'select false';
       revoke execute on function public.can_see_tickets() from public, anon, authenticated;
       create policy "asks" on public.tickets for all using (public.can_see_tickets())`,
    );
    const asks = await verify([{ ...TICKETS[0], operations: ["select", "update", "delete"] } as Rule]);
    expect([failures(asks), untested(asks)]).toEqual([{}, []]);

    // The sender can't read the row they add, which used to hide this one.
    await build("tickets", ["tickets"], `create policy "oops" on public.tickets for insert with check (true)`);
    const open = failures(await verify(TICKETS));
    expect(Object.keys(open)).toEqual(["tickets-owner-only"]);
    expect(open["tickets-owner-only"]).toContain("added a row in another test user's name");
    const { rows } = await client.query("select count(*)::int as n from public.tickets");
    expect(rows[0]?.n).toBe(0);
  }, 180_000);
});
