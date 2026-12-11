import { createServer, serveStdio, type McpQuestion, type McpWorkspace } from "@validationroom/mcp";
import type { RuleQuestion } from "@validationroom/ai";
import { runInitCommand, runVerify, type CliEnv } from "./main.js";

function toMcpQuestion(question: RuleQuestion): McpQuestion {
  return {
    id: question.id,
    question: question.question,
    options: question.options,
    default: question.default,
    kind: question.kind,
    ...(question.field === undefined ? {} : { field: question.field }),
  };
}

interface Commands {
  init: typeof runInitCommand;
  verify: typeof runVerify;
}

const REAL_COMMANDS: Commands = { init: runInitCommand, verify: runVerify };

/**
 * Wires the MCP tools to the CLI commands. The init questions come from the
 * same runInit the terminal command uses, but the ask parks until the agent
 * answers through the MCP tool.
 */
export function createCliWorkspace(env: CliEnv, commands: Commands = REAL_COMMANDS): McpWorkspace {
  return {
    init: async (options, ask, log) => {
      const argv = ["init"];
      if (options.appDir !== undefined) {
        argv.push("--app-dir", options.appDir);
      }
      if (options.contract !== undefined) {
        argv.push("--out", options.contract);
      }
      if (options.appName !== undefined) {
        argv.push("--app-name", options.appName);
      }
      await commands.init(argv, env, log, async (question) => ask(toMcpQuestion(question)));
    },
    verify: async (options) => {
      const argv = ["verify"];
      if (options.contract !== undefined) {
        argv.push("--contract", options.contract);
      }
      if (options.appDir !== undefined) {
        argv.push("--app-dir", options.appDir);
      }
      if (options.outDir !== undefined) {
        argv.push("--out", options.outDir);
      }
      if (options.appUrl !== undefined) {
        argv.push("--app-url", options.appUrl);
      }
      const output: string[] = [];
      const exitCode = await commands.verify(argv, env, (line) => output.push(line));
      return { exitCode, output };
    },
  };
}

/** Runs the stdio MCP server until the client closes the pipe. */
export async function runMcpCommand(env: CliEnv): Promise<number> {
  await serveStdio(createServer(createCliWorkspace(env)));
  return 0;
}
