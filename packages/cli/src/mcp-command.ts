import { join, resolve } from "node:path";
import { createServer, serveStdio, type AskPerson, type InitOptions, type McpQuestion, type McpWorkspace } from "@validationroom/mcp";
import type { RuleQuestion } from "@validationroom/ai";
import { withCredentials } from "./credentials.js";
import { withLocalDefaults } from "./local-env.js";
import { contractAt, rulesBrief, runDoctor, runInitCommand, runVerify, cliVersion, type CliEnv } from "./main.js";
import { MAP_FILE } from "./access-map.js";
import { runMap, type MapPrompts } from "./map-command.js";
import { projectDir } from "./project.js";
import { makeStyle } from "./style.js";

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
  map?: typeof runMap;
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
  map: runMap,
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

/** The init flags for what the agent passed. */
function initFlags(options: InitOptions): string[] {
  const argv = ["init"];
  if (options.appDir !== undefined) {
    argv.push("--app-dir", options.appDir);
  }
  const contract = contractFor(options.appDir, options.contract);
  if (contract !== undefined) {
    argv.push("--out", contract);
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
  return argv;
}

/** The contract sits in the app's own folder, which isn't always the server's. */
function contractFor(appDir: string | undefined, contract: string | undefined): string | undefined {
  return contract ?? (appDir === undefined ? undefined : join(projectDir(resolve(appDir)), "validationroom.yaml"));
}

/** At most this many in one form; the rest are asked about next time. */
const FORM_MOST = 20;

/** The map's questions, put to the person in a form. Starting the app is left to the agent. */
function promptsFor(askPerson: AskPerson): MapPrompts {
  return {
    confirm: async () => false,
    tick: async (question, choices) => {
      const shown = choices.slice(0, FORM_MOST);
      const given = await askPerson(
        question,
        shown.map((choice, index) => {
          const [way = choice, ...rest] = choice.split("  ");
          return { id: String(index), title: way, detail: rest.join(" "), default: false };
        }),
      );
      return given === undefined ? undefined : shown.flatMap((_choice, index) => (given[String(index)] === true ? [index] : []));
    },
  };
}

const ASK_IN_TERMINAL =
  "Ask the user which of these are meant to be open. They say so by running npx validationroom map in their own terminal. " +
  `Don't edit ${MAP_FILE} for them.`;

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
      const argv = initFlags(options);
      await commands.init(argv, settings(env, options.appDir), log, async (question) =>
        ask(toMcpQuestion(question)),
      );
    },
    verify: async (options) => {
      const argv = ["verify"];
      const contract = contractFor(options.appDir, options.contract);
      if (contract !== undefined) {
        argv.push("--contract", contract);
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
    rulesBrief: async (options) => rulesBrief(initFlags(options), settings(env, options.appDir)),
    propose: async (options, rules, ask, log, askPerson, auth) => {
      await commands.init(
        initFlags(options),
        settings(env, options.appDir),
        log,
        async (question) => ask(toMcpQuestion(question)),
        undefined,
        {
          rules,
          ...(auth === undefined ? {} : { auth }),
          ...(askPerson === undefined
            ? {}
            : {
                askTogether: async (questions) => {
                  // Only yes or no fits a tick box. Anything else is asked on its own.
                  const keep = questions.filter((question) => question.kind === "keep").slice(0, FORM_MOST);
                  const given = await askPerson(
                    "Your coding agent suggests these rules for your app. Untick any that shouldn't always be true.",
                    keep.map((question) => ({
                      id: question.id,
                      title: question.base.plain ?? question.base.id,
                      detail: question.ruleKey.slice(question.ruleKey.indexOf(":") + 1),
                      default: true,
                    })),
                  );
                  return given === undefined
                    ? undefined
                    : Object.fromEntries(Object.entries(given).map(([id, yes]) => [id, yes ? "yes" : "no"]));
                },
              }),
        },
      );
    },
    ...(commands.map === undefined
      ? {}
      : {
          map: async (options, askPerson) => {
            const argv = ["map"];
            if (options.appDir !== undefined) {
              argv.push("--app-dir", options.appDir);
            }
            if (options.appUrl !== undefined) {
              argv.push("--app-url", options.appUrl);
            }
            const output: string[] = [];
            const exitCode = await (commands.map as NonNullable<Commands["map"]>)(
              argv,
              {
                env: settings(env, options.appDir),
                write: (line) => output.push(line),
                style: makeStyle(false),
                agentLastLine: "Then call vr_map again.",
                ...(askPerson === undefined ? {} : { prompts: promptsFor(askPerson) }),
              },
              contractAt,
            );
            if (exitCode === 1 && askPerson === undefined) {
              output.push("", ASK_IN_TERMINAL);
            }
            return { exitCode, output };
          },
        }),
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
