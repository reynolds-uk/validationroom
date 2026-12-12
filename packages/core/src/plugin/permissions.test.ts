import { describe, expect, it } from "vitest";
import type {
  HttpRequest,
  PersonaClient,
  ProbeContext,
  ScopedHttpClient,
  StorageClient,
} from "../context.js";
import { ScopeError } from "../context.js";
import { restrictContext, TargetRefusedError } from "./permissions.js";
import type { TargetKind } from "./types.js";

const OK = { status: 200, body: "ok" };

function fakeStorage(): StorageClient {
  return {
    download: async () => OK,
    downloadPublic: async () => OK,
    list: async () => OK,
    upload: async () => OK,
    remove: async () => OK,
  };
}

function fakePersona(name: string, role: PersonaClient["role"]): PersonaClient {
  return { name, userId: `${name}-id`, role, rest: async () => OK, storage: fakeStorage() };
}

function fakeHttp(baseUrl = "http://127.0.0.1:3000"): ScopedHttpClient {
  return {
    baseUrl,
    as: (persona: string) => fakeHttp(`${baseUrl}#${persona}`),
    request: async (input: HttpRequest) => ({ status: 200, headers: {}, body: input.path }),
  } as unknown as ScopedHttpClient;
}

function context(withTls = true): ProbeContext {
  return {
    personas: { vr_a: fakePersona("vr_a", "authenticated") },
    anon: fakePersona("anon", "anon"),
    http: fakeHttp(),
    seeded: [],
    ...(withTls ? { tls: { inspect: async () => ({}) } as unknown as ProbeContext["tls"] } : {}),
  };
}

function restricted(targets: TargetKind[], withTls = true): ProbeContext {
  return restrictContext(context(withTls), { targets, needsServiceRole: false }, "test-plugin");
}

describe("restrictContext", () => {
  it("passes calls through for every declared target", async () => {
    const ctx = restricted(["supabase-rest", "supabase-storage", "app-http", "public-tls"]);
    const persona = ctx.personas["vr_a"]!;

    expect(persona.name).toBe("vr_a");
    expect(persona.userId).toBe("vr_a-id");
    expect(persona.role).toBe("authenticated");
    await expect(persona.rest("expenses")).resolves.toEqual(OK);
    await expect(ctx.anon.rest("expenses")).resolves.toEqual(OK);
    await expect(persona.storage.download("b", "p")).resolves.toEqual(OK);
    await expect(persona.storage.downloadPublic("b", "p")).resolves.toEqual(OK);
    await expect(persona.storage.list("b")).resolves.toEqual(OK);
    await expect(persona.storage.upload("b", "p", "x")).resolves.toEqual(OK);
    await expect(persona.storage.remove("b", "p")).resolves.toEqual(OK);
    expect(ctx.http.baseUrl).toBe("http://127.0.0.1:3000");
    await expect(ctx.http.request({ path: "/api/x" })).resolves.toMatchObject({ status: 200 });
    const asA = ctx.http.as("vr_a");
    await expect(asA.request({ path: "/api/y" })).resolves.toMatchObject({ body: "/api/y" });
    expect(ctx.seeded).toEqual([]);
    expect(ctx.tls).toBeDefined();
  });

  it("refuses REST calls a plugin didn't declare", () => {
    const ctx = restricted(["app-http"]);
    expect(() => ctx.personas["vr_a"]!.rest("expenses")).toThrow(TargetRefusedError);
    expect(() => ctx.anon.rest("expenses")).toThrow(/did not declare the "supabase-rest"/);
  });

  it("refuses every storage call a plugin didn't declare", () => {
    const storage = restricted(["supabase-rest"]).personas["vr_a"]!.storage;
    for (const call of [
      () => storage.download("b", "p"),
      () => storage.downloadPublic("b", "p"),
      () => storage.list("b"),
      () => storage.upload("b", "p", "x"),
      () => storage.remove("b", "p"),
    ]) {
      expect(call).toThrow(/"supabase-storage"/);
    }
  });

  it("refuses app requests a plugin didn't declare, as a scope error", () => {
    const ctx = restricted(["supabase-rest"]);
    expect(() => ctx.http.request({ path: "/" })).toThrow(ScopeError);
    expect(() => ctx.http.as("vr_a")).toThrow(/"app-http"/);
  });

  it("gives TLS only to plugins that declare it, and only when the run has it", () => {
    expect(restricted(["supabase-rest"]).tls).toBeUndefined();
    expect(restricted(["public-tls"], false).tls).toBeUndefined();
    expect(restricted(["public-tls"]).tls).toBeDefined();
  });

  it("leaves seeded rows out when the run has none", () => {
    const base = context();
    const withoutSeeded: ProbeContext = {
      personas: base.personas,
      anon: base.anon,
      http: base.http,
    };
    const ctx = restrictContext(withoutSeeded, { targets: [], needsServiceRole: false }, "p");
    expect("seeded" in ctx).toBe(false);
  });
});
