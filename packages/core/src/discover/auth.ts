import { assertLoopbackUrl, stripTrailingSlashes } from "../loopback.js";
import type { AuthSettings } from "../types/app-model.js";

interface AuthSettingsResponse {
  external?: Record<string, boolean>;
}

export interface DiscoverAuthOptions {
  supabaseUrl: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

/**
 * Reads the local GoTrue settings and checks whether the anon key still works
 * against PostgREST. No rows are read.
 */
export async function discoverAuth(options: DiscoverAuthOptions): Promise<AuthSettings> {
  // The anon key only ever goes to the Supabase on this machine.
  assertLoopbackUrl(options.supabaseUrl, "Supabase URL");
  const base = stripTrailingSlashes(options.supabaseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  const settingsResponse = await fetchImpl(`${base}/auth/v1/settings`, {
    headers: { apikey: options.anonKey },
    signal: AbortSignal.timeout(5000),
  });

  if (!settingsResponse.ok) {
    throw new Error(
      `Could not read auth settings from the local Supabase instance (HTTP ${settingsResponse.status}).`,
    );
  }

  const settings = (await settingsResponse.json()) as AuthSettingsResponse;
  const providers = Object.entries(settings.external ?? {})
    .filter(([, enabled]) => enabled)
    .map(([name]) => name)
    .sort();

  const restResponse = await fetchImpl(`${base}/rest/v1/`, {
    headers: { apikey: options.anonKey },
    signal: AbortSignal.timeout(5000),
  });

  return {
    anon_key_enabled: restResponse.ok,
    providers,
  };
}
