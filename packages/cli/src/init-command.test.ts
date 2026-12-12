import { describe, expect, it } from "vitest";
import { main } from "./main.js";

describe("init command", () => {
  it("doesn't stop for a missing AI key: it goes on to draft from the schema", async () => {
    const lines: string[] = [];
    const code = await main(
      ["init"],
      {
        // Port 9 (discard): nothing answers there, even when a local Supabase is running.
        SUPABASE_URL: "http://127.0.0.1:9",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
        DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:9/postgres",
      },
      (line) => lines.push(line),
      (line) => lines.push(line),
    );

    // Nothing is listening on the Supabase URL, so the run stops
    // at discovery, after the point where a missing key used to stop it.
    expect(code).toBe(2);
    expect(lines.join("\n")).not.toMatch(/AI_GATEWAY_API_KEY|Set a key/);
  });

  // With a local Supabase running (the fixtures job), there's nothing missing to report.
  it.skipIf(process.env["VR_INTEGRATION"] === "1")("says which part of local Supabase is missing", async () => {
    const lines: string[] = [];
    const code = await main(
      ["init"],
      {},
      (line) => lines.push(line),
      (line) => lines.push(line),
    );

    // This repo has a supabase/ folder, so it counts as a Supabase project;
    // what comes next depends on what this machine has installed.
    expect(code).toBe(2);
    expect(lines.join("\n")).toMatch(
      /Supabase CLI isn't installed|Docker isn't running|Local Supabase isn't running/,
    );
  });
});
