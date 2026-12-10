import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import yaml from "js-yaml";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppModel } from "./types/app-model.js";
import type { Contract } from "./types/contract.js";
import { createProbeContext } from "./context.js";
import { discoverApp, serialiseAppModel } from "./discover/index.js";
import { newRunId, seedApp, teardownApp, withSeededApp, type SeedResult } from "./seed/index.js";

// These tests need a local Supabase instance (`supabase start`) and run with
// VR_INTEGRATION=1. They reset the fixture schema between cases, so never point
// them at a database you care about.

const enabled = process.env["VR_INTEGRATION"] === "1";

const here = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(here, "../../..");
const expensesDir = join(repoRoot, "fixtures", "expenses");

const VARIANTS = ["anon-read", "isolation-broken", "route-unauth", "storage-open"] as const;
const TWINS = ["flawed", "fixed"] as const;

/** The fixture app's dev-server address. The context is built but no request is made here. */
const FIXTURE_APP_URL = "http://127.0.0.1:3000";

interface LocalEnv {
  apiUrl: string;
  dbUrl: string;
  anonKey: string;
  serviceKey: string;
}

interface Counts {
  profiles: number;
  expenses: number;
  objects: number;
  users: number;
}

function readLocalEnv(): LocalEnv {
  const output = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf-8" });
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

function prepareAppDir(variant: string, twin: string): string {
  const destination = mkdtempSync(join(tmpdir(), "vr-app-"));
  cpSync(join(expensesDir, "base", "app"), destination, { recursive: true });

  const override = join(expensesDir, "variants", variant, twin, "app");
  if (existsSync(override)) {
    cpSync(override, join(destination, "app"), { recursive: true });
  }

  return destination;
}

function withoutPolicyDetail(model: AppModel): AppModel {
  return {
    ...model,
    tables: model.tables.map((table) => ({ ...table, policies: [] })),
    storage_buckets: model.storage_buckets.map((bucket) => ({
      ...bucket,
      public: false,
      policies: [],
    })),
  };
}

describe.skipIf(!enabled)("discover → seed → teardown on the fixture suite", () => {
  let env: LocalEnv;
  let client: Client;
  const models = new Map<string, AppModel>();

  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const validateModel = ajv.compile(
    JSON.parse(readFileSync(join(repoRoot, "spec", "app-model.schema.json"), "utf-8")),
  );

  beforeAll(async () => {
    env = readLocalEnv();
    client = new Client({ connectionString: env.dbUrl });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
  });

  async function resetDatabase(): Promise<void> {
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

  async function applyFixture(variant: string, twin: string): Promise<void> {
    const files = [
      join(expensesDir, "base", "migrations", "00001_schema.sql"),
      join(expensesDir, "base", "migrations", "00002_rls.sql"),
      join(expensesDir, "base", "storage", "00001_buckets.sql"),
    ];

    if (twin === "flawed") {
      files.push(join(expensesDir, "variants", variant, "flawed", "migrations", "override.sql"));
    }

    for (const file of files) {
      if (existsSync(file)) {
        await client.query(readFileSync(file, "utf-8"));
      }
    }

    // PostgREST reads the schema from its own cache; wait until it can see the
    // tables before seeding through it.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const response = await fetch(`${env.apiUrl}/rest/v1/profiles?select=*&limit=0`, {
        headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` },
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        return;
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
    }

    throw new Error("PostgREST did not pick up the fixture schema in time.");
  }

  async function counts(): Promise<Counts> {
    const result = await client.query<Counts>(`
      select
        (select count(*) from public.profiles)::int as profiles,
        (select count(*) from public.expenses)::int as expenses,
        (select count(*) from storage.objects)::int as objects,
        (select count(*) from auth.users)::int as users
    `);

    const row = result.rows[0];
    if (row === undefined) {
      throw new Error("The count query returned no row.");
    }
    return row;
  }

  function contractFor(variant: string, twin: string): Contract {
    return yaml.load(
      readFileSync(join(expensesDir, "variants", variant, twin, "validationroom.yaml"), "utf-8"),
    ) as Contract;
  }

  function teardownSeed(seed: SeedResult): Promise<void> {
    return teardownApp({ supabaseUrl: env.apiUrl, serviceKey: env.serviceKey }, seed);
  }

  for (const variant of VARIANTS) {
    for (const twin of TWINS) {
      it(`${variant}/${twin}: discover, seed and teardown leave the row counts unchanged`, async () => {
        await resetDatabase();
        await applyFixture(variant, twin);

        const appDir = prepareAppDir(variant, twin);
        try {
          const model = await discoverApp({
            supabaseUrl: env.apiUrl,
            anonKey: env.anonKey,
            dbUrl: env.dbUrl,
            appDir: join(appDir, "app"),
          });

          expect(validateModel(model), JSON.stringify(validateModel.errors)).toBe(true);
          expect(JSON.parse(serialiseAppModel(model))).toEqual(model);
          models.set(`${variant}/${twin}`, model);

          const contract = contractFor(variant, twin);
          const before = await counts();

          const seed = await seedApp({
            runId: newRunId(),
            supabaseUrl: env.apiUrl,
            anonKey: env.anonKey,
            serviceKey: env.serviceKey,
            contract,
            model,
          });

          try {
            expect(seed.personas.map((persona) => persona.name)).toEqual([
              "vr_a",
              "vr_b",
              "vr_admin",
            ]);
            expect(seed.rows).toHaveLength(6);
            expect(seed.objects).toHaveLength(3);
            expect(seed.rows.every((row) => row.table.startsWith("public."))).toBe(true);

            const afterSeed = await counts();
            expect(afterSeed.profiles).toBe(before.profiles + 3);
            expect(afterSeed.expenses).toBe(before.expenses + 3);
            expect(afterSeed.objects).toBe(before.objects + 3);
            expect(afterSeed.users).toBe(before.users + 3);

            const context = createProbeContext({
              supabaseUrl: env.apiUrl,
              anonKey: env.anonKey,
              appUrl: FIXTURE_APP_URL,
              personas: seed.personas,
            });
            expect(Object.keys(context.personas).sort()).toEqual(["vr_a", "vr_admin", "vr_b"]);
            expect(context.anon.role).toBe("anon");
          } finally {
            await teardownSeed(seed);
          }

          expect(await counts()).toEqual(before);

          // Teardown is idempotent.
          await teardownSeed(seed);
          expect(await counts()).toEqual(before);
        } finally {
          rmSync(appDir, { recursive: true, force: true });
        }
      });
    }
  }

  it("tears down rows and personas when seeding fails partway", async () => {
    await resetDatabase();
    await applyFixture("anon-read", "flawed");

    const appDir = prepareAppDir("anon-read", "flawed");
    try {
      const model = await discoverApp({
        supabaseUrl: env.apiUrl,
        anonKey: env.anonKey,
        dbUrl: env.dbUrl,
        appDir: join(appDir, "app"),
      });

      const contract = contractFor("anon-read", "flawed");
      const broken: Contract = {
        ...contract,
        rules: contract.rules.map((rule) =>
          rule.type === "storage_private" ? { ...rule, bucket: "vr-missing-bucket" } : rule,
        ),
      };

      const before = await counts();

      await expect(
        seedApp({
          runId: newRunId(),
          supabaseUrl: env.apiUrl,
          anonKey: env.anonKey,
          serviceKey: env.serviceKey,
          contract: broken,
          model,
        }),
      ).rejects.toThrow(/vr-missing-bucket/);

      expect(await counts()).toEqual(before);
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });

  it("tears down when the work throws", async () => {
    await resetDatabase();
    await applyFixture("anon-read", "flawed");

    const appDir = prepareAppDir("anon-read", "flawed");
    try {
      const model = await discoverApp({
        supabaseUrl: env.apiUrl,
        anonKey: env.anonKey,
        dbUrl: env.dbUrl,
        appDir: join(appDir, "app"),
      });
      const contract = contractFor("anon-read", "flawed");
      const before = await counts();

      await expect(
        withSeededApp(
          {
            runId: newRunId(),
            supabaseUrl: env.apiUrl,
            anonKey: env.anonKey,
            serviceKey: env.serviceKey,
            contract,
            model,
          },
          async () => {
            throw new Error("probe crashed");
          },
        ),
      ).rejects.toThrow("probe crashed");

      expect(await counts()).toEqual(before);
    } finally {
      rmSync(appDir, { recursive: true, force: true });
    }
  });

  it("gives flawed and fixed twins the same model apart from policy detail", () => {
    for (const variant of VARIANTS) {
      const flawed = models.get(`${variant}/flawed`);
      const fixed = models.get(`${variant}/fixed`);

      expect(flawed, `${variant}/flawed`).toBeDefined();
      expect(fixed, `${variant}/fixed`).toBeDefined();
      if (flawed === undefined || fixed === undefined) {
        continue;
      }

      expect(withoutPolicyDetail(flawed), variant).toEqual(withoutPolicyDetail(fixed));
    }

    const isolation = models.get("isolation-broken/flawed");
    expect(
      isolation?.tables
        .find((table) => table.name === "expenses")
        ?.policies.some((policy) => policy.command === "SELECT" && policy.using === "true"),
    ).toBe(true);

    const anonRead = models.get("anon-read/flawed");
    expect(
      anonRead?.tables
        .find((table) => table.name === "profiles")
        ?.policies.some((policy) => policy.roles?.includes("anon") === true),
    ).toBe(true);

    expect(models.get("storage-open/flawed")?.storage_buckets[0]?.public).toBe(true);
    expect(models.get("storage-open/fixed")?.storage_buckets[0]?.public).toBe(false);

    expect(models.get("route-unauth/flawed")).toEqual(models.get("route-unauth/fixed"));
  });
});
