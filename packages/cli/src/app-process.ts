import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { startCommand } from "./project.js";

// Starts the person's own app with their own script, waits until it answers
// and says where. Only ever after they have agreed, and never when its
// settings point at a hosted database: the caller checks that first.

export interface RunningApp {
  url: string;
  stop: () => void;
}

const COLOUR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

/** The local address a dev server prints when it is ready, as an address that can be asked. */
export function addressIn(output: string): string | undefined {
  const match = /\b(https?):\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/i.exec(
    output.replace(COLOUR_CODES, ""),
  );
  if (match === null) {
    return undefined;
  }
  const host = match[2] === "0.0.0.0" || match[2] === "[::]" ? "127.0.0.1" : match[2];
  return `${match[1]}://${host}:${match[3]}`;
}

/** The package manager the project uses, from its lockfile here or in a folder above. */
export function packageManager(folder: string): "npm" | "pnpm" | "yarn" | "bun" {
  for (let dir = folder; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-lock.yaml"))) return "pnpm";
    if (existsSync(join(dir, "yarn.lock"))) return "yarn";
    if (existsSync(join(dir, "bun.lock")) || existsSync(join(dir, "bun.lockb"))) return "bun";
    if (existsSync(join(dir, "package-lock.json")) || dirname(dir) === dir || existsSync(join(dir, ".git"))) return "npm";
  }
}

/** The command that starts the app, or undefined when its package.json has no dev or start script. */
export function appCommand(folder: string): { command: string; args: string[]; text: string } | undefined {
  const known = startCommand(folder);
  if (known === undefined) {
    return undefined;
  }
  const script = known === "npm start" ? "start" : "dev";
  const manager = packageManager(folder);
  return { command: manager, args: ["run", script], text: `${manager} run ${script}` };
}

export async function answers(url: string, timeoutMs = 2000): Promise<boolean> {
  try {
    await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    return true;
  } catch {
    return false;
  }
}

function stopper(child: ChildProcess): () => void {
  let stopped = false;
  // The app runs in a group of its own, so stopping this program doesn't stop it.
  const cutShort = (signal: NodeJS.Signals): void => {
    stop();
    process.kill(process.pid, signal);
  };
  const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    SIGNALS.forEach((signal) => process.off(signal, cutShort));
    try {
      // The script starts the server as a child of its own, so the whole group goes.
      if (process.platform !== "win32" && child.pid !== undefined) {
        process.kill(-child.pid, "SIGTERM");
      } else {
        child.kill();
      }
    } catch {
      // Already gone.
    }
  };
  SIGNALS.forEach((signal) => process.once(signal, cutShort));
  return stop;
}

/** The port in "Server running on port 3000", for a server that prints no address. */
export function portIn(output: string): string | undefined {
  // "Port 3000 is in use" names a port where some other program answers.
  return /in use|EADDRINUSE/i.test(output) ? undefined : /\bport\s*[:=]?\s*(\d{2,5})\b/i.exec(output.replace(COLOUR_CODES, ""))?.[1];
}

/** Starts the app and resolves once it answers. Rejects with its last words when it stops or never does. */
export async function startApp(
  folder: string,
  options: {
    env?: NodeJS.ProcessEnv;
    waitMs?: number;
    /** Addresses where nothing answered a moment ago, so what answers there now is this app. */
    silent?: readonly string[];
  } = {},
): Promise<RunningApp> {
  const how = appCommand(folder);
  if (how === undefined) {
    throw new Error("The app's package.json has no dev or start script, so ValidationRoom can't start it.");
  }
  const child = spawn(how.command, how.args, {
    cwd: folder,
    env: { ...(options.env ?? process.env), BROWSER: "none", FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
    shell: process.platform === "win32",
  });
  const stop = stopper(child);
  process.once("exit", stop);
  let output = "";
  let ended = false;
  const hear = (chunk: Buffer): void => {
    output = (output + chunk.toString("utf-8")).slice(-20_000);
  };
  child.stdout.on("data", hear);
  child.stderr.on("data", hear);
  child.once("error", () => {
    ended = true;
  });
  child.once("exit", () => {
    ended = true;
  });

  const until = Date.now() + (options.waitMs ?? 90_000);
  while (Date.now() < until && !ended) {
    const url = addressIn(output);
    if (url !== undefined && (await answers(url, 30_000))) {
      return { url, stop };
    }
    if (url === undefined && !ended) {
      const port = portIn(output);
      for (const guess of [...(port === undefined ? [] : [`http://localhost:${port}`]), ...(options.silent ?? [])]) {
        if (await answers(guess, 5000)) {
          return { url: guess, stop };
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stop();
  const last = output.replace(COLOUR_CODES, "").trim().split("\n").slice(-8).join("\n");
  throw new Error(
    `${how.text} ${ended ? "stopped before the app answered" : "didn't print an address that answers"}.` +
      `${last.length === 0 ? "" : ` Its last lines:\n${last}`}\n` +
      "Start the app yourself, then run this again with APP_URL set to its address.",
  );
}
