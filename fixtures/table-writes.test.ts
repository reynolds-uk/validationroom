import { readFileSync } from "node:fs";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { askTableWrites } from "../packages/core/src/table-writes.js";
import { connectDatabase, readLocalSupabase, resetDatabase, type LocalSupabase } from "./harness.js";
import { A, B, EXPECTED, ROWS } from "./table-writes/expected.js";

// Who can add to, change and delete from a table, on a real local Supabase.
// Each table in schema.sql is one way to get this wrong, or the closed version
// of it. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const MARK = { open: "o", closed: "-", unclear: "?", page: "p" };
const TABLES = [...ROWS.map((row) => row.table), "public.vw_children"];

describe.skipIf(!enabled)("changes to the tables of a Supabase app", () => {
  let supabase: LocalSupabase;
  let client: Client;

  const drop = async (): Promise<void> => {
    for (const name of [...TABLES].reverse()) {
      await client.query(`drop table if exists public."${name.slice("public.".length)}" cascade`);
    }
    await client.query("drop function if exists public.vw_stamp() cascade");
    await client.query("drop function if exists public.vw_stop() cascade");
  };
  /** Every row of every table, so that anything left behind or changed shows. */
  const contents = async (): Promise<string> => {
    const all: unknown[] = [];
    for (const name of TABLES) {
      all.push((await client.query(`select * from public."${name.slice("public.".length)}" order by 1`)).rows);
    }
    return JSON.stringify(all);
  };

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    await resetDatabase(client);
    await drop();
    await client.query(readFileSync(new URL("./table-writes/schema.sql", import.meta.url), "utf-8"));
  }, 60_000);

  afterAll(async () => {
    await drop();
    await client.end();
  });

  it("tells open from closed from couldn't tell, and leaves everything as it was", async () => {
    const before = await contents();
    const personas = [
      { name: "vr_a", userId: A, accessToken: "" },
      { name: "vr_b", userId: B, accessToken: "" },
    ];
    const entries = await askTableWrites(supabase.dbUrl, { rows: ROWS, skipped: [], personas }, ROWS.map((row) => row.table));
    const found: Record<string, Record<string, string>> = {};
    for (const { way, who, state } of entries) {
      const table = way.slice(way.indexOf(" table public.") + " table public.".length);
      const row = (found[table] ??= {});
      row[who] = `${row[who] ?? ""}${MARK[state]}`;
    }
    expect(found).toEqual(EXPECTED);
    expect(await contents()).toBe(before);
  }, 60_000);

  it("says what the API itself says, for a visitor", async () => {
    // Asked for real this time, so nothing is undone. Adding goes first and deleting last.
    await client.query("notify pgrst, 'reload schema'");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const headers = { apikey: supabase.anonKey, Authorization: `Bearer ${supabase.anonKey}`, "Content-Type": "application/json", Prefer: "return=minimal,count=exact" };
    const touched = async (method: string, table: string, query: string, body?: unknown): Promise<string> => {
      const response = await fetch(`${supabase.apiUrl}/rest/v1/${encodeURIComponent(table)}${query}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      await response.text();
      const count = Number((response.headers.get("content-range") ?? "").split("/")[1] ?? 0);
      return response.ok && (method === "POST" || count > 0) ? "o" : "-";
    };
    const CHANGE: Record<string, [string, unknown]> = {
      vw_messages: ["body", "x"],
      vw_orders: ["total", 6],
      vw_notes: ["body", "x"],
      vw_takeover: ["body", "x"],
      vw_stamped: ["body", "x"],
      "vw Odd": ["Likes", 1],
    };
    const ADD: Record<string, unknown> = {
      vw_messages: { email: "new@example.test" },
      vw_orders: { total: 3 },
      vw_notes: { user_id: A },
      vw_takeover: { user_id: A },
      vw_stamped: { body: "x" },
      vw_products: { name: "New", price: 1 },
      vw_products_closed: { name: "New", price: 1 },
    };
    for (const row of ROWS) {
      const table = row.table.slice("public.".length);
      if (table === "vw_trigger") {
        continue;
      }
      const [column, value] = CHANGE[table] ?? ["name", "x"];
      const one = `?${row.column}=eq.${row.value}`;
      const added = await touched("POST", table, "", ADD[table] ?? { id: "20000000-0000-4000-8000-000000000001" });
      const changed = await touched("PATCH", table, one, { [column]: value });
      const deleted = await touched("DELETE", table, one);
      expect([table, `${added}${changed}${deleted}`]).toEqual([table, EXPECTED[table]?.["a visitor"]]);
    }
  }, 60_000);
});
