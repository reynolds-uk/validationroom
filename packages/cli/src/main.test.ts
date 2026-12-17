import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { main, runExport } from "./main.js";

function capture() {
  const lines: string[] = [];
  return { lines, write: (line: string) => lines.push(line) };
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("main", () => {
  it("prints the usage when there is no command", async () => {
    const out = capture();
    expect(await main([], { CI: "true" }, out.write)).toBe(0);
    const text = out.lines.join("\n");
    expect(text).toMatch(/Usage:/);
    expect(text).toContain("ValidationRoom");
    expect(text).toContain("validationroom doctor");
    expect(text).not.toContain("\u001b[");
  });

  it("prints the package version", async () => {
    const out = capture();
    expect(await main(["--version"], {}, out.write)).toBe(0);
    expect(out.lines[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("prints every option with --help", async () => {
    const out = capture();
    expect(await main(["--help"], {}, out.write)).toBe(0);
    expect(out.lines.join("\n")).toContain("--require-complete");
  });

  it("says how to make a contract when verify has none", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-main-"));
    dirs.push(dir);
    const out = capture();
    const env = {
      CI: "true",
      SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    };
    const code = await main(
      ["verify", "--contract", join(dir, "validationroom.yaml"), "--app-dir", dir],
      env,
      out.write,
      out.write,
    );
    expect(code).toBe(2);
    expect(out.lines.join("\n")).toMatch(/validationroom init/);
  });

  it("says plainly what's wrong with a contract before it runs anything", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-main-"));
    dirs.push(dir);
    const env = {
      CI: "true",
      // Port 9: nothing answers, and none of these runs gets that far.
      SUPABASE_URL: "http://127.0.0.1:9",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:9/postgres",
    };
    const rule = "  - { id: r1, type: isolation, table: public.notes, owner: user_id, operations: [select] }";
    const cases: [string, RegExp][] = [
      ["version: '0.1'\napp: [unclosed", /as YAML/],
      ["just text", /is not a contract object/],
      [`version: '0.2'\napp: { name: notes }\nrules:\n${rule}`, /must have version: "0.1"/],
      [`version: '0.1'\napp: {}\nrules:\n${rule}`, /must name the app under app.name/],
      ["version: '0.1'\napp: { name: notes }\nrules: []", /at least one rule/],
      ["version: '0.1'\napp: { name: notes }\nrules:\n  - { type: isolation }", /a rule without an id/],
      ["version: '0.1'\napp: { name: notes }\nrules:\n  - { id: r1, type: telepathy }", /rule "r1" with an unknown type/],
    ];
    for (const [text, message] of cases) {
      const contract = join(dir, "validationroom.yaml");
      writeFileSync(contract, text);
      const out = capture();
      const code = await main(["verify", "--contract", contract, "--app-dir", dir], env, out.write, out.write);
      expect(code, text).toBe(2);
      expect(out.lines.join("\n"), text).toMatch(message);
    }

    // A checks/ file that isn't YAML is named.
    writeFileSync(join(dir, "validationroom.yaml"), `version: '0.1'\napp: { name: notes }\nrules:\n${rule}`);
    mkdirSync(join(dir, "checks"));
    writeFileSync(join(dir, "checks", "broken.yaml"), "as: [unclosed");
    const out = capture();
    expect(
      await main(["verify", "--contract", join(dir, "validationroom.yaml"), "--app-dir", dir], env, out.write, out.write),
    ).toBe(2);
    expect(out.lines.join("\n")).toMatch(/Could not read checks\/broken.yaml/);
  });

  it("refuses a flag with no value, and an unknown target", async () => {
    const out = capture();
    expect(await main(["verify", "--contract"], { CI: "true" }, out.write, out.write)).toBe(2);
    expect(out.lines.join("\n")).toMatch(/--contract needs a value/);
    expect(out.lines.join("\n")).toMatch(/validationroom --help/);

    const dir = mkdtempSync(join(tmpdir(), "vr-main-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, "validationroom.yaml"),
      "version: '0.1'\napp: { name: notes }\nrules:\n  - { id: r1, type: private, tables: [public.notes] }\n",
    );
    const target = capture();
    const code = await main(
      [
        "verify",
        "--app-dir",
        dir,
        "--contract",
        join(dir, "validationroom.yaml"),
        "--supabase-url",
        "http://127.0.0.1:9",
        "--anon-key",
        "anon",
        "--service-key",
        "service",
        "--db-url",
        "postgresql://postgres:postgres@127.0.0.1:9/postgres",
        "--target",
        "space",
      ],
      { CI: "true" },
      target.write,
      target.write,
    );
    expect(code).toBe(2);
    expect(target.lines.join("\n")).toMatch(/--target must be "local" or "ci"/);
  });

  it("rejects an unknown command with the usage", async () => {
    const out = capture();
    expect(await main(["frobnicate"], {}, out.write, out.write)).toBe(2);
    expect(out.lines.join("\n")).toMatch(/unknown command "frobnicate"/);
    expect(out.lines.join("\n")).toMatch(/Usage:/);
  });

  it("asks for a receipt when publish has none", async () => {
    const out = capture();
    expect(await main(["publish"], {}, out.write, out.write)).toBe(2);
    expect(out.lines.join("\n")).toMatch(/--receipt/);
  });

  it("reads the receipt path from VALIDATIONROOM_RECEIPT", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-main-"));
    dirs.push(dir);
    const missing = join(dir, "receipt.dsse.json");

    const out = capture();
    const code = await main(["publish"], { VALIDATIONROOM_RECEIPT: missing }, out.write, out.write);

    expect(code).toBe(2);
    expect(out.lines.join("\n")).toContain(missing);
  });
});

describe("export", () => {
  function receiptFile(mode?: "app-only"): string {
    const dir = mkdtempSync(join(tmpdir(), "vr-export-"));
    dirs.push(dir);
    const path = join(dir, "receipt.json");
    writeFileSync(
      path,
      JSON.stringify({
        subject: {
          repo: "github.com/acme/notes",
          commit: "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123",
          schema_hash: `sha256:${"a".repeat(64)}`,
          contract_hash: `sha256:${"b".repeat(64)}`,
          target: "local",
        },
        expires_at: "2027-01-16T00:00:00.000Z",
        spec_version: "0.1",
        results: [
          { rule: "held", outcome: "not_reproduced" },
          { rule: "broken", outcome: "proven_fail", detail: "GET /api/notes answered anon with HTTP 200." },
        ],
        ...(mode === undefined ? {} : { mode }),
      }),
    );
    return path;
  }

  it("writes the receipt as an in-toto test-result statement, with no detail from the run", () => {
    const path = receiptFile("app-only");
    const out = capture();
    expect(runExport(["export", path], out.write)).toBe(0);
    const written = join(path, "..", "receipt.intoto.json");
    const statement = JSON.parse(readFileSync(written, "utf-8")) as Record<string, unknown>;
    expect(statement["_type"]).toBe("https://in-toto.io/Statement/v1");
    expect(statement["predicateType"]).toBe("https://in-toto.io/attestation/test-result/v0.1");
    expect(statement["predicate"]).toMatchObject({ result: "FAILED", failedTests: ["broken"], passedTests: ["held"] });
    expect(readFileSync(written, "utf-8")).not.toContain("answered anon");
    const text = out.lines.join("\n");
    expect(text).toContain("Result: FAILED (1 failed, 1 passed, 0 not tested) for commit 9f2c0a1b2c3d");
    expect(text).toContain("app-only run");
    expect(text).toContain("It isn't signed");
  });

  it("says what to do when there is no receipt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-export-"));
    dirs.push(dir);
    const out = capture();
    const errors = capture();
    expect(await main(["export", join(dir, "receipt.json")], { CI: "true" }, out.write, errors.write)).toBe(2);
    expect(errors.lines.join("\n")).toContain("Run validationroom verify first");
  });
});
