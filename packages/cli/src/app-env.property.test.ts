import fc from "fast-check";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { remoteDataSettings } from "./app-env.js";

// The guard that stops tests going through an app that points at real data.
// Generated .env files: every way of writing a remote address must be caught.

const VARIABLES = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "DATABASE_URL",
  "POSTGRES_URL",
  "DIRECT_URL",
];
const FILES = [".env.development.local", ".env.local", ".env.development", ".env"];
const remoteDomain = fc
  .domain()
  .filter((domain) => !["localhost", "127.0.0.1"].includes(domain.toLowerCase()));

function line(variable: string, value: string, style: number): string {
  switch (style) {
    case 0:
      return `${variable}=${value}`;
    case 1:
      return `${variable}="${value}"`;
    case 2:
      return `${variable}='${value}'`;
    case 3:
      return `export ${variable} = ${value}`;
    default:
      return `${variable}=${value} # the hosted one`;
  }
}

function withApp(files: Record<string, string>, check: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "vr-env-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(dir, name), text);
    }
    check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("app data settings, on generated .env files", () => {
  it("catches a remote address however it is written", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VARIABLES),
        fc.constantFrom(...FILES),
        remoteDomain,
        fc.integer({ min: 0, max: 4 }),
        fc.constantFrom("https", "postgresql"),
        (variable, file, host, style, scheme) => {
          const value =
            scheme === "https" ? `https://${host}` : `postgresql://postgres:pw@${host}:5432/postgres`;
          withApp({ [file]: `# settings\n${line(variable, value, style)}\n` }, (dir) => {
            const remote = remoteDataSettings(dir);
            expect(remote.map((setting) => setting.variable)).toEqual([variable]);
            expect(remote[0]?.host).toBe(host.toLowerCase());
          });
        },
      ),
      { numRuns: 200 },
    );
  });

  it("lets local addresses through, and a local file the dev server reads first wins", () => {
    fc.assert(
      fc.property(fc.constantFrom(...VARIABLES), remoteDomain, (variable, host) => {
        withApp(
          {
            ".env.development.local": `${variable}=http://127.0.0.1:54321\n`,
            ".env": `${variable}=https://${host}\n`,
          },
          (dir) => {
            expect(remoteDataSettings(dir)).toEqual([]);
          },
        );
      }),
      { numRuns: 100 },
    );
  });
});
