import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Keys saved with /connect, so a person sets them once instead of per folder.
// Stored like gh and OpenCode store theirs: a JSON file only the user can read.
// The real environment wins, then these, then the app's .env files: an app's own
// key is for the app, a saved key was chosen for ValidationRoom. Never printed.

export type Env = Record<string, string | undefined>;

/** The providers /connect offers, with the environment variable each one sets. */
// `where` is where a person makes a key, shown before they are asked for one.
export const PROVIDERS = [
  { id: "anthropic", name: "Anthropic", label: "Anthropic", envName: "ANTHROPIC_API_KEY", free: false, where: "console.anthropic.com, under API keys" },
  { id: "openai", name: "OpenAI", label: "OpenAI", envName: "OPENAI_API_KEY", free: false, where: "platform.openai.com/api-keys" },
  { id: "google", name: "Google", label: "Google (has a free tier)", envName: "GOOGLE_GENERATIVE_AI_API_KEY", free: true, where: "aistudio.google.com/apikey" },
  { id: "openrouter", name: "OpenRouter", label: "OpenRouter (free models)", envName: "OPENROUTER_API_KEY", free: true, where: "openrouter.ai/keys" },
  { id: "opencode", name: "OpenCode Zen", label: "OpenCode Zen (free models)", envName: "OPENCODE_API_KEY", free: true, where: "opencode.ai, under Zen" },
  { id: "gateway", name: "Vercel AI Gateway", label: "Vercel AI Gateway", envName: "AI_GATEWAY_API_KEY", free: false, where: "your Vercel dashboard, under AI Gateway" },
] as const;

export type ProviderId = (typeof PROVIDERS)[number]["id"];

/** False for what is plainly not a key: too short, or with a space in it. */
export function looksLikeKey(value: string): boolean {
  return value.length >= 20 && !/\s/.test(value);
}

export type KeyCheck = "ok" | "refused" | "unknown";

/**
 * Asks the provider whether it accepts a key, with a request that reads
 * nothing and costs nothing. "refused" only when the provider said so
 * plainly. Anything else (no network, an address that has moved, a provider
 * with no such request) is "unknown", and the key is saved as before.
 */
export async function checkKey(
  id: ProviderId,
  key: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<KeyCheck> {
  const requests: Partial<Record<ProviderId, { url: string; headers: Record<string, string> }>> = {
    anthropic: {
      url: "https://api.anthropic.com/v1/models?limit=1",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    },
    openai: { url: "https://api.openai.com/v1/models", headers: { Authorization: `Bearer ${key}` } },
    google: {
      url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      headers: { "x-goog-api-key": key },
    },
    openrouter: { url: "https://openrouter.ai/api/v1/key", headers: { Authorization: `Bearer ${key}` } },
  };
  const request = requests[id];
  if (request === undefined) {
    return "unknown";
  }
  try {
    const response = await fetchImpl(request.url, {
      headers: request.headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) {
      return "ok";
    }
    if (response.status === 401 || response.status === 403) {
      return "refused";
    }
    // Google answers a bad key with 400 and says so in the body.
    if (response.status === 400 && /api key not valid|API_KEY_INVALID/i.test(await response.text())) {
      return "refused";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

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

/**
 * The providers that plainly refuse the key that is set for them. Asked all
 * at once and briefly, so the setup screen isn't held up: a provider that
 * doesn't answer in time counts as not refused.
 */
export async function refusedProviders(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<(typeof PROVIDERS)[number][]> {
  const held = PROVIDERS.filter((provider) => (env[provider.envName] ?? "").trim().length > 0);
  const answers = await Promise.all(
    held.map((provider) => checkKey(provider.id, (env[provider.envName] ?? "").trim(), fetchImpl, 3000)),
  );
  return held.filter((_, index) => answers[index] === "refused");
}
