import { describe, expect, it } from "vitest";
import { discoverAuth } from "./auth.js";

function stubFetch(routes: Record<string, { status: number; body?: unknown }>): {
  fetchImpl: typeof fetch;
  calls: { url: string; apikey: string | undefined }[];
} {
  const calls: { url: string; apikey: string | undefined }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, apikey: headers["apikey"] });
    const path = new URL(url).pathname;
    const route = routes[path] ?? { status: 404 };
    return new Response(route.body === undefined ? null : JSON.stringify(route.body), {
      status: route.status,
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe("discoverAuth", () => {
  it("lists the enabled sign-in providers and checks the anon key", async () => {
    const { fetchImpl, calls } = stubFetch({
      "/auth/v1/settings": {
        status: 200,
        body: { external: { github: true, email: true, google: false } },
      },
      "/rest/v1/": { status: 200, body: {} },
    });

    const auth = await discoverAuth({
      supabaseUrl: "http://127.0.0.1:54321//",
      anonKey: "anon-test",
      fetchImpl,
    });

    expect(auth).toEqual({ anon_key_enabled: true, providers: ["email", "github"] });
    expect(calls.map((call) => call.url)).toEqual([
      "http://127.0.0.1:54321/auth/v1/settings",
      "http://127.0.0.1:54321/rest/v1/",
    ]);
    expect(calls.every((call) => call.apikey === "anon-test")).toBe(true);
  });

  it("reports a disabled anon key and no providers", async () => {
    const { fetchImpl } = stubFetch({
      "/auth/v1/settings": { status: 200, body: {} },
      "/rest/v1/": { status: 401 },
    });

    const auth = await discoverAuth({
      supabaseUrl: "http://localhost:54321",
      anonKey: "anon-test",
      fetchImpl,
    });

    expect(auth).toEqual({ anon_key_enabled: false, providers: [] });
  });

  it("says so when the auth settings can't be read", async () => {
    const { fetchImpl } = stubFetch({ "/auth/v1/settings": { status: 503 } });

    await expect(
      discoverAuth({ supabaseUrl: "http://127.0.0.1:54321", anonKey: "anon-test", fetchImpl }),
    ).rejects.toThrow(/HTTP 503/);
  });

  it("never sends the anon key anywhere but this machine", async () => {
    const { fetchImpl, calls } = stubFetch({});

    await expect(
      discoverAuth({ supabaseUrl: "https://example.supabase.co", anonKey: "anon-test", fetchImpl }),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
