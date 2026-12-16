import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CommandRunner } from "./local-env.js";
import { describeProject, preflight, PreflightError, projectDir } from "./project.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function folder(files: Record<string, string>, folders: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-project-"));
  dirs.push(dir);
  for (const name of folders) {
    mkdirSync(join(dir, name), { recursive: true });
  }
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const NEXT_SUPABASE = JSON.stringify({
  name: "expenses",
  dependencies: { next: "15.5.29", "@supabase/supabase-js": "2.0.0" },
});
const PLAIN_NODE = JSON.stringify({ name: "dashboard", dependencies: {} });

const allUp: CommandRunner = () => "ok";
const noCli: CommandRunner = () => undefined;
const noDocker: CommandRunner = (command) => (command === "supabase" ? "2.122.0" : undefined);

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(PreflightError);
    return (error as Error).message;
  }
  throw new Error("preflight did not stop the run");
}

describe("describeProject", () => {
  it("treats the project folder, its app/ folder and its src/app/ folder as the same project", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app", "other/src/app"]);
    writeFileSync(join(dir, "other", "package.json"), NEXT_SUPABASE);
    expect(projectDir(join(dir, "app"))).toBe(dir);
    expect(projectDir(join(dir, "other", "src", "app"))).toBe(join(dir, "other"));
    expect(describeProject(dir)).toMatchObject({
      dir,
      name: "expenses",
      hasNext: true,
      nextAppFolder: "app",
      hasSupabasePackage: true,
    });
  });
});

describe("preflight", () => {
  it("lets a project with no Supabase through as app-only, with a note", () => {
    const dir = folder({ "package.json": PLAIN_NODE, "bridge.js": "" });
    const result = preflight({
      command: "init",
      appDir: dir,
      supabaseFound: false,
      run: noCli,
    });
    expect(result.mode).toBe("app-only");
    expect(result.project.mode).toBe("app-only");
    expect(result.notes[0]).toContain(`${dir} doesn't use Supabase`);
  });

  it("still asks for a contract before verifying an app with no Supabase", () => {
    const dir = folder({ "package.json": PLAIN_NODE });
    const message = messageOf(() =>
      preflight({
        command: "verify",
        appDir: dir,
        contractPath: join(dir, "validationroom.yaml"),
        supabaseFound: false,
        run: noCli,
      }),
    );
    expect(message).toContain("No contract at");
  });

  it("stops when there is no package.json and no Supabase folder, naming the folder", () => {
    const dir = folder({});
    const message = messageOf(() =>
      preflight({ command: "init", appDir: dir, supabaseFound: false, run: noCli }),
    );
    expect(message).toContain("Works on any web app running on this machine");
    expect(message).toContain(
      `No Supabase project was found in ${dir}: there's no package.json and no supabase/ folder`,
    );
  });

  it("treats a folder with a Supabase package as supabase mode", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app"]);
    expect(describeProject(dir).mode).toBe("supabase");
  });

  it("asks for init when there's no contract, before anything about Supabase", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app"]);
    const message = messageOf(() =>
      preflight({
        command: "verify",
        appDir: dir,
        contractPath: join(dir, "validationroom.yaml"),
        supabaseFound: false,
        run: noCli,
      }),
    );
    expect(message).toBe(
      `No contract at ${join(dir, "validationroom.yaml")}. Run init first to draft one ` +
        "(vr_init in the MCP tools, or npx validationroom init).",
    );
  });

  it("names a missing Supabase CLI instead of saying to run it", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app"]);
    const message = messageOf(() =>
      preflight({ command: "init", appDir: dir, supabaseFound: false, run: noCli }),
    );
    expect(message).toContain("The Supabase CLI isn't installed");
    expect(message).toContain(`run \`npx validationroom start\` in ${dir}`);
  });

  it("names Docker when the CLI is there but Docker isn't running", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app"]);
    const message = messageOf(() =>
      preflight({ command: "init", appDir: dir, supabaseFound: false, run: noDocker }),
    );
    expect(message).toMatch(/Docker|OrbStack/);
    expect(message).toContain("npx validationroom start");
  });

  it("says Supabase isn't running in the folder when the tools are there", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE }, ["app"]);
    const message = messageOf(() =>
      preflight({ command: "init", appDir: dir, supabaseFound: false, run: allUp }),
    );
    expect(message).toBe(
      `Local Supabase isn't running in ${dir}. Run \`npx validationroom start\` there, ` +
        "or pass --supabase-url, --anon-key and --db-url.",
    );
  });

  it("lets a Next.js and Supabase app through with no notes", () => {
    const dir = folder({ "package.json": NEXT_SUPABASE, "validationroom.yaml": "" }, ["app"]);
    const result = preflight({
      command: "verify",
      appDir: join(dir, "app"),
      contractPath: join(dir, "validationroom.yaml"),
      supabaseFound: true,
    });
    expect(result.project.dir).toBe(dir);
    expect(result.notes).toEqual([]);
  });

  it("lets a Supabase app that isn't Next.js through, with a note", () => {
    const dir = folder({
      "package.json": JSON.stringify({ dependencies: { "@supabase/supabase-js": "2.0.0" } }),
    });
    const result = preflight({ command: "init", appDir: dir, supabaseFound: true });
    expect(result.notes).toEqual([
      expect.stringContaining(`${dir} isn't a Next.js App Router app`),
    ]);
  });

  it("lets a TanStack Start app through with a note about server functions", () => {
    const dir = folder(
      {
        "package.json": JSON.stringify({
          dependencies: { "@supabase/supabase-js": "2.0.0", "@tanstack/react-start": "1.0.0" },
        }),
      },
      ["src/routes"],
    );
    const result = preflight({ command: "init", appDir: dir, supabaseFound: true });
    expect(result.project.tanStackRoutesFolder).toBe(join("src", "routes"));
    expect(result.notes).toEqual([expect.stringContaining("is a TanStack Start app")]);
  });

  it("trusts a Supabase URL that was passed in, even with no Supabase files in the folder", () => {
    const dir = folder({ "package.json": PLAIN_NODE });
    expect(() => preflight({ command: "init", appDir: dir, supabaseFound: true })).not.toThrow();
  });
});
