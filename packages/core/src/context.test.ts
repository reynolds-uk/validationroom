import { describe, expect, it } from "vitest";
import { LoopbackRefusedError } from "./loopback.js";
import { ScopeError, createProbeContext } from "./context.js";

const ANON_KEY = "anon-key-for-tests";
const TOKEN = "persona-token-for-tests";

function recordingFetch() {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const response = new Response(JSON.stringify([{ ok: true }]), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response.clone();
  }) as typeof fetch;

  return { calls, impl };
}

function contextWith(impl: typeof fetch) {
  return createProbeContext({
    supabaseUrl: "http://127.0.0.1:54321",
    anonKey: ANON_KEY,
    appUrl: "http://127.0.0.1:3000",
    personas: [{ name: "vr_a", userId: "user-a", accessToken: TOKEN }],
    fetchImpl: impl,
  });
}

describe("createProbeContext", () => {
  it("refuses a hosted Supabase URL", () => {
    expect(() =>
      createProbeContext({
        supabaseUrl: "https://xyz.supabase.co",
        anonKey: ANON_KEY,
        appUrl: "http://127.0.0.1:3000",
        personas: [],
      }),
    ).toThrow(LoopbackRefusedError);
  });

  it("uploads with the content type the bucket accepts", async () => {
    const { calls, impl } = recordingFetch();
    const context = createProbeContext({
      supabaseUrl: "http://127.0.0.1:54321",
      anonKey: ANON_KEY,
      appUrl: "http://127.0.0.1:3000",
      personas: [{ name: "vr_a", userId: "user-a", accessToken: TOKEN }],
      uploadContentTypes: { photos: "image/png" },
      fetchImpl: impl,
    });
    await context.personas["vr_a"]?.storage.upload("photos", "a/b.txt", "VR-PROBE");
    await context.anon.storage.upload("notes", "a/b.txt", "VR-PROBE");
    const types = calls.map((call) => (call.init?.headers as Record<string, string>)["Content-Type"]);
    expect(types).toEqual(["image/png", "text/plain; charset=utf-8"]);
  });

  it("sends nothing to the app when the app's settings point at real data", async () => {
    let calls = 0;
    const context = createProbeContext({
      supabaseUrl: "http://127.0.0.1:54321",
      anonKey: ANON_KEY,
      appUrl: "http://127.0.0.1:3000",
      personas: [{ name: "vr_a", userId: "user-a", accessToken: TOKEN }],
      appBlocked: "Not run: the app points at real data.",
      fetchImpl: (async () => {
        calls += 1;
        return new Response("{}");
      }) as typeof fetch,
    });
    await expect(context.http.as("vr_a").request({ path: "/api/follow", method: "POST" })).rejects.toThrow(
      "Not run: the app points at real data.",
    );
    await expect(context.http.as("anon").request({ path: "/api/follow" })).rejects.toThrow(
      "Not run",
    );
    expect(calls).toBe(0);
  });

  it("refuses a deployed app URL", () => {
    expect(() =>
      createProbeContext({
        supabaseUrl: "http://127.0.0.1:54321",
        anonKey: ANON_KEY,
        appUrl: "https://example.vercel.app",
        personas: [],
      }),
    ).toThrow(LoopbackRefusedError);
  });

  it("refuses an authenticated persona without a session", () => {
    expect(() =>
      createProbeContext({
        supabaseUrl: "http://127.0.0.1:54321",
        anonKey: ANON_KEY,
        appUrl: "http://127.0.0.1:3000",
        personas: [{ name: "vr_a", userId: "user-a" }],
      }),
    ).toThrow(/session token/);
  });

  it("does not expose the keys or tokens as readable properties", () => {
    const context = contextWith(recordingFetch().impl);
    const serialised = JSON.stringify(context);

    expect(serialised).not.toContain(ANON_KEY);
    expect(serialised).not.toContain(TOKEN);
    expect(Object.keys(context.personas["vr_a"] ?? {})).not.toContain("accessToken");
  });
});

describe("persona clients", () => {
  it("calls PostgREST with the persona session and the anon key", async () => {
    const { calls, impl } = recordingFetch();
    const context = contextWith(impl);

    const result = await context.personas["vr_a"]?.rest("expenses", {
      query: "select=*",
      method: "GET",
    });

    expect(result?.status).toBe(200);
    expect(calls).toHaveLength(1);

    const call = calls[0];
    expect(call?.url).toBe("http://127.0.0.1:54321/rest/v1/expenses?select=*");
    expect(call?.init?.headers).toMatchObject({
      apikey: ANON_KEY,
      Authorization: `Bearer ${TOKEN}`,
    });
  });

  it("sends an anon request without a bearer token", async () => {
    const { calls, impl } = recordingFetch();
    const context = contextWith(impl);

    await context.anon.rest("profiles");

    expect(calls[0]?.init?.headers).toEqual({ apikey: ANON_KEY });
  });
});

describe("scoped HTTP client", () => {
  it("calls the app's own origin", async () => {
    const { calls, impl } = recordingFetch();
    const context = contextWith(impl);

    await context.http.request({ path: "/api/expenses", method: "GET" });

    expect(calls[0]?.url).toBe("http://127.0.0.1:3000/api/expenses");
  });

  it("refuses an absolute URL to another host", async () => {
    const context = contextWith(recordingFetch().impl);

    await expect(
      context.http.request({ path: "https://example.vercel.app/api/expenses" }),
    ).rejects.toThrow(ScopeError);
  });

  it("refuses a protocol-relative URL", async () => {
    const context = contextWith(recordingFetch().impl);

    await expect(context.http.request({ path: "//example.vercel.app/x" })).rejects.toThrow(
      ScopeError,
    );
  });
});

describe("supabaseSessionCookie", () => {
  it("builds the @supabase/ssr cookie for the local project", async () => {
    const { supabaseSessionCookie } = await import("./context.js");
    const payload = Buffer.from(JSON.stringify({ exp: 4102444800 })).toString("base64url");
    const cookie = supabaseSessionCookie("http://127.0.0.1:54321", `h.${payload}.s`, "user-1");
    expect(cookie.startsWith("sb-127-auth-token=base64-")).toBe(true);
    const session = JSON.parse(
      Buffer.from(cookie.split("=base64-")[1] ?? "", "base64url").toString("utf-8"),
    ) as { access_token: string; expires_at: number; user: { id: string } };
    expect(session.access_token).toBe(`h.${payload}.s`);
    expect(session.expires_at).toBe(4102444800);
    expect(session.user.id).toBe("user-1");
  });
});

describe("createProbeContext with no Supabase project", () => {
  it("reaches the app but nothing else, and says why a database call fails", async () => {
    const calls: string[] = [];
    const impl = ((input: RequestInfo | URL) => {
      calls.push(String(input));
      return Promise.resolve(new Response("ok", { status: 200 }));
    }) as typeof fetch;
    const context = createProbeContext({
      appUrl: "http://127.0.0.1:3000",
      personas: [],
      fetchImpl: impl,
    });
    expect(context.personas).toEqual({});
    expect((await context.http.request({ path: "/health" })).status).toBe(200);
    expect(calls).toEqual(["http://127.0.0.1:3000/health"]);
    await expect(context.anon.rest("notes")).rejects.toThrow(ScopeError);
    await expect(context.anon.storage.list("avatars")).rejects.toThrow(/no Supabase project/);
    expect(() => context.http.as("vr_a")).toThrow(ScopeError);
  });

  it("still refuses an app URL that isn't on this machine", () => {
    expect(() => createProbeContext({ appUrl: "https://example.com", personas: [] })).toThrow(
      LoopbackRefusedError,
    );
  });
});
