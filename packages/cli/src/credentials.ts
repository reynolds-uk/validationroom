import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Keys saved with /connect, so a person sets them once instead of per folder.
// Stored like gh and OpenCode store theirs: a JSON file only the user can read.
// The real environment wins, then these, then the app's .env files: an app's own
// key is for the app, a saved key was chosen for ValidationRoom. Never printed.

export type Env = Record<string, string | undefined>;

/** The providers /connect offers, with the environment variable each one sets. */
export const PROVIDERS = [
  { id: "anthropic", label: "Anthropic", envName: "ANTHROPIC_API_KEY", free: false },
  { id: "openai", label: "OpenAI", envName: "OPENAI_API_KEY", free: false },
  { id: "google", label: "Google (has a free tier)", envName: "GOOGLE_GENERATIVE_AI_API_KEY", free: true },
  { id: "openrouter", label: "OpenRouter (free models)", envName: "OPENROUTER_API_KEY", free: true },
  { id: "opencode", label: "OpenCode Zen (free models)", envName: "OPENCODE_API_KEY", free: true },
  { id: "gateway", label: "Vercel AI Gateway", envName: "AI_GATEWAY_API_KEY", free: false },
] as const;

export function configDir(env: Env): string {
  if (env["VR_CONFIG_DIR"]) {
    return env["VR_CONFIG_DIR"];
  }
  const base = env["XDG_CONFIG_HOME"] || join(env["HOME"] || homedir(), ".config");
  return join(base, "validationroom");
}

function credentialsPath(env: Env): string {
  return join(configDir(env), "credentials.json");
}

export function loadCredentials(env: Env): Record<string, string> {
  const path = credentialsPath(env);
  if (!existsSync(path)) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
    if (typeof parsed !== "object" || parsed === null) {
      return {};
    }
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && /^[A-Z][A-Z0-9_]*$/.test(key)) {
        values[key] = value;
      }
    }
    return values;
  } catch {
    return {};
  }
}

export function saveCredential(env: Env, envName: string, value: string): string {
  const dir = configDir(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = credentialsPath(env);
  const values = { ...loadCredentials(env), [envName]: value.trim() };
  writeFileSync(path, `${JSON.stringify(values, null, 2)}\n`, { encoding: "utf-8", mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

export function removeCredential(env: Env, envName: string): void {
  const values = loadCredentials(env);
  if (!(envName in values)) {
    return;
  }
  delete values[envName];
  const path = credentialsPath(env);
  writeFileSync(path, `${JSON.stringify(values, null, 2)}\n`, { encoding: "utf-8", mode: 0o600 });
}

/** Fills keys that are still missing from the saved credentials. */
export function withCredentials(env: Env): { env: Env; fromSaved: string[] } {
  const result: Env = { ...env };
  const fromSaved: string[] = [];
  for (const [key, value] of Object.entries(loadCredentials(env))) {
    if (!result[key]) {
      result[key] = value;
      fromSaved.push(key);
    }
  }
  return { env: result, fromSaved };
}

/** Shows that a key is set without showing the key. */
export function maskKey(value: string): string {
  return value.length <= 8 ? "set" : `…${value.slice(-4)}`;
}
