import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { Client } from "pg";
import type { Contract } from "../packages/core/src/types/contract.js";
import type { RuleResult } from "../packages/core/src/types/receipt.js";

// Shared setup for the fixture suite. Both `gate.test.ts` and the pipeline
// integration test use these helpers, so they reset and prepare the fixtures
// the same way.

const here = fileURLToPath(new URL(".", import.meta.url));
export const repoRoot = resolve(here, "..");
export const expensesDir = join(repoRoot, "fixtures", "expenses");

export const VARIANTS = [
  "anon-read",
  "isolation-broken",
  "route-idor",
  "route-unauth",
  "self-promotion",
  "storage-open",
] as const;
export const TWINS = ["flawed", "fixed"] as const;

export type Variant = (typeof VARIANTS)[number];
export type Twin = (typeof TWINS)[number];

export interface LocalSupabase {
  apiUrl: string;
  dbUrl: string;
  anonKey: string;
  serviceKey: string;
}

export interface ExpectedOutcomes {
  rules: Record<string, RuleResult["outcome"]>;
}

/** Reads the values `supabase status -o env` prints, so nothing is hard-coded. */
export function readLocalSupabase(): LocalSupabase {
  let output: string;
  try {
    output = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf-8" });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not read the local Supabase status. Is \`supabase start\` running?\n${reason}`,
    );
  }
  const values = new Map<string, string>();

  for (const line of output.split("\n")) {
    const match = /^([A-Z0-9_]+)="(.*)"$/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) {
      values.set(match[1], match[2]);
    }
  }

  const read = (key: string): string => {
    const value = values.get(key);
    if (value === undefined) {
      throw new Error(`supabase status did not report ${key}.`);
    }
    return value;
  };

  return {
    apiUrl: read("API_URL"),
    dbUrl: read("DB_URL"),
    anonKey: read("ANON_KEY"),
    serviceKey: read("SERVICE_ROLE_KEY"),
  };
}

export async function connectDatabase(dbUrl: string): Promise<Client> {
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  return client;
}

/** Drops everything the fixtures create, including marker users and objects. */
export async function resetDatabase(client: Client): Promise<void> {
  await client.query(`
    select set_config('storage.allow_delete_query', 'true', true);
    drop table if exists public.expenses cascade;
    drop table if exists public.profiles cascade;
    drop policy if exists "receipts_owner_select" on storage.objects;
    drop policy if exists "receipts_owner_insert" on storage.objects;
    drop policy if exists "receipts_owner_delete" on storage.objects;
    delete from storage.objects;
    delete from auth.users where email like 'vr\\_%@example.test';
    update storage.buckets set public = false where id = 'receipts';
    notify pgrst, 'reload schema';
  `);
}

function migrationFiles(variant: Variant, twin: Twin): string[] {
  const files = [
    join(expensesDir, "base", "migrations", "00001_schema.sql"),
    join(expensesDir, "base", "migrations", "00002_rls.sql"),
    join(expensesDir, "base", "storage", "00001_buckets.sql"),
  ];

  if (twin === "flawed") {
    files.push(join(expensesDir, "variants", variant, "flawed", "migrations", "override.sql"));
  }

  return files;
}

/** Applies the base schema, storage rules and (for a flawed twin) the override. */
export async function applyFixture(
  client: Client,
  supabase: LocalSupabase,
  variant: Variant,
  twin: Twin,
): Promise<void> {
  for (const file of migrationFiles(variant, twin)) {
    if (existsSync(file)) {
      await client.query(readFileSync(file, "utf-8"));
    }
  }

  // PostgREST reads the schema from its own cache; wait until it can see the
  // tables before seeding through it.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${supabase.apiUrl}/rest/v1/profiles?select=*&limit=0`, {
        headers: { apikey: supabase.serviceKey, Authorization: `Bearer ${supabase.serviceKey}` },
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        return;
      }
    } catch {
      // PostgREST may still be reloading; try again.
    }
    await new Promise((wait) => setTimeout(wait, 100));
  }

  throw new Error("PostgREST did not pick up the fixture schema in time.");
}

/** Waits until GoTrue answers, so a cold container cannot look like a failed seed. */
export async function waitForAuth(supabase: LocalSupabase, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no attempt made";

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${supabase.apiUrl}/auth/v1/health`, {
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((wait) => setTimeout(wait, 250));
  }

  throw new Error(`The local auth service did not answer at ${supabase.apiUrl}: ${lastError}`);
}

function skipInstalledDependencies(source: string): boolean {
  const name = basename(source);
  return name !== "node_modules" && name !== ".next";
}

/**
 * Copies the base app to a scratch directory and applies the twin's app
 * override. The scratch copy links the installed dependencies from the
 * workspace checkout, so `next dev` runs from it without a second install.
 */
export function prepareAppDir(variant: Variant, twin: Twin): string {
  const destination = mkdtempSync(join(tmpdir(), "vr-app-"));
  cpSync(join(expensesDir, "base", "app"), destination, {
    recursive: true,
    filter: skipInstalledDependencies,
  });

  const override = join(expensesDir, "variants", variant, twin, "app");
  if (existsSync(override)) {
    cpSync(override, join(destination, "app"), { recursive: true });
  }

  symlinkSync(
    join(expensesDir, "base", "app", "node_modules"),
    join(destination, "node_modules"),
    "dir",
  );

  return destination;
}

export function contractSourceFor(variant: Variant, twin: Twin): string {
  return readFileSync(join(expensesDir, "variants", variant, twin, "validationroom.yaml"), "utf-8");
}

export function contractFor(variant: Variant, twin: Twin): Contract {
  return yaml.load(contractSourceFor(variant, twin)) as Contract;
}

export function expectedFor(variant: Variant, twin: Twin): ExpectedOutcomes {
  return JSON.parse(
    readFileSync(join(expensesDir, "variants", variant, twin, "expected.json"), "utf-8"),
  ) as ExpectedOutcomes;
}

export interface FixtureServer {
  url: string;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : undefined;
      server.close(() => {
        if (port === undefined) {
          rejectPort(new Error("Could not find a free port for the fixture app."));
          return;
        }
        resolvePort(port);
      });
    });
  });
}

async function waitForRoute(
  url: string,
  child: ReturnType<typeof spawn>,
  spawnError: () => Error | undefined,
): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const failed = spawnError();
    if (failed !== undefined) {
      throw failed;
    }
    if (child.exitCode !== null) {
      throw new Error(`The fixture app exited before it was ready (code ${child.exitCode}).`);
    }
    try {
      const response = await fetch(`${url}/api/expenses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(2000),
      });
      // The base route answers 401 to an anonymous POST once it has compiled.
      if (response.status === 401) {
        return;
      }
    } catch {
      // The server is not listening yet.
    }
    await new Promise((wait) => setTimeout(wait, 200));
  }

  throw new Error("The fixture app did not answer on /api/expenses in time.");
}

/**
 * Starts `next dev` for a prepared fixture app and waits until the expense
 * route answers. The caller must call `stop()`, ideally in a finally block.
 */
export async function startFixtureServer(
  appDir: string,
  supabase: LocalSupabase,
): Promise<FixtureServer> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const output: string[] = [];

  const child = spawn(
    join(expensesDir, "base", "app", "node_modules", ".bin", "next"),
    ["dev", "--port", String(port)],
    {
      cwd: appDir,
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        NEXT_PUBLIC_SUPABASE_URL: supabase.apiUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: supabase.anonKey,
        // Only the route-idor flawed twin uses it: its bug is reading with it.
        SUPABASE_SERVICE_ROLE_KEY: supabase.serviceKey,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  const collect = (chunk: Buffer): void => {
    output.push(chunk.toString());
    if (output.length > 50) {
      output.shift();
    }
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);

  let spawnError: Error | undefined;
  child.once("error", (error: Error) => {
    spawnError = error;
    output.push(error.message);
  });

  const exited = new Promise<void>((resolveExit) => {
    child.once("exit", () => resolveExit());
  });

  const stop = async (): Promise<void> => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await exited;
      clearTimeout(timer);
    }
  };

  try {
    await waitForRoute(url, child, () => spawnError);
  } catch (error) {
    await stop();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason}\n${output.join("")}`);
  }

  return { url, stop };
}

/** Removes a prepared app directory. */
export function removeAppDir(appDir: string): void {
  rmSync(appDir, { recursive: true, force: true });
}

/** Differences between the expected outcomes and the ones a run produced. */
export function outcomeDifferences(
  expected: Record<string, RuleResult["outcome"]>,
  actual: Record<string, RuleResult["outcome"] | undefined>,
): string[] {
  const problems: string[] = [];

  for (const [rule, outcome] of Object.entries(expected)) {
    const seen = actual[rule];
    if (seen === undefined) {
      problems.push(`${rule}: missing from the receipt, expected ${outcome}`);
    } else if (seen !== outcome) {
      problems.push(`${rule}: got ${seen}, expected ${outcome}`);
    }
  }

  for (const rule of Object.keys(actual)) {
    if (expected[rule] === undefined) {
      problems.push(`${rule}: unexpected rule in the receipt`);
    }
  }

  return problems;
}
