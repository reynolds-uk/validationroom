import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The check that runs by itself when a coding agent finishes, for agents other
// than Claude Code (which has a plugin). `hooks cursor` and `hooks codex` add
// it to the project's own hooks file. The agent then runs `hooks run <agent>`,
// which is the plugin's script with each agent's own way of asking and
// answering round it, so every agent gets the same check.

export const HOOK_AGENTS = ["cursor", "codex"] as const;
export type HookAgent = (typeof HOOK_AGENTS)[number];

type Json = Record<string, unknown>;
interface CheckOutput {
  decision?: string;
  reason?: string;
  systemMessage?: string;
}
interface CheckScript {
  handle(input: Json, ask?: (dir: string) => unknown, look?: (url: string) => unknown): CheckOutput | undefined;
}

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

export function isHookAgent(name: string | undefined): name is HookAgent {
  return HOOK_AGENTS.some((agent) => agent === name);
}

export const HOOKS_FILE: Record<HookAgent, string> = { cursor: ".cursor/hooks.json", codex: ".codex/hooks.json" };
const NAME: Record<HookAgent, string> = { cursor: "Cursor", codex: "Codex" };

/** Ours, whatever version wrote it. */
const isOurs = (entry: Json): boolean => /\bvalidationroom\b.*\bhooks run\b/.test(String(entry["command"] ?? ""));

/** The file with our entries put in, or only taken out, and everything else left as it was. */
export function withHooks(agent: HookAgent, before: Json, version: string, remove = false): Json {
  const command = `npx -y validationroom@${version} hooks run ${agent}`;
  const hooks: Json = { ...(isObject(before["hooks"]) ? before["hooks"] : {}) };
  const put = (event: string, entry: Json): void => {
    const kept =
      agent === "cursor"
        ? listOf(hooks[event]).filter((item) => !isOurs(item))
        : listOf(hooks[event])
            .map((group) => ({ ...group, hooks: listOf(group["hooks"]).filter((item) => !isOurs(item)) }))
            .filter((group) => group.hooks.length > 0);
    const next = remove ? kept : [...kept, agent === "cursor" ? entry : { hooks: [{ type: "command", ...entry }] }];
    if (next.length === 0) {
      delete hooks[event];
    } else {
      hooks[event] = next;
    }
  };
  if (agent === "cursor") {
    put("sessionStart", { command, timeout: 60 });
    put("stop", { command, timeout: 180, loop_limit: 2 });
    return { version: 1, ...before, hooks };
  }
  put("SessionStart", { command, timeout: 60 });
  put("Stop", { command, timeout: 180, statusMessage: "Asking your app who can reach what" });
  return { ...before, hooks };
}

/** No hooks, and no setting of the person's own. */
const holdsNothing = (file: Json): boolean =>
  Object.keys(file).every((key) => key === "version" || key === "hooks") && Object.keys(isObject(file["hooks"]) ? file["hooks"] : {}).length === 0;

/** `validationroom hooks cursor`: adds the check to the project, or takes it out with --remove. */
export function installHooks(agent: HookAgent, folder: string, version: string, remove: boolean, write: (line: string) => void): number {
  const path = join(folder, HOOKS_FILE[agent]);
  let text: string | undefined;
  try {
    text = readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }
  if (text === undefined && remove) {
    write(`There is no ${HOOKS_FILE[agent]} here, so there is nothing to take out.`);
    return 0;
  }
  let before: unknown = {};
  try {
    before = text === undefined ? {} : JSON.parse(text);
  } catch {
    before = undefined;
  }
  if (!isObject(before)) {
    write(`${HOOKS_FILE[agent]} isn't valid JSON, so it has been left alone. Put it right and run this again.`);
    return 1;
  }
  const after = withHooks(agent, before, version, remove);
  if (remove && holdsNothing(after) && !holdsNothing(before)) {
    rmSync(path);
    write(`${HOOKS_FILE[agent]} held nothing else, so it has been deleted. ${NAME[agent]} no longer runs the check by itself.`);
    return 0;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(after, null, 2)}\n`, "utf-8");
  if (remove) {
    write(`Taken out of ${HOOKS_FILE[agent]}. ${NAME[agent]} no longer runs the check by itself.`);
    return 0;
  }
  write(`Added to ${HOOKS_FILE[agent]}. When ${NAME[agent]} finishes a change to server code, sign-in,`);
  write("migrations or access rules, it asks your running app who can reach what. If something");
  write(`opened up, ${NAME[agent]} is told which request got through and carries on.`);
  write("");
  if (agent === "codex") {
    write("Codex runs a new hook only once you approve it: type /hooks in Codex and allow it.");
  }
  if (!existsSync(join(folder, "validationroom.map.json"))) {
    write("Next: start your app and run npx validationroom map, so there is a map to compare with.");
  }
  write("Start a new session for it to take effect. Commit the file if your team should have it too.");
  return 0;
}

async function checkScript(): Promise<CheckScript> {
  // Beside this file once built, and in the plugin when run from source.
  const built = new URL("./check.mjs", import.meta.url);
  const source = new URL("../../../claude-plugin/scripts/check.mjs", import.meta.url);
  return (await import(existsSync(fileURLToPath(built)) ? built.href : source.href)) as CheckScript;
}

/** The plugin talks of its own commands, which only Claude Code has. */
const inWords = (text: string | undefined): string | undefined =>
  text?.replaceAll("/validationroom:map", "`npx validationroom map`");

/**
 * Handles one event from the agent and returns what to print. Always JSON:
 * Codex takes anything else as a fault.
 */
export async function runHook(
  agent: HookAgent,
  input: Json,
  ask?: (dir: string) => unknown,
  look?: (url: string) => unknown,
  script?: CheckScript,
): Promise<Json> {
  const { handle } = script ?? (await checkScript());
  const event = String(input["hook_event_name"] ?? "");
  const roots = Array.isArray(input["workspace_roots"]) ? input["workspace_roots"] : [];
  const cwd = agent === "cursor" ? (roots[0] ?? input["cwd"]) : input["cwd"];
  const common = {
    session_id: `${agent}:${String(input[agent === "cursor" ? "conversation_id" : "session_id"] ?? "")}`,
    ...(typeof cwd === "string" ? { cwd } : {}),
  };
  // Remembers how the code is the first time, and after that that a new turn has begun.
  const begin = (): unknown => handle({ ...common, hook_event_name: "UserPromptSubmit" });

  if (/^sessionstart$/i.test(event)) {
    begin();
    return {};
  }
  // Cursor also says when a turn was stopped by the person or by a fault. The change waits for the next one.
  if (!/^stop$/i.test(event) || (agent === "cursor" && (input["status"] ?? "completed") !== "completed")) {
    return {};
  }
  const again = agent === "cursor" ? Number(input["loop_count"] ?? 0) > 0 : input["stop_hook_active"] === true;
  if (!again) {
    begin();
  }
  const said = handle({ ...common, hook_event_name: "Stop" }, ask, look);
  const reason = said?.decision === "block" ? inWords(said.reason) : undefined;
  const message = inWords(said?.systemMessage);
  if (agent === "cursor") {
    // Cursor has nowhere to show the person a line, so only what the agent has to act on is sent.
    return reason === undefined ? {} : { followup_message: reason };
  }
  return {
    ...(reason === undefined ? {} : { decision: "block", reason }),
    ...(message === undefined ? {} : { systemMessage: message }),
  };
}

/** `validationroom hooks run <agent>`: what the agent runs. It never stops the agent by failing. */
export async function runHookFromStdin(agent: HookAgent, cli: string, write: (line: string) => void): Promise<number> {
  let answer: Json = {};
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf-8"));
    // The check runs this same copy, in place of fetching another.
    process.env["VALIDATIONROOM_CLI"] ??= cli;
    answer = isObject(input) ? await runHook(agent, input) : {};
  } catch {
    answer = {};
  }
  write(JSON.stringify(answer));
  return 0;
}
