import { resolve } from "node:path";
import { createServer, serveStdio, type McpQuestion, type McpWorkspace } from "@validationroom/mcp";
import type { RuleQuestion } from "@validationroom/ai";
import { withCredentials } from "./credentials.js";
import { withLocalDefaults } from "./local-env.js";
import { runDoctor, runInitCommand, runVerify, cliVersion, type CliEnv } from "./main.js";
import { projectDir } from "./project.js";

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
  doctor: typeof runDoctor;
  /** Starts the app's local copy; true when it's running. */
  start?: (folder: string, write: (line: string) => void) => Promise<boolean>;
}

/**
 * Starts the local copy with the commands' own output kept off stdout, which
 * carries the MCP messages.
 */
async function startQuietly(folder: string, write: (line: string) => void): Promise<boolean> {
  const { startLocalCopy } = await import("./start.js");
  const { quietExec } = await import("./repos.js");
  return startLocalCopy(folder, write, undefined, quietExec);
}

const REAL_COMMANDS: Commands = {
  init: runInitCommand,
  verify: runVerify,
  doctor: runDoctor,
  start: startQuietly,
};

/**
 * The settings for one tool call. The MCP server starts in whatever folder the
 * client chose, so each call reads the local Supabase settings, .env and saved
 * keys for the app it names, not for the server's folder.
 */
function settingsFor(env: CliEnv, appDir: string | undefined): CliEnv {
  const dir = projectDir(resolve(appDir ?? process.cwd()));
  return withLocalDefaults(withCredentials(env).env, dir).env;
}

/**
 * Wires the MCP tools to the CLI commands. The init questions come from the
 * same runInit the terminal command uses, but the ask parks until the agent
 * answers through the MCP tool.
 */
export function createCliWorkspace(
  env: CliEnv,
  commands: Commands = REAL_COMMANDS,
  settings: (env: CliEnv, appDir: string | undefined) => CliEnv = settingsFor,
): McpWorkspace {
  return {
    folder: (appDir) => projectDir(resolve(appDir ?? process.cwd())),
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
      if (options.purpose !== undefined) {
        argv.push("--purpose", options.purpose);
      }
      if (options.users !== undefined) {
        argv.push("--users", options.users);
      }
      for (const item of options.never ?? []) {
        argv.push("--never", item);
      }
      await commands.init(argv, settings(env, options.appDir), log, async (question) =>
        ask(toMcpQuestion(question)),
      );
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
      const exitCode = await commands.verify(argv, settings(env, options.appDir), (line) =>
        output.push(line),
      );
      return { exitCode, output };
    },
    ...(commands.start === undefined
      ? {}
      : {
          start: async (options: { appDir?: string }) => {
            const output: string[] = [];
            const folder = projectDir(resolve(options.appDir ?? process.cwd()));
            const ok = await (commands.start as NonNullable<Commands["start"]>)(folder, (line) =>
              output.push(line),
            );
            return { exitCode: ok ? 0 : 1, output };
          },
        }),
    doctor: async (options) => {
      const argv = ["doctor"];
      if (options.appDir !== undefined) {
        argv.push("--app-dir", options.appDir);
      }
      const output: string[] = [];
      // Plain text: an agent reads this, not a terminal.
      const exitCode = await commands.doctor(argv, { ...env, NO_COLOR: "1" }, (line) =>
        output.push(line),
      );
      return { exitCode, output };
    },
  };
}

/** Runs the stdio MCP server until the client closes the pipe. */
export async function runMcpCommand(env: CliEnv): Promise<number> {
  await serveStdio(createServer(createCliWorkspace(env), { version: cliVersion() }));
  return 0;
}
