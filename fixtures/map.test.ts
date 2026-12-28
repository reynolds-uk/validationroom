import { readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runMap } from "../packages/cli/src/map-command.js";
import { makeStyle } from "../packages/cli/src/style.js";
import {
  applyFixture,
  connectDatabase,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  resetDatabase,
  waitForAuth,
  type LocalSupabase,
  type Twin,
  type Variant,
} from "./harness.js";

// The access map on a real local Supabase: a table a visitor can read, a table
// one signed-in user can read another's rows in, and the fixed copies of both.
// The test rows it makes are gone afterwards. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";

describe.skipIf(!enabled)("the access map of a Supabase app", () => {
  let supabase: LocalSupabase;
  let client: Client;
  let server: Server;
  let url: string;

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    // Stands in for the app: the tables are asked for directly.
    server = createServer((_request, response) => {
      response.statusCode = 401;
      response.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await resetDatabase(client);
    await client.end();
  });

  async function map(variant: Variant, twin: Twin): Promise<{ code: number; text: string; file: Record<string, Record<string, string>> }> {
    await resetDatabase(client);
    await applyFixture(client, supabase, variant, twin);
    await waitForAuth(supabase);
    const appDir = prepareAppDir(variant, twin);
    const path = join(appDir, "validationroom.map.json");
    rmSync(path, { force: true });
    try {
      const lines: string[] = [];
      const code = await runMap(["map", "--app-dir", appDir], {
        env: {
          APP_URL: url,
          SUPABASE_URL: supabase.apiUrl,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
          SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
          DATABASE_URL: supabase.dbUrl,
        },
        write: (line) => lines.push(line),
        style: makeStyle(false),
      });
      return { code, text: lines.join("\n"), file: JSON.parse(readFileSync(path, "utf-8")) };
    } finally {
      removeAppDir(appDir);
    }
  }

  it("shows a table a visitor can read", async () => {
    const flawed = await map("anon-read", "flawed");
    expect(flawed.code).toBe(1);
    expect(flawed.file["a visitor"]?.["table public.profiles"]).toBe("open");
    const fixed = await map("anon-read", "fixed");
    expect(fixed.file["a visitor"]?.["table public.profiles"]).toBe("closed");
  }, 120_000);

  it("shows a table where one user reads another's rows, and leaves no test rows behind", async () => {
    const flawed = await map("isolation-broken", "flawed");
    expect(flawed.code).toBe(1);
    expect(flawed.file["another user"]?.["table public.expenses"]).toBe("open");
    expect(flawed.file["a visitor"]?.["table public.expenses"]).toBe("closed");
    expect(flawed.text).toContain("table public.expenses");
    const left = await client.query("select count(*)::int as n from public.expenses");
    expect(left.rows[0]?.n).toBe(0);
    const fixed = await map("isolation-broken", "fixed");
    expect(fixed.file["another user"]?.["table public.expenses"]).toBe("closed");
  }, 120_000);
});
