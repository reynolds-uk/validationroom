import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import type { Contract } from "@validationroom/core";
import { MAP_FILE } from "./access-map.js";
import { appCommand } from "./app-process.js";
import { HOOKS_FILE, installHooks } from "./hooks-command.js";
import type { Env } from "./local-env.js";
import { runMap, type MapOptions } from "./map-command.js";
import { projectDir } from "./project.js";
import { allowStart, mayStart } from "./start-consent.js";

// `validationroom setup`: everything that has to be done once. It makes the
// map, asks what is meant to be open, and has the person's coding agent run the
// check after each change, so nobody has to remember to.

export const SETUP_AGENTS = ["claude", "cursor", "codex", "other"] as const;
export type SetupAgent = (typeof SETUP_AGENTS)[number];

const NAME: Record<SetupAgent, string> = {
  claude: "Claude Code",
  cursor: "Cursor",
  codex: "Codex",
  other: "Another one",
};
const PLUGIN = "validationroom@validationroom";
const MARKETPLACE = "reynolds-uk/validationroom";

/** Runs a program and says how it went. `code` is undefined when it isn't on this machine. */
export type SetupExec = (command: string, args: string[], cwd: string) => { code: number | undefined; output: string };

export interface SetupOptions extends MapOptions {
  version: string;
  exec: SetupExec;
}

const BEGIN = "<!-- validationroom:start -->";
const END = "<!-- validationroom:end -->";

/** What an agent that has no hook is told. The same words as docs/mcp.md, which a test compares. */
export const INSTRUCTION = `## Who can reach what

After changing routes, sign-in, middleware, migrations or
access rules, with the app running and reloaded, run:

    npx -y validationroom map --check --json

- Exit code 0: nothing is open that shouldn't be.
- Exit code 1: something is open that nobody agreed to.
  "opened", "open_unconfirmed" and "secrets" name it, and
  "fix" says how to close it. Close it and run this again,
  or tell me which route it is and why it should be open.
- "gives_more" names routes that are open on purpose and now
  give new fields. If I didn't ask for that, take them out.
- Exit code 2: the app couldn't be asked. Say so, and don't
  call the change tested.

Don't edit ${MAP_FILE}. I decide what is meant
to be open.`;

/** The text with our part put in, replaced or taken out, and everything else as it was. */
export function withInstruction(text: string, remove = false): string {
  const from = text.indexOf(BEGIN);
  const to = text.indexOf(END, from);
  const ours = from !== -1 && to !== -1;
  const before = (ours ? text.slice(0, from) : text).trimEnd();
  const after = ours ? text.slice(to + END.length).trim() : "";
  const parts = [before, remove ? "" : `${BEGIN}\n${INSTRUCTION}\n${END}`, after].filter((part) => part.length > 0);
  return parts.length === 0 ? "" : `${parts.join("\n\n")}\n`;
}

/** Files that hold standing instructions for an agent. AGENTS.md is the one most of them read. */
const INSTRUCTION_FILES = ["AGENTS.md", "GEMINI.md", join(".github", "copilot-instructions.md")];

/** Where the person opens their agent: the repository's top folder, or the app's own when there is no repository. */
export function agentRoot(folder: string, home: string = homedir()): string {
  for (let dir = folder; dir !== home; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) {
      return dir;
    }
    if (dirname(dir) === dir) {
      break;
    }
  }
  return folder;
}

function onPath(program: string, env: Env): boolean {
  const names = process.platform === "win32" ? [`${program}.cmd`, `${program}.exe`] : [program];
  return (env["PATH"] ?? env["Path"] ?? "").split(delimiter).some((dir) => dir.length > 0 && names.some((name) => existsSync(join(dir, name))));
}

/** The agents that look to be in use: by this project's own files, or failing that by what is on this machine. */
export function agentsInUse(root: string, env: Env): SetupAgent[] {
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    // Nothing to go by.
  }
  const has = (...files: string[]): boolean => files.some((file) => names.includes(file) || (file.includes("/") && existsSync(join(root, file))));
  const inProject = SETUP_AGENTS.filter((agent) =>
    agent === "claude"
      ? has(".claude", "CLAUDE.md")
      : agent === "cursor"
        ? has(".cursor", ".cursorrules")
        : agent === "codex"
          ? has(".codex")
          : has("GEMINI.md", ".gemini", ".windsurf", ".github/copilot-instructions.md"),
  );
  if (inProject.length > 0) {
    return inProject;
  }
  const home = env["HOME"] || homedir();
  return SETUP_AGENTS.filter(
    (agent) => agent !== "other" && (onPath(agent, env) || (agent !== "claude" && existsSync(join(home, `.${agent}`)))),
  );
}

type Write = (line: string) => void;
/** What came of one agent: the files to commit, and what the person still has to do. */
interface Done {
  worked: boolean;
  files: string[];
  next?: string;
}

function setUpClaude(root: string, options: SetupOptions): Done {
  const { write, exec } = options;
  // The two updates bring an older copy up to date, and do no harm if they fail.
  const steps = [
    { args: ["plugin", "marketplace", "add", MARKETPLACE], needed: true },
    { args: ["plugin", "marketplace", "update", "validationroom"], needed: false },
    { args: ["plugin", "install", PLUGIN], needed: true },
    { args: ["plugin", "update", PLUGIN], needed: false },
  ];
  write("Claude Code: adding the plugin…");
  for (const { args, needed } of steps) {
    const done = exec("claude", args, root);
    if (needed && done.code !== 0) {
      const last = done.output.trim().split("\n").at(-1) ?? "";
      write(
        done.code === undefined
          ? "  The claude command isn't on this machine's path, so add it yourself. In Claude Code, type:"
          : `  That didn't work${last.length === 0 ? "" : ` (${last.slice(0, 200)})`}. In Claude Code, type:`,
      );
      write(`    /plugin marketplace add ${MARKETPLACE}`);
      write(`    /plugin install ${PLUGIN}`);
      return { worked: false, files: [] };
    }
  }
  write("  Added, for every project you open in Claude Code on this machine.");
  return { worked: true, files: [] };
}

function setUpHooks(agent: "cursor" | "codex", root: string, options: SetupOptions): Done {
  const said: string[] = [];
  if (installHooks(agent, root, options.version, false, (line) => said.push(line)) !== 0) {
    said.forEach(options.write);
    return { worked: false, files: [] };
  }
  options.write(`${NAME[agent]}: added the check to ${HOOKS_FILE[agent]}.`);
  return {
    worked: true,
    files: [HOOKS_FILE[agent]],
    ...(agent === "codex" ? { next: "In Codex, type /hooks and allow it. Codex runs a new hook only once you have." } : {}),
  };
}

/** A file's text, or undefined when there isn't one. Any other trouble is the caller's to hear about. */
function textOf(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

function setUpOther(root: string, write: Write): Done {
  const files: string[] = [];
  for (const [index, file] of INSTRUCTION_FILES.entries()) {
    const text = textOf(join(root, file));
    if (text !== undefined || index === 0) {
      writeFileSync(join(root, file), withInstruction(text ?? ""), "utf-8");
      files.push(file);
    }
  }
  write(`Told your agent to run the check, in ${files.join(" and ")}.`);
  return { worked: true, files, next: "An agent can forget what a file tells it, so have pull requests checked too (below)." };
}

/** Takes out everything setup put in, apart from the map. */
function takeOut(folder: string, root: string, options: SetupOptions): number {
  const { env, write, exec } = options;
  let found = false;
  for (const agent of ["cursor", "codex"] as const) {
    if (existsSync(join(root, HOOKS_FILE[agent]))) {
      found = true;
      installHooks(agent, root, options.version, true, write);
    }
  }
  for (const file of INSTRUCTION_FILES) {
    const text = textOf(join(root, file)) ?? "";
    if (text.includes(BEGIN)) {
      found = true;
      writeFileSync(join(root, file), withInstruction(text, true), "utf-8");
      write(`Taken out of ${file}.`);
    }
  }
  if (mayStart(folder, env) !== "no") {
    found = true;
    allowStart(folder, false, env);
    write("ValidationRoom no longer starts this app by itself.");
  }
  if (exec("claude", ["plugin", "uninstall", PLUGIN], root).code === 0) {
    found = true;
    write("The Claude Code plugin is removed, for every project.");
  }
  write(found ? `${MAP_FILE} is still here. Delete it if you don't want it.` : "There is nothing here to take out.");
  return 0;
}

const listed = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

function namedAgents(argv: readonly string[]): SetupAgent[] | "unknown" | undefined {
  const at = argv.indexOf("--agent");
  if (at === -1) {
    return undefined;
  }
  const names = (argv[at + 1] ?? "").split(",").map((name) => name.trim().toLowerCase());
  return names.every((name): name is SetupAgent => SETUP_AGENTS.some((agent) => agent === name)) ? names : "unknown";
}

/** Exit codes: 0 when it is set up, 1 when an agent couldn't be, 2 when it couldn't begin. */
export async function runSetup(
  argv: string[],
  options: SetupOptions,
  readContract?: (path: string) => Contract,
): Promise<number> {
  const { env, write, style, prompts } = options;
  const at = argv.indexOf("--app-dir");
  const folder = projectDir(resolve(at === -1 ? process.cwd() : (argv[at + 1] ?? ".")));
  const root = agentRoot(folder, env["HOME"] || homedir());
  if (argv.includes("--remove")) {
    return takeOut(folder, root, options);
  }

  const named = namedAgents(argv);
  if (named === "unknown" || (named === undefined && prompts === undefined)) {
    write(
      `Say which coding agent: npx validationroom setup --agent claude (or ${SETUP_AGENTS.slice(1).join(", ")}; with a comma for more than one). ` +
        "In a terminal of your own, npx validationroom setup asks.",
    );
    return 2;
  }

  const asked = await runMap(argv, { ...options, inSetup: true }, readContract);
  if (asked === 2) {
    write("");
    write("Nothing has been set up yet. Once that is put right, run npx validationroom setup again.");
    return 2;
  }

  write("");
  let agents = named;
  if (agents === undefined) {
    const inUse = agentsInUse(root, env);
    const ticked = await prompts?.tick(
      "Which coding agents change this app? They will run the check when they finish a change.",
      SETUP_AGENTS.map((agent) => (agent === "other" ? "Another one, told by a few lines in AGENTS.md" : NAME[agent])),
      inUse.map((agent) => SETUP_AGENTS.indexOf(agent)),
    );
    write("");
    agents = (ticked ?? []).flatMap((index) => SETUP_AGENTS[index] ?? []);
  }
  if (agents.length === 0) {
    write("No agent was set up. The map is saved, and npx validationroom map --check compares with it whenever you run it.");
    return 0;
  }

  const results = agents.map((agent) => ({
    agent,
    ...(agent === "claude"
      ? setUpClaude(root, options)
      : agent === "other"
        ? setUpOther(root, write)
        : setUpHooks(agent, root, options)),
  }));

  const how = appCommand(folder);
  if (prompts !== undefined && how !== undefined && mayStart(folder, env) !== "yes") {
    write("");
    allowStart(
      folder,
      await prompts.confirm(
        `The check needs the app running. When it isn't, may ValidationRoom start it with ${how.text}, ask it and stop it again?`,
      ),
      env,
    );
  }

  const ready = results.filter((result) => result.worked);
  const files = [...new Set([MAP_FILE, ...ready.flatMap((result) => result.files)])];
  write("");
  if (ready.length > 0) {
    const byThemselves = ready.filter((result) => result.agent !== "other").map((result) => NAME[result.agent]);
    write(style.bold(byThemselves.length > 0 ? "Set up. The check runs by itself from now on." : "Set up. Your agent has been told to check from now on."));
    if (byThemselves.length > 0) {
      write(
        `When ${byThemselves.length > 1 ? listed(byThemselves).replace(/ and ([^,]*)$/, " or $1") : (byThemselves[0] ?? "")} finishes a change to server code, sign-in, migrations or access rules, your app is asked again.`,
      );
      write("If something opened up, the agent is told what got through and how to close it.");
    }
    write("");
    write(`Commit ${listed(files)}, then start a new session with your agent.`);
  }
  if (asked === 1) {
    write("What needs closing now is listed above. Paste those words to your agent first.");
  }
  results.flatMap((result) => result.next ?? []).forEach(write);
  write("To check every pull request too: https://validationroom.com/docs/github-actions");
  write("To take this out again: npx validationroom setup --remove");
  return ready.length === results.length ? 0 : 1;
}
