import { describe, expect, it } from "vitest";
import { LoopbackRefusedError, assertLoopbackUrl, isLoopbackUrl } from "./loopback.js";

describe("isLoopbackUrl", () => {
  it.each([
    "http://127.0.0.1:54321",
    "https://127.0.0.1",
    "http://localhost:3000",
    "http://[::1]:54321",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  ])("accepts %s", (url) => {
    expect(isLoopbackUrl(url)).toBe(true);
  });

  it.each([
    "https://xyz.supabase.co",
    "https://example.vercel.app",
    "http://127.0.0.1.evil.example",
    "http://localhost.evil.example",
    "http://example.com/?host=127.0.0.1",
    "not-a-url",
    "ftp://127.0.0.1",
  ])("rejects %s", (url) => {
    expect(isLoopbackUrl(url)).toBe(false);
  });
});

describe("assertLoopbackUrl", () => {
  it("returns the parsed URL for a loopback target", () => {
    expect(assertLoopbackUrl("http://127.0.0.1:54321", "Supabase URL").port).toBe("54321");
  });

  it("rejects a hosted Supabase project", () => {
    expect(() => assertLoopbackUrl("https://xyz.supabase.co", "Supabase URL")).toThrow(
      LoopbackRefusedError,
    );
  });

  it("rejects a deployed app", () => {
    expect(() => assertLoopbackUrl("https://example.vercel.app", "app URL")).toThrow(
      LoopbackRefusedError,
    );
  });

  it("names the host but never the credentials", () => {
    let message = "";
    try {
      assertLoopbackUrl(
        "postgresql://postgres:hunter2@db.example.com:5432/postgres",
        "database URL",
      );
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("db.example.com");
    expect(message).not.toContain("hunter2");
    expect(message).toContain("loopback");
  });
});
