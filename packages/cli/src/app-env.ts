import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The tests that go through the app (route rules, and checks that call it) only
// keep to test data if the app itself talks to the local Supabase. The runner
// can't see how the person started the app, but it can read the settings files
// the app's dev server loads. If those point at a hosted Supabase or database,
// a request through the app could change real data, so those tests don't run.

/** Settings that tell an app where its data is. */
const DATA_SETTINGS =
  /^(NEXT_PUBLIC_SUPABASE_URL|SUPABASE_URL|VITE_SUPABASE_URL|PUBLIC_SUPABASE_URL|EXPO_PUBLIC_SUPABASE_URL|DATABASE_URL|POSTGRES_URL|POSTGRES_PRISMA_URL|POSTGRES_URL_NON_POOLING|DIRECT_URL)$/;

/** The files Next.js (and Vite) load in development, the one that wins first. */
const DEV_FILES = [".env.development.local", ".env.local", ".env.development", ".env"];

const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

export interface RemoteSetting {
  variable: string;
  file: string;
  host: string;
}

function parseEnv(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    let value = (match[2] ?? "").trim();
    if (
      value.length >= 2 &&
      (value.startsWith('"') || value.startsWith("'")) &&
      value.endsWith(value[0] ?? "")
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values.set(match[1] ?? "", value);
  }
  return values;
}

function hostOf(value: string): string | undefined {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    // A Postgres URL with an unusual password can fail to parse; take the host by hand.
    const match = /@([^:/?#]+)/.exec(value);
    return match?.[1]?.toLowerCase();
  }
}

/**
 * The data settings the app would use in development that point somewhere
 * other than this machine, with the file each comes from. Empty when every
 * such setting is local, or there are none.
 */
export function remoteDataSettings(appDir: string): RemoteSetting[] {
  const effective = new Map<string, { value: string; file: string }>();
  for (const file of DEV_FILES) {
    const path = join(appDir, file);
    if (!existsSync(path)) {
      continue;
    }
    let values: Map<string, string>;
    try {
      values = parseEnv(readFileSync(path, "utf-8"));
    } catch {
      continue;
    }
    for (const [variable, value] of values) {
      if (DATA_SETTINGS.test(variable) && !effective.has(variable) && value.length > 0) {
        effective.set(variable, { value, file });
      }
    }
  }

  const remote: RemoteSetting[] = [];
  for (const [variable, { value, file }] of effective) {
    const host = hostOf(value);
    if (host !== undefined && !LOOPBACK.has(host)) {
      remote.push({ variable, file, host });
    }
  }
  return remote.sort((left, right) => left.variable.localeCompare(right.variable));
}

/** Why the tests that go through the app won't run, with what to do about it. */
export function appBlockedReason(remote: RemoteSetting[]): string {
  const first = remote[0];
  const where = first === undefined ? "" : `${first.variable} in ${first.file} points at ${first.host}`;
  return (
    `Not run, so nothing reaches real data: the app's settings point it at a database that isn't on ` +
    `this machine (${where}${remote.length > 1 ? `, and ${remote.length - 1} more` : ""}), so a ` +
    "request through the app could change real data. Run `npx validationroom use-local`, which " +
    "writes the local Supabase settings to .env.development.local (read before .env.local), " +
    "restart the app and run verify again. If you started the app with local settings some other way, add " +
    "--app-uses-local-supabase."
  );
}

/** True when the contract has rules whose probes call the app itself. */
export function contractCallsApp(
  rules: readonly { type: string; request?: string; steps?: readonly { request: string }[] }[],
): boolean {
  return rules.some(
    (rule) =>
      rule.type === "route_auth" ||
      rule.type === "route_isolation" ||
      (rule.type === "check" && !(rule.request ?? "").includes("supabase:")) ||
      (rule.type === "journey" && (rule.steps ?? []).some((step) => !step.request.includes("supabase:"))),
  );
}
