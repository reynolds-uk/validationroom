import { Socket } from "node:net";
import { join } from "node:path";
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import type { Client } from "pg";
import {
  journeyPlugin,
  verifyContract,
  type ProbePlugin,
  type RuleResult,
} from "@validationroom/core";
import { supabaseAnonPlugin } from "../plugins/supabase-anon/src/index.js";
import {
  protectedColumnsPlugin,
  supabaseIsolationPlugin,
} from "../plugins/supabase-isolation/src/index.js";
import { supabaseStoragePlugin } from "../plugins/supabase-storage/src/index.js";
import {
  nextRouteAuthPlugin,
  routeIsolationPlugin,
} from "../plugins/next-route-auth/src/index.js";
import {
  TWINS,
  VARIANTS,
  applyFixture,
  connectDatabase,
  contractFor,
  contractSourceFor,
  expectedFor,
  outcomeDifferences,
  prepareAppDir,
  readLocalSupabase,
  removeAppDir,
  resetDatabase,
  startFixtureServer,
  waitForAuth,
  type LocalSupabase,
} from "./harness.js";

// The M3 gate: runs the whole no-AI pipeline against all twelve fixture
// variants and checks every rule against the variant's expected.json.
// It needs a local Supabase instance and installed app dependencies, so it
// only runs with VR_FIXTURES=1 (`pnpm fixtures`).

const enabled = process.env["VR_FIXTURES"] === "1";

const PLUGINS: ProbePlugin[] = [
  supabaseIsolationPlugin,
  supabaseAnonPlugin,
  supabaseStoragePlugin,
  nextRouteAuthPlugin,
  routeIsolationPlugin,
  protectedColumnsPlugin,
  journeyPlugin,
];

const PER_VARIANT_LIMIT_MS = 60_000;

/**
 * Every host the run opens a connection to. A network connection always goes
 * through Socket.prototype.connect, whichever library makes it (pg, fetch), so
 * this sees all of them. SPEC §3.2: active probes only ever reach this machine.
 */
const contacted = new Set<string>();
const originalConnect = Socket.prototype.connect;

function hostOf(args: unknown[]): string {
  const [first, second] = args;
  if (typeof first === "object" && first !== null) {
    const options = first as { host?: string; path?: string };
    if (options.path !== undefined) {
      return "unix-socket";
    }
    return options.host ?? "localhost";
  }
  if (typeof first === "string" && !/^\d+$/.test(first)) {
    return "unix-socket";
  }
  return typeof second === "string" ? second : "localhost";
}

function isLoopbackHost(host: string): boolean {
  return (
    host === "unix-socket" ||
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    /^127\.\d+\.\d+\.\d+$/.test(host) ||
    host.endsWith(".localhost")
  );
}

interface RunRecord {
  variant: string;
  twin: string;
  outcomes: Record<string, RuleResult["outcome"]>;
  elapsedMs: number;
}

describe.skipIf(!enabled)("fixture gate: every variant matches expected.json", () => {
  let supabase: LocalSupabase;
  let client: Client;
  const runs: RunRecord[] = [];

  beforeAll(async () => {
    supabase = readLocalSupabase();
    client = await connectDatabase(supabase.dbUrl);
    Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
      contacted.add(hostOf(args));
      return (originalConnect as (...a: unknown[]) => Socket).apply(this, args);
    } as typeof Socket.prototype.connect;
  });

  afterAll(async () => {
    Socket.prototype.connect = originalConnect;
    await client.end();

    // The whole pipeline ran for every variant; nothing left this machine.
    const remote = [...contacted].filter((host) => !isLoopbackHost(host));
    expect(remote, "a run opened a connection to a host that isn't this machine").toEqual([]);
    expect(contacted.size, "the network guard saw no connections at all").toBeGreaterThan(0);

    const falseFailures = runs
      .filter((run) => run.twin === "fixed")
      .flatMap((run) =>
        Object.entries(run.outcomes)
          .filter(([, outcome]) => outcome === "proven_fail")
          .map(([rule]) => `${run.variant}/${run.twin} ${rule}`),
      );
    expect(falseFailures, "a fixed twin reported proven_fail").toEqual([]);

    const slowest = runs.reduce<RunRecord | undefined>(
      (slowestRun, run) =>
        slowestRun === undefined || run.elapsedMs > slowestRun.elapsedMs ? run : slowestRun,
      undefined,
    );
    if (slowest !== undefined) {
      expect(
        slowest.elapsedMs,
        `slowest variant was ${slowest.variant}/${slowest.twin}`,
      ).toBeLessThan(PER_VARIANT_LIMIT_MS);
    }
  });

  for (const variant of VARIANTS) {
    for (const twin of TWINS) {
      it(`${variant}/${twin}: all rules match expected.json`, async () => {
        const started = Date.now();
        await resetDatabase(client);
        await applyFixture(client, supabase, variant, twin);
        await waitForAuth(supabase);

        const appDir = prepareAppDir(variant, twin);
        try {
          const server = await startFixtureServer(appDir, supabase);
          try {
            const contract = contractFor(variant, twin);
            const contractSource = contractSourceFor(variant, twin);

            const result = await verifyContract({
              appDir: join(appDir, "app"),
              contractPath: join(variant, twin, "validationroom.yaml"),
              contract,
              contractSource,
              supabaseUrl: supabase.apiUrl,
              anonKey: supabase.anonKey,
              serviceKey: supabase.serviceKey,
              dbUrl: supabase.dbUrl,
              appUrl: server.url,
              plugins: PLUGINS,
            });

            const outcomes = Object.fromEntries(
              result.receipt.results.map((rule) => [rule.rule, rule.outcome]),
            );
            const problems = outcomeDifferences(expectedFor(variant, twin).rules, outcomes);
            expect(problems, problems.join("\n")).toEqual([]);

            const contractRules = contract.rules.map((rule) => rule.id).sort();
            expect(Object.keys(outcomes).sort()).toEqual(contractRules);
            expect(result.receipt.results).toHaveLength(contract.rules.length);

            runs.push({ variant, twin, outcomes, elapsedMs: Date.now() - started });
          } finally {
            await server.stop();
          }
        } finally {
          removeAppDir(appDir);
        }
      }, 120_000);
    }
  }
});
