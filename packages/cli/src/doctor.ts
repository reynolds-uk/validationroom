import { existsSync } from "node:fs";
import { join } from "node:path";
import { MAP_FILE } from "./access-map.js";
import { likelyAddresses } from "./app-address.js";
import { remoteDataSettings, saysAppIsLocal } from "./app-env.js";
import { migrationProblems } from "./migrations.js";
import { readSupabaseStatus, runCommand, type CommandRunner, type Env } from "./local-env.js";
import { describeEyes, detectBuilderVendor, FREE_MODELS_NOTE, readAiConfig } from "@validationroom/ai";
import { refusedProviders } from "./credentials.js";
import { describeProject, nestedAppsNote, startYourApp } from "./project.js";
import { dockerFix, supabaseCliFix } from "./setup-advice.js";
import { SYMBOLS, type Style } from "./style.js";

// Checks everything a run needs and says how to fix what is missing. Used by
// `validationroom doctor` and by the welcome screen.

export type CheckLevel = "ok" | "warn" | "fail";

export interface Check {
  name: string;
  level: CheckLevel;
  detail: string;
  /** What to do about it, when the check isn't ok. */
  fix?: string;
}

export interface DoctorOptions {
  cwd: string;
  env: Env;
  run?: CommandRunner;
  /** Fetch used to see whether the app is up. */
  fetchImpl?: typeof fetch;
  nodeVersion?: string;
  /** The machine's platform, so advice names the right install command. */
  platform?: NodeJS.Platform;
  /** Ask each AI provider whether it accepts its key. Off in CI and in tests. */
  checkKeys?: boolean;
}

export { dockerFix, supabaseCliFix } from "./setup-advice.js";

async function appResponds(url: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(1500) });
    return response.status < 500;
  } catch {
    return false;
  }
}

export async function runChecks(options: DoctorOptions): Promise<Check[]> {
  const run = options.run ?? runCommand;
  const checks: Check[] = [];
  const { cwd } = options;
  // A key its provider refuses isn't a model that will take part, so it isn't counted as one.
  const refused =
    options.checkKeys === true ? await refusedProviders(options.env, options.fetchImpl ?? fetch) : [];
  const env: Env = { ...options.env };
  for (const provider of refused) {
    delete env[provider.envName];
  }
  const aiKeyCheck = (keys: Env, folder: string): Check => aiKeys(keys, folder, refused.map((provider) => provider.name));

  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const major = Number(nodeVersion.split(".")[0]);
  checks.push(
    major >= 22
      ? { name: "Node.js", level: "ok", detail: `version ${nodeVersion}` }
      : {
          name: "Node.js",
          level: "fail",
          detail: `version ${nodeVersion}`,
          fix: "Install Node 22 or later (https://nodejs.org).",
        },
  );

  // The project comes first: if ValidationRoom doesn't apply here, nothing
  // else on this list matters.
  const project = describeProject(cwd);
  const label = project.name ?? "this folder";
  const notAnApp = !project.hasPackageJson && !project.hasSupabaseFolder;
  if (notAnApp) {
    checks.push({
      name: "App",
      level: "fail",
      detail: `${project.dir} isn't an app folder (no package.json or supabase/ folder)`,
      fix:
        "Go to your app's folder (for example cd ~/code/my-app) and run ValidationRoom there. " +
        "Or run npx validationroom and type /repos to pick one of your GitHub repos.",
    });
    // Outside an app there is nothing to start, so Docker and the app's own
    // checks would only be noise.
    checks.push(aiKeyCheck(env, cwd));
    return checks;
  } else if (project.mode === "app-only") {
    const nested = nestedAppsNote(cwd);
    checks.push(
      nested === undefined
        ? {
            name: "App",
            level: "ok",
            detail: `${label}: no Supabase, so the database tests are skipped and the app's own routes are tested.`,
          }
        : { name: "App", level: "warn", detail: `${label}: no routes in this folder`, fix: nested },
    );
    // No database to start, so no Docker or Supabase lines.
    checks.push(aiKeyCheck(env, cwd));
    checks.push(await appServerCheck(env, options.fetchImpl ?? fetch, cwd));
    const hosted = remoteDataSettings(cwd, env)[0];
    if (hosted !== undefined && !saysAppIsLocal([], env)) {
      checks.push({
        name: "App data",
        level: "warn",
        detail: `${hosted.variable} in ${hosted.file} points at ${hosted.host}`,
        fix:
          "Give the app a test database on this machine and restart it. Until then verify sends " +
          "nothing to the app, so nothing reaches real data.",
      });
    }
    checks.push(mapCheck(cwd));
    checks.push(contractCheck(cwd));
    return checks;
  } else if (project.tanStackRoutesFolder !== undefined) {
    checks.push({
      name: "App",
      level: "ok",
      detail: `${label}: TanStack Start with Supabase (${project.tanStackRoutesFolder}/)`,
    });
  } else if (!project.hasNext || project.nextAppFolder === undefined) {
    checks.push({
      name: "App",
      level: "warn",
      detail: `${label}: Supabase, but not a Next.js App Router app`,
      fix:
        "The database and storage checks go to Supabase directly and should still work. " +
        "ValidationRoom has only been tested on Next.js apps, and init can't find API routes here.",
    });
  } else {
    checks.push({
      name: "App",
      level: "ok",
      detail: `${label}: Next.js with Supabase (${project.nextAppFolder}/)`,
    });
  }

  const platform = options.platform ?? process.platform;
  const dockerUp = run("docker", ["info", "--format", "{{.ServerVersion}}"], cwd) !== undefined;
  const dockerInstalled = dockerUp || run("docker", ["--version"], cwd) !== undefined;
  checks.push(
    dockerUp
      ? { name: "Docker", level: "ok", detail: "running" }
      : {
          name: "Docker",
          level: "fail",
          detail: dockerInstalled ? "installed, but not running" : "not installed",
          fix: dockerFix(dockerInstalled, platform),
        },
  );

  const supabaseCli = run("supabase", ["--version"], cwd);
  const supabase = supabaseCli === undefined ? undefined : readSupabaseStatus(cwd, run);
  // A local Supabase started elsewhere (a monorepo root, say) and named in
  // SUPABASE_URL is the one verify uses, so it counts.
  const named = env["SUPABASE_URL"] ?? "";
  const namedUp =
    supabase === undefined &&
    /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/.test(named) &&
    (await appResponds(`${named.replace(/\/$/, "")}/rest/v1/`, options.fetchImpl ?? fetch));
  if (namedUp) {
    checks.push({ name: "Supabase", level: "ok", detail: `running at ${named} (from SUPABASE_URL)` });
  } else if (supabaseCli === undefined) {
    checks.push({
      name: "Supabase",
      level: "fail",
      detail: "Supabase CLI not found",
      fix: supabaseCliFix(platform),
    });
  } else if (supabase === undefined) {
    checks.push({
      name: "Supabase",
      level: "fail",
      detail: "not running in this folder",
      fix: "Run: npx validationroom start  (in your app's folder)",
    });
  } else {
    checks.push({ name: "Supabase", level: "ok", detail: `running at ${supabase.apiUrl}` });
  }

  checks.push(aiKeyCheck(env, cwd));

  checks.push(await appServerCheck(env, options.fetchImpl ?? fetch, cwd));

  // Things in the repo that stop its migrations rebuilding the database.
  const problems = migrationProblems(cwd);
  if (problems.length > 0) {
    const first = problems[0];
    checks.push({
      name: "Migrations",
      level: "warn",
      detail:
        `${first?.file ?? ""} ${first?.problem ?? ""}` +
        (problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""),
      fix: problems.map((item) => `${item.file}: ${item.fix}`).join(" "),
    });
  }

  // An app started with its usual settings may talk to its hosted database.
  // Route tests would then reach real data, so verify skips them.
  const remote = remoteDataSettings(cwd, env);
  checks.push(
    remote.length === 0
      ? { name: "App data", level: "ok", detail: "no hosted database in the app's .env files" }
      : {
          name: "App data",
          level: "warn",
          detail: `${remote[0]?.variable ?? ""} in ${remote[0]?.file ?? ""} points at ${remote[0]?.host ?? ""}`,
          fix:
            "Run: npx validationroom use-local, then restart the app. Until then verify skips " +
            "the tests that go through the app, so nothing reaches real data.",
        },
  );

  checks.push(mapCheck(cwd));
  checks.push(contractCheck(cwd));

  return checks;
}

async function appServerCheck(env: Env, fetchImpl: typeof fetch, cwd: string): Promise<Check> {
  const named = env["APP_URL"] ?? env["VR_APP_URL"];
  const addresses = named === undefined ? likelyAddresses(cwd, env) : [named];
  let appUrl = addresses[0] ?? "";
  let responding = false;
  for (const address of addresses) {
    if (await appResponds(address, fetchImpl)) {
      appUrl = address;
      responding = true;
      break;
    }
  }
  return responding
    ? { name: "App server", level: "ok", detail: `responding at ${appUrl}` }
    : {
        name: "App server",
        level: "warn",
        detail: `nothing at ${appUrl}`,
        fix: `S${startYourApp(cwd).slice(1)} before verify. Set APP_URL if it uses another port, for example APP_URL=http://127.0.0.1:4000.`,
      };
}

function mapCheck(cwd: string): Check {
  return existsSync(join(cwd, MAP_FILE))
    ? { name: "Access map", level: "ok", detail: `${MAP_FILE} found` }
    : {
        name: "Access map",
        level: "warn",
        detail: "none yet",
        fix: "Run: npx validationroom map",
      };
}

function contractCheck(cwd: string): Check {
  return existsSync(join(cwd, "validationroom.yaml"))
    ? { name: "Contract", level: "ok", detail: "validationroom.yaml found" }
    : {
        name: "Contract",
        level: "warn",
        detail: "no validationroom.yaml yet",
        fix: "Run: npx validationroom init",
      };
}

/** The one thing to do next, based on the checks. */
export function nextStep(checks: Check[]): string {
  const blocking = checks.find((check) => check.level === "fail");
  if (blocking !== undefined) {
    return blocking.fix ?? `Fix: ${blocking.name}`;
  }
  // The map comes first: it needs no rules and no key, and says what the rules should be about.
  if (checks.find((check) => check.name === "Access map")?.level === "warn") {
    return "See who can reach what in this app: npx validationroom map";
  }
  const contract = checks.find((check) => check.name === "Contract");
  if (contract?.level !== "ok") {
    return "Draft your rules: npx validationroom init";
  }
  const server = checks.find((check) => check.name === "App server");
  if (server?.level !== "ok") {
    return server?.fix ?? "Start your app, then run: npx validationroom verify";
  }
  return "Run the checks: npx validationroom verify";
}

export function renderChecks(
  checks: Check[],
  style: Style,
  reword: (text: string) => string = (text) => text,
): string[] {
  const width = Math.max(...checks.map((check) => check.name.length));
  const lines: string[] = [];
  for (const check of checks) {
    const mark =
      check.level === "ok"
        ? style.green(SYMBOLS.pass)
        : check.level === "warn"
          ? style.amber(SYMBOLS.warn)
          : style.red(SYMBOLS.fail);
    lines.push(`  ${mark} ${check.name.padEnd(width)}  ${style.dim(check.detail)}`);
    if (check.level !== "ok" && check.fix !== undefined) {
      const indent = `    ${" ".repeat(width)}  `;
      for (const part of wrap(reword(check.fix), Math.max(40, 80 - indent.length))) {
        lines.push(`${indent}${part}`);
      }
    }
  }
  return lines;
}

/** Splits text into lines of at most `width` characters, at spaces. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    if (current.length > 0 && current.length + 1 + word.length > width) {
      lines.push(current);
      current = word;
    } else {
      current = current.length === 0 ? word : `${current} ${word}`;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines;
}

function aiKeys(env: Env, cwd: string, refused: string[]): Check {
  // Which vendors will take part, and whether any is not the one that built the app.
  const eyes = describeEyes(detectBuilderVendor({ cwd }), readAiConfig(env).vendors);
  if (refused.length > 0) {
    const names = refused.join(" and ");
    return {
      name: "AI key",
      level: "warn",
      detail: `${names} refused ${refused.length === 1 ? "its key" : "their keys"}. ${eyes.line}`,
      fix:
        `Run validationroom and type /connect to replace ${refused.length === 1 ? "it" : "them"}, ` +
        `or /disconnect to remove ${refused.length === 1 ? "it" : "them"}. ${FREE_MODELS_NOTE}`,
    };
  }
  return {
    name: "AI key",
    // No model, or only the builder's own, is worth a warning. Neither stops a run.
    level: eyes.level === "none" || eyes.level === "same" ? "warn" : "ok",
    detail: eyes.line,
    ...(eyes.advice === undefined
      ? {}
      : {
          fix:
            eyes.level === "none"
              ? `${eyes.advice} Without a key, init drafts rules from the schema alone; verify needs none.`
              : eyes.advice,
        }),
  };
}
