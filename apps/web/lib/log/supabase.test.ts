import { describe, expect, it } from "vitest";

import { createWriteStore, LogNotConfiguredError, readLogEnv } from "./supabase";

describe("readLogEnv", () => {
  it("is undefined when the url or key is missing", () => {
    expect(readLogEnv({})).toBeUndefined();
    expect(readLogEnv({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).toBeUndefined();
    expect(readLogEnv({ NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" })).toBeUndefined();
  });

  it("treats empty variables as unset", () => {
    expect(
      readLogEnv({
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
        SUPABASE_SERVICE_ROLE_KEY: "",
      }),
    ).toBeUndefined();
  });

  it("reads the url, anon key and optional service key", () => {
    expect(
      readLogEnv({
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      }),
    ).toEqual({ url: "http://127.0.0.1:54321", anonKey: "anon" });
    expect(
      readLogEnv({
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
        SUPABASE_SERVICE_ROLE_KEY: "service",
      }),
    ).toMatchObject({ serviceRoleKey: "service" });
  });

  it("refuses to build a write store without the service key", () => {
    expect(() => createWriteStore({ url: "http://127.0.0.1:54321", anonKey: "anon" })).toThrow(
      LogNotConfiguredError,
    );
  });
});
