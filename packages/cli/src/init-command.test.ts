import { describe, expect, it } from "vitest";
import { main } from "./main.js";

describe("init command", () => {
  it("asks for model keys with a clear message", async () => {
    const lines: string[] = [];
    const code = await main(
      ["init"],
      {
        SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
        DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
      },
      (line) => lines.push(line),
      (line) => lines.push(line),
    );

    expect(code).toBe(2);
    expect(lines.join("\n")).toMatch(/AI_GATEWAY_API_KEY/);
  });

  it("needs the local Supabase settings", async () => {
    const lines: string[] = [];
    const code = await main(
      ["init"],
      {},
      (line) => lines.push(line),
      (line) => lines.push(line),
    );

    expect(code).toBe(2);
    expect(lines.join("\n")).toMatch(/SUPABASE_URL/);
  });
});
