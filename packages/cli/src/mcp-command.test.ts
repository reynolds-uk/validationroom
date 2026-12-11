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
      },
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
      },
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
      },
    );
    await workspace.verify({});
    expect(calls).toEqual([["verify"]]);
  });
});
