import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import yaml from "js-yaml";
import { verifyContract, type Contract, type ProbePlugin } from "@validationroom/core";
import { supabaseIsolationPlugin } from "@validationroom/plugin-supabase-isolation";
import { supabaseAnonPlugin } from "@validationroom/plugin-supabase-anon";
import { supabaseStoragePlugin } from "@validationroom/plugin-supabase-storage";
import { nextRouteAuthPlugin } from "@validationroom/plugin-next-route-auth";
import { gitCommit, gitRepo } from "./git.js";

export interface CliEnv {
  [key: string]: string | undefined;
}

const USAGE = `Usage:
  validationroom verify --contract <file> [options]

Options:
  --app-dir <dir>       Folder that contains the Next app's app/ directory (default: current folder)
  --supabase-url <url>  Local Supabase API URL (default: $SUPABASE_URL or $NEXT_PUBLIC_SUPABASE_URL)
  --anon-key <key>      Local anon key (default: $NEXT_PUBLIC_SUPABASE_ANON_KEY)
  --service-key <key>   Local service-role key, used for seeding only (default: $SUPABASE_SERVICE_ROLE_KEY)
  --db-url <url>        Local Postgres URL (default: $DATABASE_URL)
  --app-url <url>       Local app URL (default: $APP_URL or http://127.0.0.1:3000)
  --out <dir>           Where to write the report and receipt (default: .validationroom)
  --repo <name>         Repo name for the receipt (default: from git remote)
  --commit <sha>        Commit for the receipt (default: from git)
  --help                Show this message

Exit codes: 0 when no rule is proven_fail, 1 when a rule is proven_fail, 2 on a run error.
`;

const PLUGINS: ProbePlugin[] = [
  supabaseIsolationPlugin,
  supabaseAnonPlugin,
  supabaseStoragePlugin,
  nextRouteAuthPlugin,
];

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const RULE_TYPES = new Set([
  "isolation",
  "role_access",
  "private",
  "storage_private",
  "route_auth",
]);

/** Fails early on the shapes the pipeline cannot use, with a plain message. */
function readContract(source: string, path: string): Contract {
  let value: unknown;
  try {
    value = yaml.load(source);
  } catch (error) {
    throw new UsageError(
      `Could not read ${path} as YAML: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!isRecord(value)) {
    throw new UsageError(`${path} is not a contract object.`);
  }
  if (value["version"] !== "0.1") {
    throw new UsageError(`${path} must have version: "0.1".`);
  }
  const app = value["app"];
  if (!isRecord(app) || typeof app["name"] !== "string" || app["name"].length === 0) {
    throw new UsageError(`${path} must name the app under app.name.`);
  }
  const rules = value["rules"];
  if (!Array.isArray(rules) || rules.length === 0) {
    throw new UsageError(`${path} must list at least one rule under rules.`);
  }

  for (const rule of rules) {
    if (!isRecord(rule) || typeof rule["id"] !== "string" || rule["id"].length === 0) {
      throw new UsageError(`${path} has a rule without an id.`);
    }
    if (typeof rule["type"] !== "string" || !RULE_TYPES.has(rule["type"])) {
      throw new UsageError(`${path} has rule "${rule["id"]}" with an unknown type.`);
    }
  }

  return value as unknown as Contract;
}

function readFlag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) {
    return undefined;
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError(`--${name} needs a value.`);
  }
  return value;
}

function required(value: string | undefined, flag: string, envName: string): string {
  if (value === undefined || value.length === 0) {
    throw new UsageError(`Set ${envName} or pass ${flag}.`);
  }
  return value;
}

function readSetting(
  argv: string[],
  flag: string,
  env: CliEnv,
  names: string[],
  fallback?: string,
): string | undefined {
  const flagValue = readFlag(argv, flag);
  if (flagValue !== undefined) {
    return flagValue;
  }
  for (const name of names) {
    const value = env[name];
    if (value !== undefined && value.length > 0) {
      return value;
    }
  }
  return fallback;
}

function summariseLine(summary: Record<string, number>): string {
  return (
    `${summary["proven_fail"] ?? 0} proven_fail, ${summary["not_reproduced"] ?? 0} not_reproduced, ` +
    `${summary["advisory"] ?? 0} advisory, ${summary["not_tested"] ?? 0} not_tested, ` +
    `${summary["not_applicable"] ?? 0} not_applicable`
  );
}

/** Runs the CLI. Returns the process exit code. */
export async function main(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  writeError: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Promise<number> {
  if (argv.length === 0 || argv.includes("--help") || argv[0] === "help") {
    write(USAGE.trimEnd());
    return 0;
  }

  const command = argv[0];
  if (command !== "verify") {
    writeError(`validationroom: unknown command "${command ?? ""}".`);
    writeError(USAGE.trimEnd());
    return 2;
  }

  try {
    const contractPath = resolve(readFlag(argv, "contract") ?? "validationroom.yaml");
    const appDir = resolve(readFlag(argv, "app-dir") ?? process.cwd());
    const outDir = resolve(readFlag(argv, "out") ?? ".validationroom");

    const supabaseUrl = required(
      readSetting(argv, "supabase-url", env, ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]),
      "--supabase-url",
      "SUPABASE_URL",
    );
    const anonKey = required(
      readSetting(argv, "anon-key", env, ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"]),
      "--anon-key",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
    const serviceKey = required(
      readSetting(argv, "service-key", env, ["SUPABASE_SERVICE_ROLE_KEY"]),
      "--service-key",
      "SUPABASE_SERVICE_ROLE_KEY",
    );
    const dbUrl = required(
      readSetting(argv, "db-url", env, ["DATABASE_URL"]),
      "--db-url",
      "DATABASE_URL",
    );
    const appUrl =
      readSetting(argv, "app-url", env, ["APP_URL", "VR_APP_URL"], "http://127.0.0.1:3000") ??
      "http://127.0.0.1:3000";

    const { readFileSync } = await import("node:fs");
    const contractSource = readFileSync(contractPath, "utf-8");
    const contract = readContract(contractSource, contractPath);

    const result = await verifyContract({
      appDir,
      contractPath,
      contract,
      contractSource,
      supabaseUrl,
      anonKey,
      serviceKey,
      dbUrl,
      appUrl,
      plugins: PLUGINS,
      repo: readFlag(argv, "repo") ?? gitRepo(appDir) ?? "local",
      commit: readFlag(argv, "commit") ?? gitCommit(appDir) ?? "unknown",
    });

    mkdirSync(outDir, { recursive: true });
    const reportPath = join(outDir, "report.md");
    const receiptPath = join(outDir, "receipt.json");
    writeFileSync(reportPath, result.report, "utf-8");
    writeFileSync(receiptPath, `${JSON.stringify(result.receipt, null, 2)}\n`, "utf-8");

    write(`ValidationRoom verify: ${contract.app.name}`);
    write(`Run ${result.runId} finished in ${result.receipt.run.duration_s}s.`);
    write(summariseLine(result.receipt.summary));
    write(`Report: ${reportPath}`);
    write(`Receipt: ${receiptPath} (unsigned)`);

    return (result.receipt.summary.proven_fail ?? 0) > 0 ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`validationroom: ${message}`);
    if (error instanceof UsageError) {
      writeError(USAGE.trimEnd());
    }
    return 2;
  }
}
