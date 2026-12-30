import { dockerFix, supabaseCliFix } from "./setup-advice.js";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { discoverAppFromSource, discoverNestedApps } from "@validationroom/core";
import { runCommand, type CommandRunner } from "./local-env.js";

// What kind of project a folder holds, and the checks that run before init
// and verify, in the order a person needs them: is this a project
// ValidationRoom can test, is there a contract, is local Supabase there. Each
// message names the folder it looked in, because an MCP server's folder is
// rarely obvious to the person or agent using it.

export const SUPPORTED_STACK =
  "Tests whether your app's private pages, routes and data stay private. Works on JavaScript and TypeScript web apps running on this machine; goes deeper on Supabase apps.";

/**
 * `supabase` when the project has a Supabase package or folder, so the
 * database tests apply. `app-only` otherwise: only tests that go through the
 * app itself run.
 */
export type ProjectMode = "supabase" | "app-only";

export interface ProjectInfo {
  /** The project folder: where package.json is, or the folder given when there is none. */
  dir: string;
  hasPackageJson: boolean;
  name?: string;
  hasNext: boolean;
  /** "app" or "src/app" when the project has a Next.js App Router folder. */
  nextAppFolder?: string;
  /** "src/routes" or "app/routes" when the project is a TanStack Start app with a routes folder. */
  tanStackRoutesFolder?: string;
  hasSupabasePackage: boolean;
  /** A supabase/ folder with config.toml or migrations. */
  hasSupabaseFolder: boolean;
  mode: ProjectMode;
}

function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

function readPackageJson(dir: string): Record<string, unknown> | undefined {
  const path = join(dir, "package.json");
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function dependencyNames(pkg: Record<string, unknown> | undefined): Set<string> {
  const names = new Set<string>();
  for (const field of ["dependencies", "devDependencies"]) {
    const deps = pkg?.[field];
    if (typeof deps === "object" && deps !== null) {
      for (const name of Object.keys(deps)) {
        names.add(name);
      }
    }
  }
  return names;
}

/**
 * The project folder for an --app-dir value. People pass the project folder,
 * its app/ folder or its src/app/ folder; all three mean the same project.
 */
export function projectDir(appDir: string): string {
  if (basename(appDir) === "app") {
    const parent = dirname(appDir);
    if (existsSync(join(parent, "package.json"))) {
      return parent;
    }
    if (basename(parent) === "src" && existsSync(join(dirname(parent), "package.json"))) {
      return dirname(parent);
    }
  }
  return appDir;
}

export function describeProject(appDir: string): ProjectInfo {
  const dir = projectDir(appDir);
  const pkg = readPackageJson(dir);
  const deps = dependencyNames(pkg);
  const nextAppFolder = ["app", join("src", "app")].find((folder) => isDirectory(join(dir, folder)));
  const name = typeof pkg?.["name"] === "string" ? pkg["name"] : undefined;
  const hasTanStackStart = [...deps].some((dep) => /^@tanstack\/(?:react-|solid-)?start$/.test(dep));
  const tanStackRoutesFolder = hasTanStackStart
    ? [join("src", "routes"), join("app", "routes")].find((folder) => isDirectory(join(dir, folder)))
    : undefined;
  const hasSupabasePackage = [...deps].some((dep) => dep.startsWith("@supabase/"));
  const hasSupabaseFolder =
    existsSync(join(dir, "supabase", "config.toml")) ||
    isDirectory(join(dir, "supabase", "migrations"));
  return {
    dir,
    hasPackageJson: pkg !== undefined,
    ...(name === undefined ? {} : { name }),
    hasNext: deps.has("next"),
    ...(nextAppFolder === undefined ? {} : { nextAppFolder }),
    ...(tanStackRoutesFolder === undefined ? {} : { tanStackRoutesFolder }),
    hasSupabasePackage,
    hasSupabaseFolder,
    mode: hasSupabasePackage || hasSupabaseFolder ? "supabase" : "app-only",
  };
}

/**
 * How to start the app, read from its package.json scripts: "npm run dev",
 * else "npm start". Undefined when it has neither, so nothing is made up.
 */
export function startCommand(appDir: string): string | undefined {
  const scripts = readPackageJson(projectDir(appDir))?.["scripts"];
  if (typeof scripts !== "object" || scripts === null) {
    return undefined;
  }
  const named = scripts as Record<string, unknown>;
  if (typeof named["dev"] === "string") {
    return "npm run dev";
  }
  return typeof named["start"] === "string" ? "npm start" : undefined;
}

/** "start your app (npm run dev)", or "start your app" when its start command isn't known. */
export function startYourApp(appDir: string): string {
  const command = startCommand(appDir);
  return command === undefined ? "start your app" : `start your app (${command})`;
}

/**
 * A project that holds several apps (apps/server, apps/web and so on) has no
 * routes in its top folder. Says which folders inside it do, so the owner runs
 * ValidationRoom in the one they mean to test. Undefined when the top folder
 * has routes of its own, or nothing was found inside.
 */
export function nestedAppsNote(appDir: string): string | undefined {
  const dir = projectDir(appDir);
  if (discoverAppFromSource(dir).api_routes.length > 0) {
    return undefined;
  }
  // The app with the most routes first: it is the likeliest one to test.
  const nested = discoverNestedApps(dir).sort((a, b) => b.routes - a.routes);
  const first = nested[0];
  if (first === undefined) {
    return undefined;
  }
  const list = nested
    .slice(0, 6)
    .map((app) => `${app.folder} (${app.routes} ${app.routes === 1 ? "route" : "routes"})`)
    .join(", ");
  return (
    `No routes were found in ${dir} itself, but it holds more than one app: ${list}. ` +
    `Run ValidationRoom in the folder of the app you want to test, for example: cd ${first.folder}`
  );
}

export class PreflightError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreflightError";
  }
}

export interface PreflightOptions {
  command: "init" | "verify";
  appDir: string;
  /** Verify only: the contract it will read. */
  contractPath?: string;
  /** True when a Supabase URL is already set, from flags, the environment or `supabase status`. */
  supabaseFound: boolean;
  run?: CommandRunner;
}

export interface PreflightResult {
  project: ProjectInfo;
  /**
   * `app-only` when the folder has no Supabase and none was named, so init and
   * verify need no database. A Supabase URL that was passed in means `supabase`.
   */
  mode: ProjectMode;
  /** Things to tell the person that don't stop the run. */
  notes: string[];
}

/**
 * Runs before init and verify. Throws a PreflightError with one plain message
 * for the first thing that stops the run; returns notes for things that don't.
 */
export function preflight(options: PreflightOptions): PreflightResult {
  const project = describeProject(options.appDir);
  const { dir } = project;
  const notes: string[] = [];

  const mode: ProjectMode = options.supabaseFound ? "supabase" : project.mode;

  if (mode === "app-only" && !project.hasPackageJson) {
    throw new PreflightError(
      `${dir} isn't an app folder: there's no package.json and no supabase/ folder in it. ` +
        "Go to your app's folder and run this there, or pass --app-dir (app_dir in the MCP tools).",
    );
  }

  if (project.tanStackRoutesFolder !== undefined) {
    notes.push(
      `${dir} is a TanStack Start app. ValidationRoom reads the server routes in ` +
        `${project.tanStackRoutesFolder}/ and lists server functions (createServerFn), which a check ` +
        "of your own can call. It has been tested on fewer of these apps than on Next.js ones.",
    );
  } else if (mode === "app-only" && (!project.hasNext || project.nextAppFolder === undefined)) {
    notes.push(
      `${dir} isn't a Next.js App Router or TanStack Start app, so ValidationRoom reads its routes ` +
        "by pattern from the code (app.get(\"/path\") and the like). That list may be incomplete: " +
        "add any route it misses under routes: in validationroom.yaml.",
    );
  } else if (!project.hasNext || project.nextAppFolder === undefined) {
    notes.push(
      `${dir} isn't a Next.js App Router app. The database and storage checks go to Supabase ` +
        "directly and should still work, but ValidationRoom has only been tested on Next.js apps, " +
        "and it can't find this app's API routes for you.",
    );
  }

  if (
    options.command === "verify" &&
    options.contractPath !== undefined &&
    !existsSync(options.contractPath)
  ) {
    throw new PreflightError(
      `No contract at ${options.contractPath}. Run init first to draft one ` +
        "(vr_init in the MCP tools, or npx validationroom init).",
    );
  }

  if (mode === "app-only") {
    const nested = nestedAppsNote(dir);
    if (nested !== undefined) {
      notes.push(nested);
    }
    notes.unshift(
      `${dir} doesn't use Supabase, so the database tests are skipped and the app's own routes are tested.`,
    );
    return { project, mode, notes };
  }

  if (!options.supabaseFound) {
    const run = options.run ?? runCommand;
    if (run("supabase", ["--version"], dir) === undefined) {
      throw new PreflightError(
        "The Supabase CLI isn't installed: there's no `supabase` command on this machine. " +
          "ValidationRoom tests a local copy of your app's Supabase, which needs the CLI and Docker. " +
          `${supabaseCliFix(process.platform)}. Then run \`npx validationroom start\` in ${dir}.`,
      );
    }
    if (run("docker", ["info", "--format", "{{.ServerVersion}}"], dir) === undefined) {
      throw new PreflightError(
        `${dockerFix(run("docker", ["--version"], dir) !== undefined, process.platform)} ` +
          `Then run \`npx validationroom start\` in ${dir}.`,
      );
    }
    throw new PreflightError(
      `Local Supabase isn't running in ${dir}. Run \`npx validationroom start\` there, ` +
        "or pass --supabase-url, --anon-key and --db-url.",
    );
  }

  return { project, mode, notes };
}
