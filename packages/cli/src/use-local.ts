import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { remoteDataSettings } from "./app-env.js";
import { readSupabaseStatus, runCommand, type CommandRunner } from "./local-env.js";

// `validationroom use-local` points an app's dev server at the local Supabase
// by writing .env.development.local, which Next.js and Vite read before
// .env.local. It only writes the settings the app already uses, it never
// prints a key, and it checks that git ignores the file. This is the fix for
// an app whose .env.local points at its hosted project, which otherwise stops
// verify from running the tests that go through the app.

const FILE = ".env.development.local";

/** For each kind of setting, the local value to use. */
function localValueFor(
  variable: string,
  local: { apiUrl: string; anonKey?: string; serviceKey?: string; dbUrl?: string },
): string | undefined {
  if (/SUPABASE_URL$/.test(variable)) {
    return local.apiUrl;
  }
  if (/SUPABASE_(ANON|PUBLISHABLE)_KEY$|SUPABASE_PUBLISHABLE_DEFAULT_KEY$/.test(variable)) {
    return local.anonKey;
  }
  if (/SUPABASE_(SERVICE_ROLE|SECRET)_KEY$/.test(variable)) {
    return local.serviceKey;
  }
  if (/^(DATABASE_URL|POSTGRES_URL|POSTGRES_PRISMA_URL|POSTGRES_URL_NON_POOLING|DIRECT_URL)$/.test(variable)) {
    return local.dbUrl;
  }
  return undefined;
}

/** Names of settings in the app's own .env files, in the order they first appear. */
function settingNames(appDir: string): string[] {
  const names: string[] = [];
  for (const file of [".env", ".env.local", ".env.development"]) {
    const text = readIfPresent(join(appDir, file));
    if (text === undefined) {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
      if (match?.[1] !== undefined && !names.includes(match[1])) {
        names.push(match[1]);
      }
    }
  }
  return names;
}

export interface UseLocalResult {
  written: string[];
  file: string;
  ignored: boolean;
}

export function writeLocalSettings(
  appDir: string,
  run: CommandRunner = runCommand,
  gitIgnored: (dir: string, file: string) => boolean = isGitIgnored,
): UseLocalResult {
  const local = readSupabaseStatus(appDir, run);
  if (local === undefined) {
    throw new Error(`Local Supabase isn't running in ${appDir}. Run npx validationroom start there first.`);
  }

  // The settings the app already has, plus the usual ones if it has none.
  const names = settingNames(appDir).filter((name) => localValueFor(name, local) !== undefined);
  const wanted = names.length > 0 ? names : ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];

  const path = join(appDir, FILE);
  const existing = readIfPresent(path)?.split(/\r?\n/) ?? [];
  const kept = existing.filter((line) => {
    const name = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    return name === undefined || !wanted.includes(name);
  });
  while (kept.length > 0 && kept[kept.length - 1] === "") {
    kept.pop();
  }

  const written: string[] = [];
  const lines: string[] = [];
  for (const name of wanted) {
    const value = localValueFor(name, local);
    if (value !== undefined) {
      lines.push(`${name}=${value}`);
      written.push(name);
    }
  }

  const header =
    existing.length === 0
      ? [
          "# Local Supabase, written by `validationroom use-local`. The dev server reads",
          "# this file before .env.local, so the app uses the Supabase on this machine.",
          "# These are the Supabase CLI's local values, not production keys.",
        ]
      : [];
  writeFileSync(path, [...header, ...kept, ...lines, ""].join("\n"), { encoding: "utf-8", mode: 0o600 });

  return { written, file: path, ignored: gitIgnored(appDir, FILE) };
}

function isGitIgnored(dir: string, file: string): boolean {
  const result = spawnSync("git", ["check-ignore", "-q", file], { cwd: dir });
  // 0: ignored. 1: not ignored. Anything else (not a repo): nothing to warn about.
  return result.status !== 1;
}

export function runUseLocal(appDir: string, write: (line: string) => void): number {
  const result = writeLocalSettings(appDir);
  write(`Wrote ${result.written.join(", ")} to ${result.file}, pointing at your local Supabase.`);
  if (!result.ignored) {
    write(
      `Warning: git doesn't ignore ${FILE}. Add it to .gitignore before you commit. ` +
        "It holds only local values, but it shouldn't be in the repo.",
    );
  }
  const still = remoteDataSettings(appDir);
  if (still.length > 0) {
    write(
      `Still pointing elsewhere: ${still.map((item) => `${item.variable} in ${item.file} (${item.host})`).join(", ")}. ` +
        `Add a local value for ${still.length === 1 ? "it" : "them"} to ${FILE}.`,
    );
  }
  write("Restart the app (npm run dev) so it picks up the change, then run verify.");
  return 0;
}

/**
 * A file's text, or undefined when it doesn't exist. Reading and catching,
 * rather than checking first, leaves no gap for the file to change between.
 */
function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}
