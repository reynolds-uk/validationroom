import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readSupabaseStatus, runCommand, type CommandRunner, type Env } from "./local-env.js";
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
}

const AI_KEYS: [string, string][] = [
  ["ANTHROPIC_API_KEY", "Anthropic"],
  ["OPENAI_API_KEY", "OpenAI"],
  ["GOOGLE_GENERATIVE_AI_API_KEY", "Google"],
  ["AI_GATEWAY_API_KEY", "AI Gateway"],
  ["OPENROUTER_API_KEY", "OpenRouter"],
  ["OPENCODE_API_KEY", "OpenCode Zen"],
];

function readPackageJson(cwd: string): Record<string, unknown> | undefined {
  const path = join(cwd, "package.json");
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

function dependencyNames(pkg: Record<string, unknown>): Set<string> {
  const names = new Set<string>();
  for (const field of ["dependencies", "devDependencies"]) {
    const deps = pkg[field];
    if (typeof deps === "object" && deps !== null) {
      for (const name of Object.keys(deps)) {
        names.add(name);
      }
    }
  }
  return names;
}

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

  const dockerUp = run("docker", ["info", "--format", "{{.ServerVersion}}"], cwd) !== undefined;
  checks.push(
    dockerUp
      ? { name: "Docker", level: "ok", detail: "running" }
      : {
          name: "Docker",
          level: "fail",
          detail: "not running or not installed",
          fix: "Start Docker Desktop or OrbStack. Local Supabase runs in Docker.",
        },
  );

  const supabaseCli = run("supabase", ["--version"], cwd);
  const supabase = supabaseCli === undefined ? undefined : readSupabaseStatus(cwd, run);
  if (supabaseCli === undefined) {
    checks.push({
      name: "Supabase",
      level: "fail",
      detail: "Supabase CLI not found",
      fix: "Install it: brew install supabase/tap/supabase",
    });
  } else if (supabase === undefined) {
    checks.push({
      name: "Supabase",
      level: "fail",
      detail: "not running in this folder",
      fix: "Run: supabase start  (in your app's folder)",
    });
  } else {
    checks.push({ name: "Supabase", level: "ok", detail: `running at ${supabase.apiUrl}` });
  }

  const pkg = readPackageJson(cwd);
  const deps = pkg === undefined ? new Set<string>() : dependencyNames(pkg);
  const hasNext = deps.has("next");
  const hasSupabaseClient = [...deps].some((name) => name.startsWith("@supabase/"));
  const appDir = ["app", join("src", "app")].find((dir) => existsSync(join(cwd, dir)));
  if (pkg === undefined) {
    checks.push({
      name: "App",
      level: "fail",
      detail: "no package.json here",
      fix: "Run ValidationRoom from your app's folder.",
    });
  } else if (!hasNext || appDir === undefined) {
    checks.push({
      name: "App",
      level: "fail",
      detail: hasNext ? "no app/ folder found" : "not a Next.js app",
      fix: "v0.1 supports Next.js App Router apps with a Supabase backend.",
    });
  } else {
    const name = typeof pkg["name"] === "string" ? pkg["name"] : "this app";
    checks.push(
      hasSupabaseClient
        ? { name: "App", level: "ok", detail: `${name}: Next.js with Supabase (${appDir}/)` }
        : {
            name: "App",
            level: "warn",
            detail: `${name}: Next.js, but no @supabase package found`,
            fix: "v0.1 tests Supabase-backed apps.",
          },
    );
  }

  const vendors = AI_KEYS.filter(([key]) => (env[key] ?? "").length > 0).map(
    ([, label]) => label,
  );
  checks.push(
    vendors.length === 0
      ? {
          name: "AI key",
          level: "warn",
          detail: "none found",
          fix:
            "Run validationroom and type /connect, or add ANTHROPIC_API_KEY to .env. " +
            "OpenRouter and OpenCode Zen have free models. Needed for init; verify works without.",
        }
      : vendors.length === 1
        ? {
            name: "AI key",
            level: "ok",
            detail: `${vendors[0] ?? ""} (add a second vendor to have it check the first)`,
          }
        : { name: "AI key", level: "ok", detail: vendors.join(" and ") },
  );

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

export function renderChecks(checks: Check[], style: Style): string[] {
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
      lines.push(`    ${" ".repeat(width)}  ${check.fix}`);
    }
  }
  return lines;
}
