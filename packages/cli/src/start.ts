import { dockerFix } from "./setup-advice.js";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import {
  migrationFiles,
  rebuildDatabase,
  tablesThatMayDiffer,
  type RebuildResult,
  type RebuildStep,
} from "@validationroom/core";
import { remoteDataSettings } from "./app-env.js";
import { readSupabaseStatus, type LocalSupabase } from "./local-env.js";
import { migrationProblems } from "./migrations.js";
import { describeProject, startYourApp } from "./project.js";
import type { Choose } from "./shell.js";

// `validationroom start` starts a local Supabase for the app and builds its
// database from the app's migrations. `supabase start` does the same but stops
// at the first migration that fails on a fresh database, which most apps built
// with AI tools have (see packages/core/src/rebuild). Here Supabase starts with
// no migrations, from a copy of the app's supabase folder, and ValidationRoom
// applies them itself, as written where it can, and says where it couldn't.
// The app's own files are never changed.

type Write = (line: string) => void;

export interface StartExec {
  /** Runs a command quietly and returns stdout, or undefined on failure. */
  capture: (command: string, args: string[], cwd?: string) => string | undefined;
  /** Runs a command with its output shown. Returns true on success. */
  show: (command: string, args: string[], cwd?: string) => boolean;
}

export interface StartDeps {
  rebuild?: typeof rebuildDatabase;
  status?: (folder: string) => LocalSupabase | undefined;
  /** Where the copies of supabase folders go. */
  workRoot?: string;
  now?: () => Date;
}

export const LOCAL_COPY_FILE = join(".validationroom", "local-copy.json");

export interface LocalCopyRecord {
  builtAt: string;
  migrations: number;
  clean: number;
  steps: RebuildStep[];
  tablesThatMayDiffer: string[];
}

/** The folder Supabase is started from: the app's supabase folder, without migrations or seed files. */
export function workFolder(folder: string, root = join(tmpdir(), "validationroom", "start")): string {
  return join(root, createHash("sha256").update(folder).digest("hex").slice(0, 16));
}

/**
 * The project id the Supabase CLI uses for a folder without a config.toml:
 * the folder's name, with anything it doesn't allow replaced.
 */
export function defaultProjectId(folder: string): string {
  return basename(folder).replace(/[^A-Za-z0-9_.-]/g, "_");
}

function copySupabaseFolder(folder: string, work: string): void {
  const source = join(folder, "supabase");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  cpSync(source, join(work, "supabase"), {
    recursive: true,
    filter: (path) => {
      const parts = relative(source, path).split(sep);
      const first = parts[0] ?? "";
      if (first === "migrations" || first === ".temp" || first === "seed" || first === "seeds") {
        return false;
      }
      // seed.sql and other SQL at the top level are applied by `supabase start`; leave them out.
      return !(parts.length === 1 && first.endsWith(".sql"));
    },
  });
  // Without a config.toml the CLI names the project after the folder it runs
  // in. Name the copy's project after the app's folder, so `supabase status`
  // there finds what starts here.
  const config = join(work, "supabase", "config.toml");
  try {
    writeFileSync(config, `project_id = "${defaultProjectId(folder)}"\n`, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
}

/**
 * Makes the folder the copies go in, for this user alone. Everybody on a
 * computer can write to a shared temporary folder, so one that somebody else
 * made first, or that points elsewhere, isn't used.
 */
export function ownFolder(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stats = lstatSync(path);
  if (!stats.isDirectory() || (process.getuid !== undefined && stats.uid !== process.getuid())) {
    throw new Error(`${path} belongs to somebody else, so ValidationRoom won't use it. Remove it, or set TMPDIR to a folder of your own.`);
  }
  // One made by an earlier version could be read by everybody.
  chmodSync(path, 0o700);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The things statements that never applied needed most, from Postgres's errors: up to three. */
export function missingObjects(steps: RebuildStep[]): string[] {
  const counts = new Map<string, number>();
  for (const step of steps) {
    if (step.outcome !== "not_applied" || step.error === undefined) {
      continue;
    }
    const match = /^(relation|type|function|schema) "?([^"]+?)"? does not exist/.exec(step.error);
    if (match?.[2] === undefined) {
      continue;
    }
    const kind = match[1] === "relation" ? "table" : match[1];
    const name = `${kind} ${match[2].replace(/\(.*$/, "")}`;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([name]) => name);
}

/** Plain words for what the rebuild did, for the person who ran it. */
export function describeRebuild(result: RebuildResult): string[] {
  const total = result.files.length;
  if (result.steps.length === 0) {
    return [total === 1 ? "The migration applied as written." : `All ${total} migrations applied as written.`];
  }
  const count = (outcome: RebuildStep["outcome"]): number =>
    result.steps.filter((step) => step.outcome === outcome).length;
  const lines = [
    `${result.clean} of ${plural(total, "migration", "migrations")} applied as written. ` +
      "The rest don't replay cleanly on a fresh database, so ValidationRoom applied them a statement at a time:",
  ];
  const data = count("skipped_data");
  if (data > 0) {
    lines.push(
      `  ${plural(data, "row change was", "row changes were")} skipped, usually rows for users that only exist in your live database. ` +
        "ValidationRoom makes its own test rows, so the tests don't depend on these.",
    );
  }
  const exists = count("skipped_exists");
  if (exists > 0) {
    lines.push(
      `  ${plural(exists, "statement was", "statements were")} skipped because an earlier migration had already created the same thing. ` +
        "The earlier version is kept.",
    );
  }
  const superseded = count("skipped_superseded");
  if (superseded > 0) {
    lines.push(
      `  ${plural(superseded, "statement was", "statements were")} left out because a later migration drops or replaces what ${superseded === 1 ? "it creates" : "they create"}.`,
    );
  }
  const notAllowed = count("skipped_not_allowed");
  if (notAllowed > 0) {
    lines.push(
      `  ${plural(notAllowed, "change was", "changes were")} skipped that only Supabase may make, such as to storage.objects. Supabase already sets these.`,
    );
  }
  const late = count("applied_late");
  if (late > 0) {
    lines.push(
      `  ${plural(late, "statement was", "statements were")} applied after later migrations, because ${late === 1 ? "it needed" : "they needed"} something those create.`,
    );
  }
  const missing = count("not_applied");
  if (missing > 0) {
    lines.push(
      `  ${plural(missing, "statement", "statements")} couldn't be applied, usually because ${missing === 1 ? "it uses" : "they use"} something made in the Supabase dashboard that no migration creates.`,
    );
  }
  const needed = missingObjects(result.steps);
  if (needed.length > 0) {
    lines.push(
      `Most of ${missing === 1 ? "it needs" : "them need"} ${needed.join(", ")}, which no migration creates. ` +
        "That's usually something made in the Supabase dashboard; `supabase db pull` against your hosted project saves it as a migration.",
    );
  }
  const tables = tablesThatMayDiffer(result);
  if (tables.length > 0) {
    const shown = tables.slice(0, 8).join(", ");
    const more = tables.length > 8 ? ` and ${tables.length - 8} more` : "";
    lines.push(
      `Results for ${tables.length === 1 ? "this table" : "these tables"} may not match your live app, and the report says so: ${shown}${more}.`,
    );
  }
  lines.push(`Every statement that didn't apply as written is listed in ${LOCAL_COPY_FILE}.`);
  return lines;
}

/** The record of the last rebuild in this app folder, if there is one. */
export function readLocalCopy(folder: string): LocalCopyRecord | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(folder, LOCAL_COPY_FILE), "utf-8")) as LocalCopyRecord;
    return Array.isArray(parsed.steps) && Array.isArray(parsed.tablesThatMayDiffer) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Starts the app's local Supabase and builds its database from the app's
 * migrations. Returns true when the local copy is running.
 */
export async function startLocalCopy(
  folder: string,
  write: Write,
  choose: Choose | undefined,
  exec: StartExec,
  deps: StartDeps = {},
): Promise<boolean> {
  const migrationsDir = join(folder, "supabase", "migrations");
  const looksLikeAnApp = ["package.json", "supabase", ".git"].some((name) => existsSync(join(folder, name)));
  if (!looksLikeAnApp) {
    // Most often: run from the home folder or a parent folder by mistake.
    write(`${folder} isn't an app folder: there's no package.json, supabase folder or git repo in it.`);
    write("Run this again inside your app's folder, for example:");
    write("  cd ~/code/my-app");
    write("  npx validationroom start");
    // A chooser means the interactive session, where /repos and /cd work.
    write(
      choose === undefined
        ? "Or run npx validationroom, then type /repos to pick one of your GitHub repos."
        : "Or type /repos to pick one of your GitHub repos, or /cd to go to another folder.",
    );
    return false;
  }
  const project = describeProject(folder);
  if (project.hasPackageJson && project.mode === "app-only") {
    write(
      "This app doesn't use Supabase, so there's no database to start. " +
        `S${startYourApp(folder).slice(1)}, then run npx validationroom.`,
    );
    return true;
  }
  if (!existsSync(migrationsDir)) {
    write(
      "This app has no supabase/migrations folder, so there's no schema to rebuild locally. " +
        "ValidationRoom needs the migrations in git.",
    );
    return false;
  }
  if (exec.capture("docker", ["info", "--format", "{{.ServerVersion}}"]) === undefined) {
    write(`${dockerFix(exec.capture("docker", ["--version"]) !== undefined, process.platform)} Then try again.`);
    return false;
  }
  if (exec.capture("supabase", ["status", "-o", "env"], folder) !== undefined) {
    write(
      "Its local Supabase is already running, so it's used as it is. " +
        "To rebuild it from the migrations, run `supabase stop --no-backup` first.",
    );
    return true;
  }

  // Said before anything runs, so the person knows what will be worked round.
  for (const item of migrationProblems(folder).filter((problem) => problem.file.startsWith("supabase/migrations"))) {
    write(`Heads up: ${item.file} ${item.problem}. ValidationRoom works round this locally; to fix it for good: ${item.fix}`);
  }

  if (deps.workRoot === undefined) {
    ownFolder(join(tmpdir(), "validationroom"));
  }
  const work = workFolder(folder, deps.workRoot);
  copySupabaseFolder(folder, work);
  write("Starting a local Supabase for this app (the first time takes a minute or two)…");
  let started = exec.show("supabase", ["start", "--workdir", work], folder);
  if (!started && choose !== undefined) {
    const answer = await choose(
      "supabase start failed, often because another project's Supabase holds the ports. " +
        "Stop all local Supabase projects and try again?",
      ["Yes, stop them and retry", "No"],
    );
    if (answer === 0) {
      exec.show("supabase", ["stop", "--all"], folder);
      started = exec.show("supabase", ["start", "--workdir", work], folder);
    }
  }
  if (!started) {
    write("supabase start failed. If another project's Supabase is running, stop it first (supabase stop --all).");
    return false;
  }

  const status = (deps.status ?? ((cwd: string) => readSupabaseStatus(cwd)))(folder);
  if (status?.dbUrl === undefined) {
    write("Supabase started, but its database address couldn't be read from `supabase status`.");
    return false;
  }

  const total = migrationFiles(migrationsDir).length;
  write(`Building its database from ${plural(total, "migration", "migrations")}…`);
  const result = await (deps.rebuild ?? rebuildDatabase)({ dbUrl: status.dbUrl, migrationsDir });
  if (result.reused === true) {
    write(
      "Supabase kept this app's database from the last time it ran here, so it's used as it is. " +
        "To rebuild it from the migrations, run `supabase stop --no-backup`, then start again.",
    );
    return true;
  }
  for (const line of describeRebuild(result)) {
    write(line);
  }

  const record: LocalCopyRecord = {
    builtAt: (deps.now ?? (() => new Date()))().toISOString(),
    migrations: result.files.length,
    clean: result.clean,
    steps: result.steps,
    tablesThatMayDiffer: tablesThatMayDiffer(result),
  };
  mkdirSync(join(folder, ".validationroom"), { recursive: true });
  writeFileSync(join(folder, LOCAL_COPY_FILE), `${JSON.stringify(record, null, 2)}\n`, "utf-8");
  return true;
}

/** What to do once the local copy is running, so start never ends at a dead end. */
export function afterStart(folder: string): string[] {
  const lines: string[] = [];
  const project = describeProject(folder);
  if (project.hasPackageJson && project.mode === "app-only") {
    return lines;
  }
  if (remoteDataSettings(folder).length > 0) {
    lines.push(
      "The app's .env files point at a hosted Supabase. Point it at this local copy: npx validationroom use-local",
    );
  }
  lines.push(
    existsSync(join(folder, "validationroom.yaml"))
      ? `Next: ${startYourApp(folder)}, then run: npx validationroom verify`
      : "Next: draft the rules your app should follow: npx validationroom init",
  );
  return lines;
}
