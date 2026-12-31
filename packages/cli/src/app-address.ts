import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Env } from "./local-env.js";

// Where an app answers on this machine, when nobody has said. An address that
// worked before comes first, then the port the project's own files name, then
// the usual one. Only ever a local address.

const USUAL = "http://127.0.0.1:3000";
// Some servers, Nuxt's for one, only listen on this machine's newer address (::1), which the name finds.
const USUAL_BY_NAME = "http://localhost:3000";

function read(path: string): string {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return "";
  }
}

function addressBook(env: Env): string {
  const base = env["XDG_CONFIG_HOME"] || join(env["HOME"] || homedir(), ".config");
  return join(base, "validationroom", "addresses.json");
}

function readBook(env: Env): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(read(addressBook(env)));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {};
  } catch {
    return {};
  }
}

/** True for http://localhost:5173 and the like, and nothing off this machine. */
function isLocal(url: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** The address this app last answered at, kept in the person's own config folder and not in the project. */
export function rememberedAddress(folder: string, env: Env): string | undefined {
  const url = readBook(env)[folder];
  return url !== undefined && isLocal(url) ? url : undefined;
}

/** Keeps the address for next time. Never fails a run: it only saves typing. */
export function rememberAddress(folder: string, url: string, env: Env): void {
  const book = readBook(env);
  if (book[folder] === url || !isLocal(url)) {
    return;
  }
  try {
    const path = addressBook(env);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify({ ...book, [folder]: url }, null, 2)}\n`, "utf-8");
  } catch {
    // A read-only home folder is no reason to stop.
  }
}

/** The port the project's own files give it: its script, its .env, its Vite settings, or its framework's usual one. */
function portFromFiles(folder: string): string | undefined {
  let pkg: { scripts?: Record<string, unknown>; dependencies?: object; devDependencies?: object } = {};
  try {
    pkg = (JSON.parse(read(join(folder, "package.json"))) ?? {}) as typeof pkg;
  } catch {
    // No package.json, or one that can't be read: the other files may still say.
  }
  const script = String(pkg.scripts?.["dev"] ?? pkg.scripts?.["start"] ?? "");
  const inScript = /(?:^|\s)(?:-p|--port)(?:\s+|=)(\d{2,5})\b/.exec(script) ?? /(?:^|\s)PORT=(\d{2,5})\b/.exec(script);
  if (inScript?.[1] !== undefined) {
    return inScript[1];
  }
  // `node dev.mjs`, where that file says `process.env.PORT ?? 4173` or `listen(4173)`.
  const inFile = [...script.matchAll(/(?:^|\s)([\w@./-]+\.[cm]?[jt]sx?)\b/g)]
    .map((match) => /\bPORT\s*(?:\?\?|\|\|)\s*["']?(\d{2,5})\b|\.listen\(\s*(\d{2,5})\b|\bport\s*[:=]\s*(\d{2,5})\b/i.exec(read(join(folder, match[1] as string))))
    .find((match) => match !== null);
  for (const file of [".env.development.local", ".env.local", ".env.development", ".env"]) {
    const inEnv = /^\s*PORT\s*=\s*["']?(\d{2,5})\b/m.exec(read(join(folder, file)));
    if (inEnv?.[1] !== undefined) {
      return inEnv[1];
    }
  }
  const named = inFile?.slice(1).find((port) => port !== undefined);
  if (named !== undefined) {
    return named;
  }
  let names: string[] = [];
  try {
    names = readdirSync(folder);
  } catch {
    return undefined;
  }
  const vite = names.find((name) => /^vite\.config\.[cm]?[jt]s$/.test(name));
  if (vite !== undefined) {
    return /\bport:\s*(\d{2,5})\b/.exec(read(join(folder, vite)))?.[1] ?? "5173";
  }
  const uses = { ...pkg.dependencies, ...pkg.devDependencies };
  return "astro" in uses ? "4321" : "nuxt" in uses ? "3000" : undefined;
}

/** Addresses to try, likeliest first. */
export function likelyAddresses(folder: string, env: Env): string[] {
  const remembered = rememberedAddress(folder, env);
  const port = portFromFiles(folder);
  return [
    ...new Set([
      ...(remembered === undefined ? [] : [remembered]),
      ...(port === undefined ? [] : [`http://localhost:${port}`]),
      USUAL,
      USUAL_BY_NAME,
    ]),
  ];
}

/** The address for a command that was given none. */
export function defaultAddress(folder: string, env: Env): string {
  return likelyAddresses(folder, env)[0] ?? USUAL;
}
