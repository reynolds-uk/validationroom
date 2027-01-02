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
});
