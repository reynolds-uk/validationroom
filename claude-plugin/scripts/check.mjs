#!/usr/bin/env node
// Runs when Claude is about to finish a turn. If server code, sign-in,
// migrations or access rules changed since the last look, it asks the running
// app who can reach what (`validationroom map --check`, which sends only GET
// requests, only to this machine, and writes nothing to the project). When
// something opened up, Claude is told the request that got through.
//
// It has no dependencies and calls no AI model. It never stops Claude more
// than twice in a turn, and never says something was checked when it wasn't.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MAP_FILE = "validationroom.map.json";
const MOST_BLOCKS = 2;
const MOST_FILES = 30_000;
/** All the apps in one go, inside the 180 seconds hooks.json allows. */
const DEADLINE = Date.now() + 150_000;

const SKIP = new Set([
  "node_modules", "dist", "build", "out", "coverage", "vendor", "target", "tmp", "public", "static",
]);
const SOURCE = /\.(?:[cm]?[jt]sx?|sql|prisma|vue|svelte|astro)$/i;
const TEST = /(?:(?:^|\/)(?:__tests__|__mocks__|e2e|tests?|cypress|playwright)\/|(?:\.(?:test|spec|stories|d)\.[cm]?[jt]sx?$))/i;
/** Names that have to do with who gets in, whatever the file holds. */
const DOOR = /auth|session|guard|protect|login|sign-?in|user|permission|polic|role|access|middleware|proxy|admin|supabase/i;
const SERVER_CODE =
  /["']use server["']|export\s+(?:default\s+)?async\s+function|createServerFn|createFileRoute|getServerSideProps|getStaticProps|\b(?:cookies|headers|redirect)\s*\(|\b(?:auth|session|supabase|prisma|drizzle|database|middleware|loader)\b/i;
const WEB = /^(?:next|express|fastify|hono|koa|astro|nuxt|@tanstack\/(?:react-|solid-)?start|@sveltejs\/kit|@supabase\/.+|@remix-run\/.+|@react-router\/.+|@nestjs\/core)$/;

const slashes = (path) => path.split(sep).join("/");

/** True when a change to this file could change who can reach what. Doubt counts as yes. */
export function matters(path, text) {
  if (!SOURCE.test(path) || TEST.test(path)) {
    return false;
  }
  if (!/\.(?:[jt]sx|vue|svelte|astro)$/i.test(path)) {
    return true;
  }
  const name = basename(path);
  if (/^(?:page|layout|template|route|default)\.[jt]sx$/i.test(name) || /(?:^|\/)(?:pages|routes)\//i.test(path) || DOOR.test(name)) {
    return true;
  }
  // A component: it matters only when it does something on the server.
  return text === undefined || SERVER_CODE.test(text);
}

/** Every source file under a folder with its size and time, or undefined when there are too many to look at. */
export function snapshot(root) {
  const files = {};
  let count = 0;
  const folders = [root];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) {
          folders.push(path);
        }
      } else if (entry.isFile() && SOURCE.test(entry.name)) {
        count += 1;
        if (count > MOST_FILES) {
          return undefined;
        }
        try {
          const { size, mtimeMs } = statSync(path);
          files[slashes(relative(root, path))] = `${size}:${Math.round(mtimeMs)}`;
        } catch {
          // Gone between listing and looking.
        }
      }
    }
  }
  return files;
}

/** Files that were added, changed or removed, and could change who can reach what. */
export function changedFiles(root, before, now) {
  const names = new Set([...Object.keys(before), ...Object.keys(now)]);
  return [...names].filter((name) => {
    if (before[name] === now[name]) {
      return false;
    }
    let text;
    try {
      text = readFileSync(join(root, name), "utf-8");
    } catch {
      text = undefined;
    }
    return matters(name, text);
  }).sort();
}

/** Web apps in the project: its own folder, or up to three folders down in a repository that holds several. */
export function findApps(root) {
  const apps = [];
  let looked = 0;
  const visit = (folder, depth) => {
    looked += 1;
    if (looked > 2000) {
      return;
    }
    const mapped = existsSync(join(folder, MAP_FILE));
    let web = mapped;
    if (!web) {
      try {
        const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf-8"));
        web = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((name) => WEB.test(name));
      } catch {
        web = false;
      }
    }
    if (web) {
      apps.push({ dir: folder, mapped });
    }
    if (depth === 0) {
      return;
    }
    let entries = [];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP.has(entry.name) && !entry.name.startsWith(".")) {
        visit(join(folder, entry.name), depth - 1);
      }
    }
  };
  visit(root, 3);
  return apps;
}

/** The mapped apps a set of changes could affect: a file inside one app is that app's; a shared file is everyone's. */
export function appsTouched(root, apps, changed) {
  const inside = (file, app) => {
    const dir = slashes(relative(root, app.dir));
    return dir === "" ? 0 : file.startsWith(`${dir}/`) ? dir.length : -1;
  };
  return apps.filter((app) =>
    app.mapped &&
    changed.some((file) => {
      const own = inside(file, app);
      const nearest = Math.max(...apps.map((other) => inside(file, other)));
      return own === nearest;
    }),
  );
}

const short = (text, most = 200) => {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length > most ? `${flat.slice(0, most)}…` : flat;
};
const many = (count, one, more) => `${count} ${count === 1 ? one : more}`;
const caller = (who) => (who === "another user" ? "a different signed-in user" : "a request with no session");

/**
 * What to say about one app's map. `told` counts how often Claude has heard
 * about each way in during this session, and is updated here.
 */
export function readResult(app, result, changed, told, mayBlock) {
  if (result.ran !== true) {
    if (result.why === "not-running") {
      return { note: "the app isn't running, so this change wasn't tested. It will be once the app is up. To let ValidationRoom start it for you: npx validationroom setup.", once: `${app}:not-running` };
    }
    return { note: `not tested. ${short(result.reason ?? "The check didn't run.", 300)}`, once: `${app}:${result.why ?? "failed"}` };
  }
  const key = (item) => `${app}|${item.who} ${item.way}`;
  const opened = result.opened ?? [];
  const fresh = (result.open_unconfirmed ?? []).filter((item) => item.before === undefined && result.first_map !== true);
  const secrets = (result.secrets ?? []).filter((item) => changed.some((file) => file.endsWith(slashes(String(item.file)))));
  const secretKey = (item) => `${app}|secret ${item.file}`;

  const stillOpen = new Set([...opened, ...fresh].map(key));
  const closedAgain = Object.keys(told).filter((name) => name.startsWith(`${app}|`) && !name.startsWith(`${app}|secret `) && !stillOpen.has(name));
  for (const name of closedAgain) {
    delete told[name];
  }

  const tell = [
    ...opened.filter((item) => (told[key(item)] ?? 0) < 2),
    ...fresh.filter((item) => (told[key(item)] ?? 0) < 1),
  ];
  const tellSecrets = secrets.filter((item) => (told[secretKey(item)] ?? 0) < 1);
  const untested = (result.unclear ?? []).length;
  // Open since before this change, and never agreed to. "Nothing opened up" on its own would read as all clear.
  const old = (result.open_unconfirmed ?? []).filter((item) => !fresh.includes(item));
  const oldNames = old.slice(0, 3).map((item) => short(item.way, 80)).join(", ");
  const tail =
    (old.length === 0
      ? ""
      : ` Still open from before, and you haven't said ${old.length === 1 ? "it" : "they"} should be: ${oldNames}${old.length > 3 ? ` and ${old.length - 3} more` : ""}.`) +
    (untested === 0 ? "" : ` ${many(untested, "way in", "ways in")} couldn't be told either way.`);

  // Open on purpose, and giving more than the user agreed to. Said, and never a reason to stop Claude by itself.
  const wider = (result.gives_more ?? []).slice(0, 3).map((item) => `${short(item.way, 80)} is open on purpose and now also gives ${short(item.added.slice(0, 8).join(", "))}`);
  const more = wider.length === 0 ? "" : ` ${wider.join(". ")}. If that's right, confirm with /validationroom:map.`;

  if (mayBlock && tell.length + tellSecrets.length > 0) {
    tell.forEach((item) => { told[key(item)] = (told[key(item)] ?? 0) + 1; });
    tellSecrets.forEach((item) => { told[secretKey(item)] = 1; });
    const lines = tell.slice(0, 10).map((item) => {
      const was = opened.includes(item) ? "It was closed before." : "It is new, and nobody has said it should be open.";
      const change = /^(add to|change|delete from) (table .+)$/.exec(String(item.way));
      return change === null
        ? `- ${short(item.way)} gives data to ${caller(item.who)}: ${short(item.detail)}. ${was}`
        : `- ${caller(item.who)} can ${change[1]} ${short(change[2])}: the test ${short(item.detail)}. ${was}`;
    });
    if (tell.length > 10) {
      lines.push(`- and ${tell.length - 10} more. Run the map to see them.`);
    }
    for (const item of tellSecrets) {
      lines.push(`- ${short(item.kind)} is written at ${short(item.file)}:${item.line}, where a stranger could read it. Move it to a server-only setting and tell the user to replace the key.`);
    }
    return {
      block: [
        `ValidationRoom asked the running app (${short(result.app)}) who can reach what after your changes. This is what came back:`,
        ...lines,
        ...(tell.length === 0
          ? []
          : [
              "If the user asked for one of these to be open to everyone, leave it, say so in your reply, and tell them to confirm it with /validationroom:map. Otherwise close it before you finish: check for the signed-in user on the server before any data is read, and answer 401 when there isn't one. For a table, fix its row level security in a migration.",
              `Don't edit ${MAP_FILE}. What is meant to be open is the user's decision.`,
              ...(wider.length === 0 ? [] : [`${wider.join(". ")}. If the user didn't ask for that, leave those fields out of the answer.`]),
            ]),
      ].join("\n"),
    };
  }
  if (stillOpen.size > 0) {
    const names = [...opened, ...fresh].slice(0, 3).map((item) => short(item.way, 80)).join(", ");
    return { note: `${many(stillOpen.size, "way in is", "ways in are")} open and nobody has said ${stillOpen.size === 1 ? "it" : "they"} should be: ${names}${stillOpen.size > 3 ? " and more" : ""}. If that's right, confirm with /validationroom:map.${wider.length === 0 ? "" : ` ${wider.join(". ")}.`}` };
  }
  const known = (result.closed ?? 0) + (result.open_on_purpose ?? 0) + (result.pages ?? 0) + (result.open_unconfirmed ?? []).length;
  if (known === 0) {
    return { note: `not tested. The app at ${short(result.app)} answered, but gave no clear answer for any route. Is it this app?`, once: `${app}:unclear` };
  }
  return {
    note: closedAgain.length > 0
      ? `${closedAgain.map((name) => name.split("|")[1].replace(/^(?:a visitor|another user) /, "")).slice(0, 3).join(", ")} ${closedAgain.length === 1 ? "is" : "are"} no longer open.${more}${tail}`
      : `nothing opened up (${result.closed ?? 0} closed, ${result.open_on_purpose ?? 0} open on purpose).${more}${tail}`,
  };
}

/** The app was started before the change and doesn't reload, so what it answers is about the old code. */
function restart(name, url, mayBlock) {
  return mayBlock
    ? {
        block:
          `ValidationRoom couldn't check your change. The app at ${url} was started before it and doesn't look like it reloads by itself, so it is still running the old code. ` +
          "If you started the app, restart it now and finish again, and the change will be checked. If the user started it, leave it running and ask them to restart it.",
      }
    : {
        note: `not tested. The app at ${url} was started before this change and doesn't look like it reloads by itself. Restart it, and the change is checked next time.`,
        once: `${name}:old-code`,
      };
}

function pluginVersion() {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  return JSON.parse(readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf-8")).version;
}

/** Runs the map on one app. VALIDATIONROOM_CLI names a built copy to use in place of the published one. */
function askApp(dir) {
  const args = ["map", "--check", "--json"];
  const local = process.env.VALIDATIONROOM_CLI;
  const windows = process.platform === "win32";
  const timeout = DEADLINE - Date.now();
  if (timeout < 1000) {
    return { ran: false, why: "slow", reason: "There was no time left to ask it." };
  }
  const done = local
    ? spawnSync(process.execPath, [local, ...args], { cwd: dir, encoding: "utf-8", timeout, stdio: ["ignore", "pipe", "pipe"] })
    : spawnSync("npx", ["-y", `validationroom@${pluginVersion()}`, ...args], {
        cwd: dir, encoding: "utf-8", timeout, stdio: ["ignore", "pipe", "pipe"], shell: windows,
      });
  if (done.error?.code === "ETIMEDOUT") {
    return { ran: false, why: "slow", reason: "The app took too long to answer." };
  }
  try {
    return JSON.parse(done.stdout);
  } catch {
    const said = `${done.stderr ?? ""}`.trim().split("\n").at(-1) ?? "";
    return { ran: false, why: "failed", reason: said || done.error?.message || "The check didn't start." };
  }
}

const read = (command, args) => {
  const done = spawnSync(command, args, { encoding: "utf-8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
  return done.error === undefined ? done.stdout : "";
};

const RELOADS = new Set(["next", "next-server", "vite", "nuxt", "astro", "remix", "react-router", "nodemon", "wrangler", "webpack", "rsbuild", "ts-node-dev"]);

/** True when a command line is one that picks up a change to the code by itself. */
export function reloadsItself(commands) {
  const words = commands.flatMap((command) => command.split(/\s+/).map((word) => basename(word).replace(/\.[cm]?js$/, "")));
  // `next start` and `vite preview` serve a build, so a change needs a new one.
  if (commands.some((command) => /\b(?:next|nuxt)\s+start\b|\b(?:vite|astro)\s+preview\b/.test(command))) {
    return false;
  }
  return words.some((word) => RELOADS.has(word) || /^--(?:watch|hot)/.test(word)) || commands.some((command) => /\btsx\s+watch\b/.test(command));
}

/** Milliseconds in what `ps` prints for how long a process has run: [[days-]hours:]minutes:seconds. */
export function elapsed(text) {
  const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(text.trim());
  return match === null
    ? undefined
    : ((Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0)) * 3600 + Number(match[3]) * 60 + Number(match[4])) * 1000;
}

/**
 * The program answering at a local address: the folder it runs in, when it
 * started and whether it reloads itself. Undefined when this machine can't
 * say, as on Windows or when the app runs in a container.
 */
export function serverAt(url, run = read) {
  const port = new URL(url).port;
  const pid = /^p(\d+)$/m.exec(run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fp"]))?.[1];
  if (port === "" || pid === undefined) {
    return undefined;
  }
  const folder = /^n(\/.*)$/m.exec(run("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]))?.[1];
  const commands = [];
  let started;
  for (let id = pid, step = 0; step < 4 && Number(id) > 1; step += 1) {
    const line = /^\s*(\d+)\s+(\S+)\s+(.*)$/m.exec(run("ps", ["-o", "ppid=,etime=,command=", "-p", id]));
    if (line === null) {
      break;
    }
    if (step === 0) {
      const ran = elapsed(line[2]);
      started = ran === undefined ? undefined : Date.now() - ran;
    }
    commands.push(line[3]);
    id = line[1];
  }
  return { folder, started, reloads: reloadsItself(commands) };
}

const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** Why an answer from this server says nothing about the change, or undefined when it does. */
export function wrongServer(server, root, newest) {
  if (server === undefined) {
    return undefined;
  }
  const { folder, started, reloads } = server;
  if (folder !== undefined && existsSync(join(folder, "package.json"))) {
    const inside = relative(real(root), real(folder));
    if (inside.startsWith("..") || inside.startsWith(sep)) {
      return { why: "elsewhere", folder };
    }
  }
  // `ps` counts in whole seconds, so allow for one.
  return started !== undefined && !reloads && newest > started + 1500 ? { why: "old-code" } : undefined;
}

/** The repository the session is in, or the folder it started in. */
function projectRoot(cwd) {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) {
      return dir;
    }
    if (dirname(dir) === dir) {
      return resolve(process.env.CLAUDE_PROJECT_DIR || cwd);
    }
  }
}

function stateFile(session, root) {
  const folder = join(process.env.CLAUDE_PLUGIN_DATA || join(homedir(), ".config", "validationroom", "plugin"), "sessions");
  mkdirSync(folder, { recursive: true });
  // Old sessions are cleared after a week.
  for (const name of readdirSync(folder)) {
    try {
      if (Date.now() - statSync(join(folder, name)).mtimeMs > 7 * 24 * 60 * 60 * 1000) {
        unlinkSync(join(folder, name));
      }
    } catch {
      // Another session got there first.
    }
  }
  return join(folder, `${createHash("sha256").update(`${session}\n${root}`).digest("hex").slice(0, 24)}.json`);
}

/** Handles one hook event and returns what to print, or undefined to say nothing. */
export function handle(input, ask = askApp, look = serverAt) {
  const root = projectRoot(input.cwd ?? process.cwd());
  const apps = findApps(root);
  if (apps.length === 0) {
    return undefined;
  }
  const path = stateFile(input.session_id ?? "", root);
  let state;
  try {
    state = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    state = undefined;
  }
  const save = (next) => writeFileSync(path, JSON.stringify(next), "utf-8");

  if (input.hook_event_name === "UserPromptSubmit") {
    save(state === undefined ? { files: snapshot(root) ?? {}, blocks: 0, told: {}, said: [] } : { ...state, blocks: 0 });
    return undefined;
  }
  const now = snapshot(root);
  if (now === undefined) {
    return undefined;
  }
  if (state === undefined) {
    // The first this session has been seen: from here on, changes are known.
    save({ files: now, blocks: 0, told: {}, said: [] });
    return undefined;
  }
  const changed = changedFiles(root, state.files, now);
  if (changed.length === 0) {
    save({ ...state, files: now });
    return undefined;
  }

  const once = (key, note) => {
    if (state.said.includes(key)) {
      return [];
    }
    state.said.push(key);
    return [note];
  };
  if (!apps.some((app) => app.mapped)) {
    const notes = once("no-map", "ValidationRoom: this app has no access map yet, so changes to who can reach what aren't checked. Make one with /validationroom:map.");
    save(state);
    return notes.length === 0 ? undefined : { systemMessage: notes[0] };
  }

  const touched = appsTouched(root, apps, changed);
  const mayBlock = state.blocks < MOST_BLOCKS;
  const blocks = [];
  const notes = [];
  let tested = true;
  const newest = Math.max(0, ...changed.map((file) => Number(String(now[file] ?? "0:0").split(":")[1])));
  for (const app of touched) {
    const name = slashes(relative(root, app.dir));
    const label = name === "" ? "ValidationRoom" : `ValidationRoom, ${name}`;
    let result = ask(app.dir);
    const wrong = result.ran === true ? wrongServer(look(result.app), root, newest) : undefined;
    if (wrong?.why === "elsewhere") {
      result = {
        ran: false,
        why: "elsewhere",
        reason: `The app answering at ${result.app} runs from ${wrong.folder}, not from this project. Start this one, or stop that one.`,
      };
    }
    let said = readResult(name, result, changed, state.told, mayBlock);
    if (wrong?.why === "old-code" && said.block === undefined) {
      // Nothing opened up, but only in the code from before the change.
      said = restart(name, short(result.app), mayBlock && !state.said.includes(`${name}:restart`));
      state.said.push(...(said.block === undefined ? [] : [`${name}:restart`]));
      result = { ran: false };
    }
    tested &&= result.ran === true;
    if (said.block !== undefined) {
      blocks.push(name === "" ? said.block : `In ${name}:\n${said.block}`);
    } else {
      notes.push(...(said.once === undefined ? [`${label}: ${said.note}`] : once(said.once, `${label}: ${said.note}`)));
    }
  }
  if (tested && changed.some((file) => /migrations\/.*\.sql$/i.test(file))) {
    notes.push("ValidationRoom: a migration changed. The check used your local database as it is now, so apply the migration there if you haven't.");
  }
  // Changes that weren't tested stay waiting for a run that can test them.
  save({ ...state, files: tested ? now : state.files, blocks: state.blocks + (blocks.length > 0 ? 1 : 0) });

  const message = notes.length === 0 ? {} : { systemMessage: notes.join("\n") };
  if (blocks.length > 0) {
    return { decision: "block", reason: blocks.join("\n\n"), ...message };
  }
  return notes.length === 0 ? undefined : message;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf-8"));
  } catch {
    return;
  }
  const output = handle(input);
  if (output !== undefined) {
    process.stdout.write(JSON.stringify(output));
  }
}

if (process.argv[1] !== undefined && basename(process.argv[1]) === "check.mjs") {
  main();
}
