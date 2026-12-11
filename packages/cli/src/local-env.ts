import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Fills in settings a person would otherwise have to copy by hand: the local
// Supabase URLs and keys (from `supabase status`) and keys kept in a .env file.
// Anything already set in the environment or passed as a flag wins.

export type Env = Record<string, string | undefined>;

/** Runs a command and returns its stdout, or undefined if it fails. */
export type CommandRunner = (command: string, args: string[], cwd: string) => string | undefined;

export const runCommand: CommandRunner = (command, args, cwd) => {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    });
  } catch {
    return undefined;
  }
};

/** Parses KEY=value lines, ignoring comments; quotes around values are removed. */
export function parseEnvText(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) {
      continue;
    }
    values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return values;
}

export interface LocalSupabase {
  apiUrl: string;
  anonKey?: string;
  serviceKey?: string;
  dbUrl?: string;
}

/** Reads the running local Supabase's settings, or undefined if it isn't running. */
export function readSupabaseStatus(
  cwd: string,
  run: CommandRunner = runCommand,
): LocalSupabase | undefined {
  const output = run("supabase", ["status", "-o", "env"], cwd);
  if (output === undefined) {
    return undefined;
  }
  const values = parseEnvText(output);
  const apiUrl = values["API_URL"];
  if (apiUrl === undefined || apiUrl.length === 0) {
    return undefined;
  }
  // Newer CLIs also print publishable and secret keys (sb_publishable_…, sb_secret_…).
  // Prefer the classic anon and service-role keys when both are there.
  const anonKey = values["ANON_KEY"] || values["PUBLISHABLE_KEY"];
  const serviceKey = values["SERVICE_ROLE_KEY"] || values["SECRET_KEY"];
  return {
    apiUrl,
    ...(anonKey ? { anonKey } : {}),
    ...(serviceKey ? { serviceKey } : {}),
    ...(values["DB_URL"] ? { dbUrl: values["DB_URL"] } : {}),
  };
}

/** Keys from .env.local and .env in the folder, .env.local taking priority. */
export function readDotEnvFiles(cwd: string): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const name of [".env", ".env.local"]) {
    const path = join(cwd, name);
    if (existsSync(path)) {
      Object.assign(merged, parseEnvText(readFileSync(path, "utf-8")));
    }
  }
  return merged;
}

const SUPABASE_KEYS = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
];

/**
 * Returns the environment with local defaults filled in. The real environment
 * always wins. For the Supabase settings the running local Supabase comes next,
 * because an app's .env often points at its hosted project, which v0.1 refuses.
 * Everything else (AI keys, APP_URL) can come from .env.local or .env.
 */
export function withLocalDefaults(
  env: Env,
  cwd: string,
  run: CommandRunner = runCommand,
): { env: Env; supabase: LocalSupabase | undefined; fromDotEnv: string[] } {
  const result: Env = { ...env };
  const isSet = (key: string): boolean => (result[key] ?? "").length > 0;

  const needsSupabase =
    !(isSet("SUPABASE_URL") || isSet("NEXT_PUBLIC_SUPABASE_URL")) ||
    !(isSet("NEXT_PUBLIC_SUPABASE_ANON_KEY") || isSet("SUPABASE_ANON_KEY")) ||
    !isSet("SUPABASE_SERVICE_ROLE_KEY") ||
    !isSet("DATABASE_URL");
  const supabase = needsSupabase ? readSupabaseStatus(cwd, run) : undefined;
  if (supabase !== undefined) {
    if (!isSet("SUPABASE_URL") && !isSet("NEXT_PUBLIC_SUPABASE_URL")) {
      result["SUPABASE_URL"] = supabase.apiUrl;
    }
    const anonSet = isSet("NEXT_PUBLIC_SUPABASE_ANON_KEY") || isSet("SUPABASE_ANON_KEY");
    if (supabase.anonKey && !anonSet) {
      result["NEXT_PUBLIC_SUPABASE_ANON_KEY"] = supabase.anonKey;
    }
    if (supabase.serviceKey && !isSet("SUPABASE_SERVICE_ROLE_KEY")) {
      result["SUPABASE_SERVICE_ROLE_KEY"] = supabase.serviceKey;
    }
    if (supabase.dbUrl && !isSet("DATABASE_URL")) {
      result["DATABASE_URL"] = supabase.dbUrl;
    }
  }

  const fromDotEnv: string[] = [];
  for (const [key, value] of Object.entries(readDotEnvFiles(cwd))) {
    if (isSet(key)) {
      continue;
    }
    // With a local Supabase running, its settings beat the app's .env.
    if (supabase !== undefined && SUPABASE_KEYS.includes(key)) {
      continue;
    }
    result[key] = value;
    fromDotEnv.push(key);
  }
  return { env: result, supabase, fromDotEnv };
}
