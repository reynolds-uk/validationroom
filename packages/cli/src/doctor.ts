import { existsSync } from "node:fs";
import { join } from "node:path";
import { remoteDataSettings } from "./app-env.js";
import { migrationProblems } from "./migrations.js";
import { readSupabaseStatus, runCommand, type CommandRunner, type Env } from "./local-env.js";
import { describeProject, SUPPORTED_STACK } from "./project.js";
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
}

/** How to get Docker going on this machine: installed but stopped, or not installed. */
export function dockerFix(installed: boolean, platform: NodeJS.Platform): string {
  if (installed) {
    return platform === "linux"
      ? "Docker is installed but not running. Start it: sudo systemctl start docker"
      : "Docker is installed but not running. Open Docker Desktop (or OrbStack) and wait until it says it's running.";
  }
  if (platform === "darwin") {
    return "Install OrbStack (brew install orbstack) or Docker Desktop (https://docs.docker.com/desktop/setup/install/mac-install/), then open it. Local Supabase runs in Docker.";
  }
  if (platform === "win32") {
    return "Install Docker Desktop (https://docs.docker.com/desktop/setup/install/windows-install/), then open it. Local Supabase runs in Docker.";
  }
  return "Install Docker Engine (https://docs.docker.com/engine/install/) and start it. Local Supabase runs in Docker.";
}

/** How to install the Supabase CLI on this machine. */
export function supabaseCliFix(platform: NodeJS.Platform): string {
  if (platform === "win32") {
    return "Install it with Scoop: scoop bucket add supabase https://github.com/supabase/scoop-bucket.git, then scoop install supabase";
  }
  return platform === "darwin"
    ? "Install it: brew install supabase/tap/supabase"
    : "Install it with Homebrew (brew install supabase/tap/supabase), or see https://supabase.com/docs/guides/local-development/cli/getting-started";
}

const AI_KEYS: [string, string][] = [
  ["ANTHROPIC_API_KEY", "Anthropic"],
  ["OPENAI_API_KEY", "OpenAI"],
  ["GOOGLE_GENERATIVE_AI_API_KEY", "Google"],
  ["AI_GATEWAY_API_KEY", "AI Gateway"],
  ["OPENROUTER_API_KEY", "OpenRouter"],
  ["OPENCODE_API_KEY", "OpenCode Zen"],
];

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
  const { cwd, env } = options;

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
  } else if (!project.hasSupabasePackage && !project.hasSupabaseFolder) {
    checks.push({
      name: "App",
      level: "fail",
      detail: `${label}: no Supabase project in ${project.dir}`,
      fix: `${SUPPORTED_STACK} If your app is in another folder, run ValidationRoom there or pass --app-dir.`,
    });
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

  // Outside an app, the app's own checks would only be noise.
  if (notAnApp) {
    checks.push(aiKeyCheck(env));
    return checks;
  }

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

  checks.push(aiKeyCheck(env));

  const appUrl = env["APP_URL"] ?? env["VR_APP_URL"] ?? "http://127.0.0.1:3000";
  const up = await appResponds(appUrl, options.fetchImpl ?? fetch);
  checks.push(
    up
      ? { name: "App server", level: "ok", detail: `responding at ${appUrl}` }
      : {
          name: "App server",
          level: "warn",
          detail: `nothing at ${appUrl}`,
          fix: "Start your app (npm run dev) before verify. Set APP_URL if it uses another port.",
        },
  );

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
  const remote = remoteDataSettings(cwd);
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

  const contract = existsSync(join(cwd, "validationroom.yaml"));
  checks.push(
    contract
      ? { name: "Contract", level: "ok", detail: "validationroom.yaml found" }
      : {
          name: "Contract",
          level: "warn",
          detail: "no validationroom.yaml yet",
          fix: "Run: npx validationroom init",
        },
  );

  return checks;
}

/** The one thing to do next, based on the checks. */
export function nextStep(checks: Check[]): string {
  const blocking = checks.find((check) => check.level === "fail");
  if (blocking !== undefined) {
    return blocking.fix ?? `Fix: ${blocking.name}`;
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

function aiKeyCheck(env: Env): Check {
  const vendors = AI_KEYS.filter(([key]) => (env[key] ?? "").length > 0).map(
    ([, label]) => label,
  );
  return vendors.length === 0
      ? {
          name: "AI key",
          level: "warn",
          detail: "none found",
          fix:
            "Run validationroom and type /connect, or add ANTHROPIC_API_KEY to .env. " +
            "OpenRouter and OpenCode Zen have free models. Without a key, init drafts rules from the schema alone; verify needs none.",
        }
      : vendors.length === 1
        ? {
            name: "AI key",
            level: "ok",
            detail: `${vendors[0] ?? ""} (add a second vendor to have it check the first)`,
          }
        : { name: "AI key", level: "ok", detail: vendors.join(" and ") };
}
