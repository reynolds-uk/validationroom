import type { RuleQuestion } from "@validationroom/ai";
import type { McpQuestion } from "@validationroom/mcp";
import { describe, expect, it } from "vitest";
import { createCliWorkspace } from "./mcp-command.js";

const QUESTION: RuleQuestion = {
  id: "q_profiles_keep",
  ruleKey: "private:public.profiles",
  question: "Keep the private rule on public.profiles?",
  kind: "keep",
  options: ["yes", "no"],
  default: "no",
  base: { id: "profiles", type: "private", tables: ["public.profiles"] },
};

describe("MCP workspace wiring", () => {
  it("turns init options into flags and maps the question to the MCP shape", async () => {
    const calls: string[][] = [];
    const mapped: McpQuestion[] = [];
    const answers: string[] = [];
    const workspace = createCliWorkspace(
      {},
      {
        init: async (argv, _env, log, ask) => {
          calls.push(argv);
          log("init line");
          answers.push(await ask(QUESTION));
          return 0;
        },
        verify: async () => 0,
        doctor: async () => 0,
      },
      (env) => env,
    );

    await workspace.init(
      { appDir: "app", contract: "contract.yaml", appName: "demo" },
      async (question) => {
        mapped.push(question);
        return "yes";
      },
      () => {},
    );

    expect(calls).toEqual([
      ["init", "--app-dir", "app", "--out", "contract.yaml", "--app-name", "demo"],
    ]);
    expect(mapped).toEqual([
      {
        id: "q_profiles_keep",
        question: "Keep the private rule on public.profiles?",
        options: ["yes", "no"],
        default: "no",
        kind: "keep",
      },
    ]);
    expect(answers).toEqual(["yes"]);
  });

  it("passes verify options as flags and captures the output", async () => {
    const calls: string[][] = [];
    const workspace = createCliWorkspace(
      {},
      {
        init: async () => 0,
        verify: async (argv, _env, write) => {
          calls.push(argv);
          write("line one");
          return 1;
        },
        doctor: async () => 0,
      },
      (env) => env,
    );

    const result = await workspace.verify({
      contract: "contract.yaml",
      appDir: "app",
      outDir: "out",
      appUrl: "http://127.0.0.1:3000",
    });

    expect(calls).toEqual([
      [
        "verify",
        "--contract",
        "contract.yaml",
        "--app-dir",
        "app",
        "--out",
        "out",
        "--app-url",
        "http://127.0.0.1:3000",
      ],
    ]);
    expect(result).toEqual({ exitCode: 1, output: ["line one"] });
  });

  it("passes no flags when no options are given", async () => {
    const calls: string[][] = [];
    const workspace = createCliWorkspace(
      {},
      {
        init: async () => 0,
        verify: async (argv) => {
          calls.push(argv);
          return 0;
        },
        doctor: async () => 0,
      },
      (env) => env,
    );
    await workspace.verify({});
    expect(calls).toEqual([["verify"]]);
  });

  it("reads each call's settings for the app it names, not the server's folder", async () => {
    const seen: (string | undefined)[] = [];
    const workspace = createCliWorkspace(
      { BASE: "1" },
      {
        init: async () => 0,
        verify: async (_argv, env) => {
          seen.push(env["FROM"]);
          return 0;
        },
        doctor: async () => 0,
      },
      (env, appDir) => ({ ...env, FROM: appDir ?? "server folder" }),
    );
    await workspace.verify({ appDir: "/projects/expenses" });
    await workspace.verify({});
    expect(seen).toEqual(["/projects/expenses", "server folder"]);
  });

  it("runs doctor for the named app, in plain text", async () => {
    const calls: { argv: string[]; colour: string | undefined }[] = [];
    const workspace = createCliWorkspace(
      {},
      {
        init: async () => 0,
        verify: async () => 0,
        doctor: async (argv, env, write) => {
          calls.push({ argv, colour: env["NO_COLOR"] });
          write("ValidationRoom doctor: /projects/expenses");
          return 1;
        },
      },
      (env) => env,
    );
    const result = await workspace.doctor({ appDir: "/projects/expenses" });
    expect(calls).toEqual([{ argv: ["doctor", "--app-dir", "/projects/expenses"], colour: "1" }]);
    expect(result).toEqual({ exitCode: 1, output: ["ValidationRoom doctor: /projects/expenses"] });
  });

  it("starts the local copy for the named app, and only offers it when it can", async () => {
    const seen: string[] = [];
    const workspace = createCliWorkspace(
      {},
      {
        init: async () => 0,
        verify: async () => 0,
        doctor: async () => 0,
        start: async (folder, write) => {
          seen.push(folder);
          write("All 3 migrations applied as written.");
          return true;
        },
      },
      (env) => env,
    );
    expect(await workspace.start?.({ appDir: "/projects/expenses" })).toEqual({
      exitCode: 0,
      output: ["All 3 migrations applied as written."],
    });
    expect(seen).toEqual(["/projects/expenses"]);

    const without = createCliWorkspace(
      {},
      { init: async () => 0, verify: async () => 0, doctor: async () => 0 },
      (env) => env,
    );
    expect(without.start).toBeUndefined();
    expect(createCliWorkspace({}, undefined, (env) => env).start).toBeDefined();
  });

  it("says which folder an app_dir means", () => {
    const workspace = createCliWorkspace({}, undefined, (env) => env);
    expect(workspace.folder("/projects/expenses")).toBe("/projects/expenses");
  });

  const quiet = { init: async () => 0, verify: async () => 0, doctor: async () => 0 };

  it("asks the person about the map in a form, and never starts the app or answers for them", async () => {
    const seen: unknown[] = [];
    const workspace = createCliWorkspace(
      {},
      {
        ...quiet,
        map: async (argv, options) => {
          seen.push(argv, options.agentLastLine, await options.prompts?.confirm("Start it?"));
          seen.push(await options.prompts?.tick("Which?", ["GET /api/a  answered with id", "GET /api/b  answered with email"]));
          options.write("the map");
          return 1;
        },
      },
      (env) => env,
    );
    const titles: string[] = [];
    const result = await workspace.map?.({ appDir: "app", appUrl: "http://localhost:5173" }, async (_message, questions) => {
      titles.push(...questions.map((question) => `${question.title}|${question.detail ?? ""}|${question.default}`));
      return { "0": false, "1": true };
    });
    expect(seen).toEqual([["map", "--app-dir", "app", "--app-url", "http://localhost:5173"], "Then call vr_map again.", false, [1]]);
    expect(titles).toEqual(["GET /api/a|answered with id|false", "GET /api/b|answered with email|false"]);
    expect(result).toEqual({ exitCode: 1, output: ["the map"] });
  });

  it("without a form, tells the agent to send the person to their terminal", async () => {
    const workspace = createCliWorkspace(
      {},
      { ...quiet, map: async (_argv, options) => (options.prompts === undefined ? 1 : 0) },
      (env) => env,
    );
    const result = await workspace.map?.({});
    expect(result?.output.join("\n")).toContain("npx validationroom map in their own terminal");
    expect(result?.output.join("\n")).toContain("Don't edit validationroom.map.json");
  });

  it("puts the agent's rules to the person together, ticked, and turns unticked into no", async () => {
    const answers: unknown[] = [];
    const workspace = createCliWorkspace(
      {},
      {
        ...quiet,
        init: async (argv, _env, _write, _ask, _prompt, agent) => {
          answers.push(argv, agent?.rules, await agent?.askTogether?.([QUESTION]));
          return 0;
        },
      },
      (env) => env,
    );
    await workspace.propose?.({ purpose: "notes" }, [{ id: "a" }], async () => "yes", () => undefined, async (_message, questions) =>
      Object.fromEntries(questions.map((question) => [question.id, !question.default])),
    );
    expect(answers).toEqual([["init", "--purpose", "notes"], [{ id: "a" }], { q_profiles_keep: "no" }]);
  });
});
