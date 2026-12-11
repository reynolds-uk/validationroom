import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppModel } from "./types/app-model.js";
import type { Contract } from "./types/contract.js";
import { createProbeContext } from "./context.js";
import { discoverApp, serialiseAppModel } from "./discover/index.js";
import { newRunId, seedApp, teardownApp, withSeededApp, type SeedResult } from "./seed/index.js";
import {
  TWINS,
  VARIANTS,
  applyFixture,
  connectDatabase,
  contractFor,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  repoRoot,
  resetDatabase,
  type LocalSupabase,
} from "../../../fixtures/harness.js";

// These tests need a local Supabase instance (`supabase start`) and run with
// VR_INTEGRATION=1. They reset the fixture schema between cases, so never point
// them at a database you care about.

const enabled = process.env["VR_INTEGRATION"] === "1";

/** The fixture app's dev-server address. The context is built but no request is made here. */
const FIXTURE_APP_URL = "http://127.0.0.1:3000";

interface Counts {
  profiles: number;
  expenses: number;
  objects: number;
  users: number;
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
  let env: LocalSupabase;
  let client: Client;
  const models = new Map<string, AppModel>();

  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const validateModel = ajv.compile(
    JSON.parse(readFileSync(join(repoRoot, "spec", "app-model.schema.json"), "utf-8")),
  );

  beforeAll(async () => {
    env = readLocalSupabase();
    client = await connectDatabase(env.dbUrl);
  });

  afterAll(async () => {
    await client.end();
  });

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

  function teardownSeed(seed: SeedResult): Promise<void> {
    return teardownApp({ supabaseUrl: env.apiUrl, serviceKey: env.serviceKey }, seed);
  }

  for (const variant of VARIANTS) {
    for (const twin of TWINS) {
      it(`${variant}/${twin}: discover, seed and teardown leave the row counts unchanged`, async () => {
        await resetDatabase(client);
        await applyFixture(client, env, variant, twin);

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
          removeAppDir(appDir);
        }
      });
    }
  }

  it("tears down rows and personas when seeding fails partway", async () => {
    await resetDatabase(client);
    await applyFixture(client, env, "anon-read", "flawed");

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
      removeAppDir(appDir);
    }
  });

  it("tears down when the work throws", async () => {
    await resetDatabase(client);
    await applyFixture(client, env, "anon-read", "flawed");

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
      removeAppDir(appDir);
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
