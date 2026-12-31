import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface, type Interface } from "node:readline/promises";
import { Writable, type Readable } from "node:stream";
import {
  DEFAULT_MODELS,
  describeEyes,
  detectBuilderVendor,
  readAiConfig,
  type RuleQuestion,
} from "@validationroom/ai";
import {
  checkKey,
  loadCredentials,
  looksLikeKey,
  maskKey,
  PROVIDERS,
  removeCredential,
  saveCredential,
  withCredentials,
  type Env,
} from "./credentials.js";
import { runChecklist, runMenu, type MenuKey } from "./menu.js";
import { forShell } from "./shell-words.js";
import { withLocalDefaults } from "./local-env.js";
import { renderResults } from "./results.js";
import { renderSurface, type WayIn } from "./surface.js";
import type { Style } from "./style.js";
import { isRecord, promptLine } from "./util.js";
import type { RunningApp } from "./app-process.js";
import type { MapPrompts } from "./map-command.js";
import type { Contract, RuleResult } from "@validationroom/core";

// The interactive session: `validationroom` on a terminal ends up here. Slash
// commands, as in OpenCode and Claude Code. Every command calls the same code
// as the plain CLI command, so the shell adds no behaviour of its own.

type Write = (line: string) => void;
type Ask = (question: RuleQuestion) => Promise<string>;

export interface ShellCommands {
  doctor: (argv: string[], env: Env, write: Write) => Promise<number>;
  init: (
    argv: string[],
    env: Env,
    write: Write,
    ask: Ask,
    prompt?: (question: string) => Promise<string>,
  ) => Promise<number>;
  verify: (argv: string[], env: Env, write: Write) => Promise<number>;
  /** Unit C: list and open GitHub repos. Returns the folder to move into. */
  repos?: (argv: string[], env: Env, write: Write, choose: Choose) => Promise<string | undefined>;
  /** Prints the app's passport. */
  passport?: (argv: string[], env: Env, write: Write) => number;
  /** Starts the local copy of the app's database (start.ts). */
  start?: (folder: string, write: Write, choose: Choose) => Promise<boolean>;
  /** Asks the app who can reach what (map-command.ts). */
  map?: (argv: string[], env: Env, write: Write, prompts: MapPrompts | undefined, onStarted: (app: RunningApp) => void) => Promise<number>;
  /** Makes the map and has the person's coding agent keep checking it (setup-command.ts). */
  setup?: (argv: string[], env: Env, write: Write, prompts: MapPrompts | undefined) => Promise<number>;
  /** Reads a contract file the same way the CLI does. */
  readContract: (path: string) => Contract;
}

export type Choose = (prompt: string, options: string[]) => Promise<number | undefined>;

export interface ShellOptions {
  env: Env;
  commands: ShellCommands;
  style: Style;
  input?: Readable;
  output?: Writable;
  /** Offer the map before the first prompt: an app that doesn't have one yet. */
  offerMap?: boolean;
  /** False in tests: no prompt redraws or key hiding. */
  terminal?: boolean;
}

export const SHELL_COMMANDS: [string, string][] = [
  ["/demo", "see it catch a missing sign-in check in a small app of ours"],
  ["/setup", "make the map, then have your coding agent check each change"],
  ["/map", "ask the app who can reach what, and what changed"],
  ["/doctor", "check your setup"],
  ["/start", "start a local copy of the app's database from its migrations"],
  ["/use-local", "point the app's dev server at the local Supabase"],
  ["/init", "read the app and draft its rules"],
  ["/verify", "run the checks (add --require-complete for CI-style strictness)"],
  ["/report", "show the last run's results again"],
  ["/passport", "the app's record: where it stands and every run"],
  ["/pqc <site>", "does a live site offer post-quantum key exchange"],
  ["/models", "show the AI models in use"],
  ["/connect", "add an AI key (saved for next time)"],
  ["/disconnect", "remove a saved AI key"],
  ["/repos", "pick one of your GitHub repos to test"],
  ["/cd <folder>", "test a different app folder"],
  ["/help", "show these commands"],
  ["/exit", "leave"],
];

const NAMES = SHELL_COMMANDS.map(([name]) => name.split(" ")[0] ?? name);

/** Words people type for "run the checks". They always get /verify. */
const VERIFY_WORDS = new Set(["/validate", "/test", "/check", "/run"]);

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(
        (previous[column] ?? 0) + 1,
        (current[column - 1] ?? 0) + 1,
        (previous[column - 1] ?? 0) + cost,
      );
    }
    previous = current;
  }
  return previous[right.length] ?? 0;
}

/**
 * The command a mistyped one most likely meant: /verify for the words people
 * use for it, otherwise the nearest known command within 3 edits.
 */
export function suggestCommand(typed: string): string | undefined {
  const name = typed.toLowerCase();
  if (VERIFY_WORDS.has(name)) {
    return "/verify";
  }
  let best: { name: string; distance: number } | undefined;
  for (const known of NAMES) {
    const distance = editDistance(name, known);
    if (distance <= 3 && (best === undefined || distance < best.distance)) {
      best = { name: known, distance };
    }
  }
  return best?.name;
}

function settings(env: Env): Env {
  // VR_SHELL tells the commands they're inside the session, for their advice.
  return { ...withLocalDefaults(withCredentials(env).env, process.cwd()).env, VR_SHELL: "1" };
}

export async function runShell(options: ShellOptions): Promise<number> {
  const { env, commands, style } = options;
  const output = options.output ?? process.stdout;
  const write: Write = (line) => {
    output.write(`${line}\n`);
  };
  // What the commands print, with command-line advice turned into /commands.
  const says: Write = (line) => write(forShell(line));
  const terminal = options.terminal ?? true;
  // readline echoes what is typed through this stream, so muting it hides a
  // key as it is pasted. Public API only: no readline internals.
  const echo = new MutableOutput(output);
  const rl = createInterface({
    input: options.input ?? process.stdin,
    output: echo,
    terminal,
    completer: (line: string): [string[], string] => {
      const hits = NAMES.filter((name) => name.startsWith(line));
      return [hits.length > 0 ? hits : NAMES, line];
    },
  });

  const input = options.input ?? process.stdin;
  // A person at a real terminal, where keys can be read one at a time.
  const interactive = terminal && input === process.stdin && process.stdin.isTTY === true;
  const readLine = createLineReader(rl, interactive);

  // Key presses, for menus and for Esc. readline already reads the keyboard a
  // key at a time and announces each one on the input stream.
  const onKey = (listener: (key: MenuKey) => void): (() => void) => {
    const heard = (text: string | undefined, key: MenuKey | undefined): void => {
      listener({ name: key?.name, sequence: text ?? key?.sequence, ctrl: key?.ctrl });
    };
    input.on("keypress", heard);
    return () => {
      input.off("keypress", heard);
    };
  };
  // While a menu or a hidden question owns the keyboard, readline still sees
  // the keys. Its echo is hidden, and whatever it gathered is thrown away.
  const quietly = async <T>(work: () => Promise<T>): Promise<T> => {
    readLine.hold(true);
    echo.muted = true;
    try {
      return await work();
    } finally {
      rl.write(null, { ctrl: true, name: "u" });
      echo.muted = false;
      readLine.hold(false);
    }
  };

  const menuTerminal = {
    onKey,
    show: (text: string) => echo.show(text),
    get rows() {
      return process.stdout.rows;
    },
    get columns() {
      return process.stdout.columns;
    },
  };
  const paint = {
    current: (text: string) => style.green(text),
    other: (text: string) => text,
    dim: (text: string) => style.dim(text),
  };

  const ask: Ask = async (question) => {
    if (interactive && question.options.length > 0) {
      // The usual answer is the line it starts on. Esc takes the usual answer.
      const picked = await quietly(() =>
        runMenu(menuTerminal, question.question, question.options, paint, question.options.indexOf(question.default)),
      );
      return picked === undefined ? "" : (question.options[picked] ?? "");
    }
    return (
      (await readLine(
      `${question.question}\n  ${question.options.join(" / ")} (default: ${question.default}): `,
        true,
      )) ?? ""
    );
  };

  const choose: Choose = async (prompt, choices) => {
    if (interactive) {
      // Arrow keys at a real terminal. "(number)" in a prompt is for the typed list below.
      return quietly(() => runMenu(menuTerminal, prompt.replace(/\s*\(number\)\s*$/, ""), choices, paint));
    }
    choices.forEach((choice, index) => write(`  ${String(index + 1).padStart(2)}. ${choice}`));
    const answer = ((await readLine(`${prompt} `)) ?? "").trim();
    const number = Number(answer);
    return Number.isInteger(number) && number >= 1 && number <= choices.length
      ? number - 1
      : undefined;
  };

  // The app /map started, if it did. It keeps running so /verify can use it.
  let running: { app: RunningApp; folder: string } | undefined;
  const stopApp = (): void => {
    running?.app.stop();
    if (running !== undefined && env["APP_URL"] === running.app.url) {
      delete env["APP_URL"];
    }
    running = undefined;
  };
  const prompts: MapPrompts | undefined = interactive
    ? {
        confirm: async (question) => (await choose(question, ["yes", "no"])) === 0,
        tick: (question, choices, ticked) => quietly(() => runChecklist(menuTerminal, question, choices, paint, ticked)),
      }
    : undefined;
  const map = async (args: string[]): Promise<void> => {
    if (commands.map === undefined) {
      write("The map isn't available in this build.");
      return;
    }
    await commands.map(["map", ...args], settings(env), says, prompts, (app) => {
      stopApp();
      running = { app, folder: process.cwd() };
      env["APP_URL"] = app.url;
      write(style.dim(`The app stays running at ${app.url} until you leave this session.`));
    });
  };

  if (interactive && options.offerMap === true) {
    if ((await choose("See who can reach what in this app now? It takes about a minute and needs no AI key.", ["yes", "not now"])) === 0) {
      try {
        await map([]);
      } catch (error) {
        write(style.red(error instanceof Error ? error.message : String(error)));
      }
      write("");
    }
  }

  write(style.dim("Type a command, or /help. Tab completes."));
  for (;;) {
    const read = await readLine(`${style.green("vr")} ${style.dim("›")} `);
    if (read === undefined) {
      break;
    }
    // People type what the welcome showed them ("validationroom init",
    // "npx validationroom", "vr shell"), so the program's own name is dropped.
    const line = withoutProgramName(read.trim());
    if (line.length === 0) {
      if (read.trim().length > 0) {
        write("You're already in ValidationRoom. Type a command such as /init, or /help for the list.");
      }
      continue;
    }
    const [typed = "", ...args] = line.split(/\s+/);
    const rawName = typed.toLowerCase();
    const name = rawName.startsWith("/") ? rawName : `/${rawName}`;
    if (name === "/shell") {
      write("You're already in ValidationRoom. Type a command such as /init, or /help for the list.");
      continue;
    }

    try {
      if (name === "/exit" || name === "/quit" || name === "/q") {
        break;
      }
      if (name === "/help" || name === "/?") {
        printHelp(write, style);
      } else if (name === "/doctor") {
        await commands.doctor(["doctor", ...args], settings(env), says);
      } else if (name === "/demo") {
        const { runDemo } = await import("./demo-command.js");
        await runDemo({
          write: says,
          style,
          ...(interactive ? { pause: async (question: string) => (await readLine(`${question} `, true)) !== undefined } : {}),
        });
      } else if (name === "/setup") {
        if (commands.setup === undefined) {
          write("Setup isn't available in this build.");
        } else {
          await commands.setup(["setup", ...args], settings(env), says, prompts);
        }
      } else if (name === "/map") {
        await map(args);
      } else if (name === "/start") {
        if (commands.start === undefined) {
          const { afterStart, startLocalCopy } = await import("./start.js");
          const { realExec } = await import("./repos.js");
          if (await startLocalCopy(process.cwd(), write, choose, realExec)) {
            afterStart(process.cwd()).forEach(says);
          }
        } else {
          await commands.start(process.cwd(), write, choose);
        }
      } else if (name === "/use-local") {
        const { runUseLocal } = await import("./use-local.js");
        runUseLocal(process.cwd(), write);
      } else if (name === "/init") {
        await commands.init(["init", ...args], settings(env), says, ask, async (question) =>
          (await readLine(promptLine(question), true)) ?? "",
        );
      } else if (name === "/verify") {
        await commands.verify(["verify", ...args], settings(env), says);
      } else if (name === "/pqc") {
        const { runPqc } = await import("./pqc.js");
        await runPqc(["pqc", ...args], write, style);
      } else if (name === "/passport") {
        if (commands.passport === undefined) {
          write("The passport isn't available in this build.");
        } else {
          commands.passport(["passport", ...args], env, says);
        }
      } else if (name === "/report") {
        printReport(write, style, commands);
      } else if (name === "/models") {
        printModels(write, style, settings(env));
      } else if (name === "/connect") {
        await connect(write, style, env, echo, readLine, choose, interactive ? onKey : undefined);
      } else if (name === "/disconnect") {
        await disconnect(write, env, choose);
      } else if (name === "/cd") {
        changeFolder(args.join(" "), write);
        if (running !== undefined && running.folder !== process.cwd()) {
          // It belongs to the folder just left.
          stopApp();
        }
      } else if (name === "/repos") {
        if (commands.repos === undefined) {
          write("Repo picking isn't available in this build.");
        } else {
          const folder = await commands.repos(["repos", ...args], settings(env), write, choose);
          if (folder !== undefined) {
            changeFolder(folder, write);
          }
        }
      } else {
        const suggestion = rawName.startsWith("/") ? suggestCommand(name) : undefined;
        write(
          rawName.startsWith("/")
            ? `Unknown command ${name}.${suggestion === undefined ? "" : ` Did you mean ${suggestion}?`} Type /help for the list.`
            : "That isn't a ValidationRoom command. To run it in your terminal, type /exit first.",
        );
      }
    } catch (error) {
      write(style.red(error instanceof Error ? error.message : String(error)));
    }
  }

  stopApp();
  rl.close();
  write(style.dim("Bye."));
  return 0;
}

function printHelp(write: Write, style: Style): void {
  const width = Math.max(...SHELL_COMMANDS.map(([name]) => name.length));
  for (const [name, text] of SHELL_COMMANDS) {
    write(`  ${name.padEnd(width)}  ${style.dim(text)}`);
  }
}

function changeFolder(target: string, write: Write): void {
  if (target.length === 0) {
    write(`Testing ${process.cwd()}`);
    return;
  }
  const folder = resolve(target.replace(/^~(?=$|\/)/, process.env["HOME"] ?? "~"));
  if (!existsSync(folder)) {
    write(`No folder at ${folder}.`);
    return;
  }
  process.chdir(folder);
  write(`Now testing ${folder}`);
}

function printReport(write: Write, style: Style, commands: ShellCommands): void {
  const receiptPath = join(process.cwd(), ".validationroom", "receipt.json");
  const contractPath = join(process.cwd(), "validationroom.yaml");
  if (!existsSync(receiptPath) || !existsSync(contractPath)) {
    write("No run here yet. Use /verify first.");
    return;
  }
  const receipt: unknown = JSON.parse(readFileSync(receiptPath, "utf-8"));
  const results =
    isRecord(receipt) && Array.isArray(receipt["results"])
      ? (receipt["results"] as RuleResult[])
      : [];
  let waysIn: WayIn[] = [];
  try {
    const saved: unknown = JSON.parse(
      readFileSync(join(process.cwd(), ".validationroom", "surface.json"), "utf-8"),
    );
    waysIn = Array.isArray(saved) ? (saved as WayIn[]) : [];
  } catch {
    waysIn = [];
  }
  for (const line of renderResults({
    contract: commands.readContract(contractPath),
    results,
    ...(waysIn.length === 0 ? {} : { surface: renderSurface(waysIn, style) }),
    style,
  })) {
    write(line);
  }
  write("");
  write(`Full report: ${join(".validationroom", "report.md")}`);
}

function printModels(write: Write, style: Style, env: Env): void {
  const config = readAiConfig(env);
  write(style.bold("  AI models"));
  for (const provider of PROVIDERS) {
    const value = env[provider.envName];
    const status = value ? style.green(`connected (${maskKey(value)})`) : style.dim("not set");
    const model =
      provider.id in DEFAULT_MODELS
        ? config.models[provider.id as keyof typeof DEFAULT_MODELS]
        : "anthropic, openai and google models";
    write(`  ${provider.label.padEnd(28)} ${status}  ${style.dim(value ? model : "")}`);
  }
  write("");
  const eyes = describeEyes(detectBuilderVendor({ cwd: process.cwd() }), config.vendors);
  write(`  ${eyes.line}`);
  if (eyes.advice !== undefined) {
    write(`  ${eyes.advice}`);
  }
  write(
    style.dim(
      "  Models only suggest what to test; they never decide a result. Free tiers may keep" +
        " prompts for training. Prompts hold table and column names, never your data.",
    ),
  );
  write(style.dim("  Change a model with VR_MODEL_<VENDOR>, e.g. VR_MODEL_OPENROUTER."));
}

interface ReadLine {
  (prompt: string, fresh?: boolean): Promise<string | undefined>;
  /** While held, lines that arrive are thrown away: a menu owns the keyboard. */
  hold(on: boolean): void;
  /** Answers the question that is waiting with an empty line, as if nothing was typed. */
  cancel(): void;
}

/**
 * Lines are queued as they arrive, so typed-ahead or pasted input isn't lost
 * between prompts (readline's question() drops lines that arrive early).
 * Resolves undefined once input ends (Ctrl-D).
 */
function createLineReader(rl: Interface, interactive = false): ReadLine {
  const queue: string[] = [];
  const waiting: ((line: string | undefined) => void)[] = [];
  let ended = false;
  let held = false;
  rl.on("line", (line: string) => {
    if (held) {
      return;
    }
    const next = waiting.shift();
    if (next === undefined) {
      queue.push(line);
    } else {
      next(line);
    }
  });
  rl.on("close", () => {
    ended = true;
    for (const next of waiting.splice(0)) {
      next(undefined);
    }
  });
  const read = ((prompt: string, fresh = false) => {
    // A key pressed before a question was on the screen isn't an answer to it.
    // At a real terminal such lines are dropped, so the question is always
    // shown and waited on. Piped input is a script, and keeps its lines.
    if (fresh && interactive) {
      queue.length = 0;
    }
    const queued = queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    if (ended) {
      return Promise.resolve(undefined);
    }
    rl.setPrompt(prompt);
    rl.prompt();
    return new Promise<string | undefined>((resolveLine) => waiting.push(resolveLine));
  }) as ReadLine;
  read.hold = (on) => {
    held = on;
  };
  read.cancel = () => {
    // Whatever was typed so far goes too, or it would start the next command.
    rl.write(null, { ctrl: true, name: "u" });
    waiting.shift()?.("");
  };
  return read;
}

async function connect(
  write: Write,
  style: Style,
  env: Env,
  echo: MutableOutput,
  readLine: ReadLine,
  choose: Choose,
  onKey?: (listener: (key: MenuKey) => void) => () => void,
): Promise<void> {
  // The provider is only asked about a key when a person is at the terminal.
  const atTerminal = onKey !== undefined;
  const saved = loadCredentials(env);
  const index = await choose(
    "Which provider? (number)",
    PROVIDERS.map((provider) => `${provider.label}${provider.envName in saved ? "  · key saved" : ""}`),
  );
  const provider = index === undefined ? undefined : PROVIDERS[index];
  if (provider === undefined) {
    write("Nothing changed.");
    return;
  }
  write(style.dim(`  Make a key at ${provider.where}.`));
  const key = (
    (await hiddenQuestion(
      echo,
      readLine,
      `Paste the ${provider.name} key and press Enter. Enter alone, or Esc, cancels: `,
      onKey,
    )) ?? ""
  ).trim();
  if (key.length === 0) {
    write("Nothing changed.");
    return;
  }
  if (!looksLikeKey(key)) {
    write("That doesn't look like a key, so nothing changed. A key is a long string with no spaces.");
    return;
  }
  // Ask the provider before saving, so a mistyped key is caught here and not in the middle of a run.
  const checked = atTerminal ? await checkKey(provider.id, key) : "unknown";
  if (checked === "refused") {
    write(
      style.red(`${provider.name} refused that key, so it wasn't saved.`) +
        " Check that all of it was copied, and that it hasn't been deleted or replaced.",
    );
    return;
  }
  const path = saveCredential(env, provider.envName, key);
  write(
    style.green(
      `Saved the ${provider.name} key (${maskKey(key)})${checked === "ok" ? `, and ${provider.name} accepts it` : ""}.`,
    ),
  );
  write(style.dim(`  It is in ${path}, readable only by you. /disconnect removes it.`));
  // What that changes: how many vendors now take part, and what would add to it.
  const eyes = describeEyes(
    detectBuilderVendor({ cwd: process.cwd() }),
    readAiConfig(withCredentials({ ...env, [provider.envName]: key }).env).vendors,
  );
  write(`  ${eyes.line}`);
  if (eyes.advice !== undefined) {
    // Already in the session, so the advice needn't say where /connect is.
    write(style.dim(`  ${eyes.advice.replace(" in a validationroom session", "")}`));
  }
}

/** Removes a saved key, picked from the ones that are saved. */
async function disconnect(write: Write, env: Env, choose: Choose): Promise<void> {
  const saved = loadCredentials(env);
  const held = PROVIDERS.filter((provider) => provider.envName in saved);
  if (held.length === 0) {
    write("No key is saved, so there is nothing to remove.");
    return;
  }
  const index = await choose(
    "Remove which key? (number)",
    held.map((provider) => `${provider.name} (${maskKey(saved[provider.envName] ?? "")})`),
  );
  const provider = index === undefined ? undefined : held[index];
  if (provider === undefined) {
    write("Nothing changed.");
    return;
  }
  removeCredential(env, provider.envName);
  write(`Removed the saved ${provider.name} key.`);
  if (env[provider.envName]) {
    write(`${provider.envName} is also set in your environment or .env, and that one is still used.`);
  }
}

/** Passes writes through to the real output unless muted. */
class MutableOutput extends Writable {
  muted = false;

  constructor(private readonly target: Writable) {
    super();
  }

  get columns(): number {
    return (this.target as { columns?: number }).columns ?? 80;
  }

  override _write(chunk: Buffer | string, encoding: BufferEncoding, done: () => void): void {
    if (!this.muted) {
      this.target.write(chunk, encoding);
    }
    done();
  }

  /** Writes straight through, even while muted. */
  show(text: string): void {
    this.target.write(text);
  }
}

/** Asks a question without echoing what is typed, for keys. */
async function hiddenQuestion(
  echo: MutableOutput,
  readLine: ReadLine,
  prompt: string,
  onKey?: (listener: (key: MenuKey) => void) => () => void,
): Promise<string | undefined> {
  echo.show(prompt);
  echo.muted = true;
  let escaped = false;
  // Esc leaves without an answer, whatever was typed before it.
  const stop = onKey?.((key) => {
    if (key.name === "escape") {
      escaped = true;
      readLine.cancel();
    }
  });
  try {
    const answer = await readLine("", true);
    return escaped ? "" : answer;
  } finally {
    stop?.();
    echo.muted = false;
    echo.show("\n");
  }
}

/** Drops a leading "npx", "validationroom" or "vr" from what was typed. */
export function withoutProgramName(line: string): string {
  return line.replace(/^(npx\s+)?(validationroom|vr)(\s+|$)/i, "").trim();
}
