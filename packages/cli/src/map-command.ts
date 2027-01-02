import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  accessRoutes,
  askRoutes,
  askTables,
  askTableWrites,
  createProbeContext,
  discoverApp,
  discoverAppFromSource,
  discoverPages,
  isExposed,
  newRunId,
  readWriteWay,
  routeKey,
  scanClientSecrets,
  scanServedScripts,
  withSeededApp,
  type AccessEntry,
  type AppModel,
  type Contract,
  type SecretFinding,
} from "@validationroom/core";
import {
  compareMap,
  fieldList,
  gathered,
  loadFields,
  loadMap,
  MAP_FILE,
  mapText,
  needsOwner,
  nextFields,
  nextMap,
  renderMap,
  saveMap,
  type Comparison,
  type GivesMore,
} from "./access-map.js";
import { remoteDataSettings, saysAppIsLocal } from "./app-env.js";
import { mapExit } from "./map-verdict.js";
import { likelyAddresses, rememberAddress } from "./app-address.js";
import { answers, appCommand, startApp, type RunningApp } from "./app-process.js";
import type { Env } from "./local-env.js";
import { describeProject, nestedAppsNote, projectDir } from "./project.js";
import { mayStart } from "./start-consent.js";
import { AGENT_LAST_LINE } from "./shell-words.js";
import { SYMBOLS, type Style } from "./style.js";

// `validationroom map`: who can reach what in this app. It needs no contract,
// no AI key and no account. It sends the running app GET requests with no
// session, and on a Supabase app asks the local database for a test user's
// rows as a visitor and as another user. The first run saves the map; each
// later run says what changed.

type Write = (line: string) => void;

export interface MapPrompts {
  /** Yes or no. */
  confirm: (question: string) => Promise<boolean>;
  /** Which of these; undefined when the person would rather decide later. `ticked` are ticked to start with. */
  tick: (question: string, choices: string[], ticked?: number[]) => Promise<number[] | undefined>;
}

export interface MapOptions {
  env: Env;
  write: Write;
  style: Style;
  /** Left out when nobody is at a terminal. Only a person can say something is meant to be open. */
  prompts?: MapPrompts;
  /** Keeps an app this command started running, for a session that goes on to use it. */
  onStarted?: (app: RunningApp) => void;
  /** Set when a coding agent asked, so the advice is addressed to it. The last line of its instructions. */
  agentLastLine?: string;
  /** Run by `setup`, which goes on to the coding agent by itself. */
  inSetup?: boolean;
}

/** Why the app wasn't asked. Part of the JSON output, so scripts can tell the reasons apart. */
type NotRun = "not-an-app" | "hosted-data" | "not-running" | "nothing-to-ask";

function flag(argv: readonly string[], name: string): string | undefined {
  const at = argv.indexOf(`--${name}`);
  const value = at === -1 ? undefined : argv[at + 1];
  return value === undefined || value.startsWith("--") ? undefined : value;
}

/** The app's address: named, already answering, or started here once the person agrees. */
async function findApp(
  folder: string,
  argv: readonly string[],
  options: MapOptions,
): Promise<{ url: string; started?: RunningApp } | undefined> {
  const { env, write } = options;
  const named = flag(argv, "app-url") ?? env["APP_URL"] ?? env["VR_APP_URL"];
  const candidates = named === undefined ? likelyAddresses(folder, env) : [named];
  const url = candidates[0] ?? "http://127.0.0.1:3000";
  const wantsStart = argv.includes("--start");
  const silent: string[] = [];
  for (const candidate of candidates) {
    if (!(await answers(candidate))) {
      silent.push(candidate);
    } else if (!wantsStart) {
      return { url: candidate };
    }
  }
  const how = appCommand(folder);
  // With nobody to ask, the answer they gave to `setup` stands.
  const agreed = options.prompts === undefined ? mayStart(folder, env) : "no";
  const starting =
    how !== undefined &&
    (wantsStart ||
      agreed === "yes" ||
      (named === undefined && (await options.prompts?.confirm(`Nothing answers at ${url}. Start the app with ${how.text}?`)) === true));
  if (!starting) {
    write(
      `Nothing answers at ${url}. Start the app, then run this again` +
        (named === undefined ? ". If it uses another port, set APP_URL (APP_URL=http://127.0.0.1:5173)." : ".") +
        (agreed === "changed"
          ? " Its start script has changed since you let ValidationRoom start it, so it wasn't started. To agree again: npx validationroom setup."
          : ""),
    );
    return undefined;
  }
  write(`Starting the app with ${how?.text ?? ""}…`);
  // A coding agent is waiting for an unattended check, and it has a time limit of its own.
  const started = await startApp(folder, {
    silent,
    ...(options.prompts === undefined && !wantsStart ? { waitMs: 60_000 } : {}),
  });
  write(`It answers at ${started.url}.`);
  return { url: started.url, started };
}

interface SupabaseSettings {
  supabaseUrl: string;
  anonKey: string;
  serviceKey: string;
  dbUrl: string;
}

function supabaseSettings(env: Env): SupabaseSettings | undefined {
  const supabaseUrl = env["SUPABASE_URL"] ?? env["NEXT_PUBLIC_SUPABASE_URL"];
  const anonKey = env["NEXT_PUBLIC_SUPABASE_ANON_KEY"] ?? env["SUPABASE_ANON_KEY"];
  const serviceKey = env["SUPABASE_SERVICE_ROLE_KEY"];
  const dbUrl = env["DATABASE_URL"];
  return supabaseUrl && anonKey && serviceKey && dbUrl ? { supabaseUrl, anonKey, serviceKey, dbUrl } : undefined;
}

/** Test rows are made for every table, which takes a contract that names them. It is never written anywhere. */
function contractFor(name: string, tables: string[]): Contract {
  return {
    version: "0.1",
    app: { name },
    rules: [{ id: "map", type: "private", tables: tables as [string, ...string[]], plain: "For the access map." }],
  } as unknown as Contract;
}

async function askDatabase(
  name: string,
  model: AppModel,
  settings: SupabaseSettings,
  appUrl: string,
  write: Write,
): Promise<AccessEntry[]> {
  const tables = model.tables
    .filter((table) => table.schema === "public")
    .map((table) => `${table.schema}.${table.name}`)
    .sort();
  if (tables.length === 0) {
    return [];
  }
  return withSeededApp(
    {
      runId: newRunId(),
      supabaseUrl: settings.supabaseUrl,
      anonKey: settings.anonKey,
      serviceKey: settings.serviceKey,
      contract: contractFor(name, tables),
      model,
    },
    async (seed) => {
      const read = await askTables(
        createProbeContext({
          supabaseUrl: settings.supabaseUrl,
          anonKey: settings.anonKey,
          appUrl,
          personas: seed.personas,
          seeded: seed.rows,
        }),
        seed,
        tables,
      );
      // A table the API doesn't serve can't be changed through it either.
      const served = tables.filter((table) => !read.some((entry) => entry.way === `table ${table}` && entry.detail === "answered 404"));
      return [...read, ...(await askTableWrites(settings.dbUrl, seed, served))];
    },
    (error) => write(`Note: ${error.message}. The leftover test rows are only in your local Supabase.`),
  );
}

function secretLines(findings: SecretFinding[], style: Style): string[] {
  if (findings.length === 0) {
    return [];
  }
  return [
    style.red(`  ${SYMBOLS.fail} Secret keys a stranger could read (${findings.length})`),
    ...findings.slice(0, 8).map((item) => `    ${item.kind} in ${item.file}:${item.line} (${item.place})`),
    ...(findings.length > 8 ? [`    and ${findings.length - 8} more`] : []),
    "",
  ];
}

/**
 * Exit codes: 0 when everything open is meant to be, 1 when something needs
 * the owner, 2 when the app couldn't be asked.
 */
export async function runMap(
  argv: string[],
  given: MapOptions,
  /** The contract, when there is one. Its routes: public list counts as the owner's word. */
  readContract?: (path: string) => Contract,
): Promise<number> {
  // A check saves nothing, so there is no answer to ask for. Some coding agents run
  // commands in a real terminal, where a question would reach the agent and not the owner.
  const { prompts, ...rest } = given;
  const quiet = argv.includes("--check") || argv.includes("--json");
  const options: MapOptions = quiet || prompts === undefined ? rest : { ...rest, prompts };
  const { env, write, style } = options;
  const folder = projectDir(resolve(flag(argv, "app-dir") ?? process.cwd()));
  const json = argv.includes("--json");
  const say: Write = json ? () => undefined : write;
  /** Why nothing was asked, as words for a person or as JSON for a script. */
  const stop = (why: NotRun, reason: string): number => {
    write(json ? JSON.stringify({ ran: false, why, reason }) : reason);
    return mapExit({ ran: false });
  };
  const project = describeProject(folder);
  if (!project.hasPackageJson && !project.hasSupabaseFolder) {
    return stop("not-an-app", `${folder} isn't an app folder: there's no package.json or supabase folder in it. Go to your app's folder and run this there. To see it work without an app: npx validationroom demo`);
  }

  // The same guard as verify, before anything is started or asked.
  const remote = saysAppIsLocal(argv, env) ? [] : remoteDataSettings(folder, env);
  const first = remote[0];
  if (first !== undefined) {
    return stop(
      "hosted-data",
      `Nothing was sent to the app: ${first.variable} in ${first.file} points at ${first.host}, which isn't on this machine, ` +
        "and a map must not touch real data. " +
        (project.mode === "supabase"
          ? "Run npx validationroom start, then npx validationroom use-local, and restart the app."
          : "Give the app a test database on this machine and restart it.") +
        " If the app you started already uses local data, add --app-uses-local-data.",
    );
  }

  const path = join(folder, MAP_FILE);
  const saved = loadMap(path);
  const agreed = loadFields(path);
  const heard: string[] = [];
  const app = await findApp(folder, argv, { ...options, write: json ? (line) => heard.push(line) : write });
  if (app === undefined) {
    return json ? stop("not-running", heard.at(-1) ?? "The app isn't running.") : 2;
  }
  rememberAddress(folder, app.url, env);

  try {
    const settings = project.mode === "supabase" ? supabaseSettings(env) : undefined;
    const model =
      settings === undefined
        ? discoverAppFromSource(folder)
        : await discoverApp({ ...settings, appDir: folder });
    const { ask, leave } = accessRoutes(model, discoverPages(folder));
    const nested = ask.length === 0 ? nestedAppsNote(folder) : undefined;
    if (nested !== undefined) {
      say(`Note: ${nested}`);
    }
    if (ask.length === 0 && settings === undefined) {
      return stop("nothing-to-ask", "No routes or pages were found in this app's code, so there is nothing to ask for. The docs list the frameworks it reads: https://validationroom.com/docs/map");
    }
    say(`Asking for ${ask.length} ${ask.length === 1 ? "route or page" : "routes and pages"} at ${app.url} as a visitor who isn't signed in…`);
    const visitor = createProbeContext({ appUrl: app.url, personas: [] }).http;
    const routes = await askRoutes(visitor, ask);
    const name = project.name ?? basename(folder);
    if (project.mode === "supabase" && settings === undefined) {
      say("Note: local Supabase isn't running, so tables aren't in this map. Run npx validationroom start to add them.");
    }
    if (settings !== undefined) {
      say("Asking the local database who can read, add, change and delete a test row. Every change is undone…");
    }
    const tables = settings === undefined ? [] : await askDatabase(name, model, settings, app.url, say);
    const entries = [...tables, ...routes];

    const scan = scanClientSecrets(folder);
    const served = await scanServedScripts(visitor.as("anon")).catch(() => ({ findings: [] as SecretFinding[] }));
    const secrets = [...scan.findings, ...served.findings].filter(isExposed);

    const contractPath = join(folder, "validationroom.yaml");
    const contract =
      readContract !== undefined && existsSync(contractPath) ? readContract(contractPath) : undefined;
    const listed = new Set((contract?.routes?.public ?? []).map(routeKey));
    const publicRoutes = new Set(entries.map((entry) => entry.way).filter((way) => listed.has(routeKey(way))));
    const comparison = compareMap(entries, saved, publicRoutes, agreed);

    if (json) {
      write(JSON.stringify(jsonResult(comparison, secrets, saved === undefined, app.url), null, 2));
    } else {
      write("");
      renderMap(name, comparison, { style, first: saved === undefined, left: leave }).forEach(write);
      if (secrets.length > 0) {
        write("");
        secretLines(secrets, style).forEach(write);
      }
    }

    const asking = [...comparison.opened, ...comparison.unconfirmed];
    const { givesMore } = comparison;
    const meant = new Set<string>();
    let decided = false;
    const caller = (who: string): string => (who === "a visitor" ? "" : `(${who}) `);
    if (asking.length > 0 && options.prompts !== undefined && !json) {
      write("");
      const ask = async (question: string): Promise<number[] | undefined> =>
        options.prompts?.tick(
          question,
          asking.map((entry) => `${entry.way}  ${usuallyPublic(entry.way) ? "(usually public) " : ""}${caller(entry.who)}${entry.detail}`),
        );
      let ticked = await ask("Which of these are meant to be open to everyone? Tick only those.");
      // Enter before Space ticks nothing, and the advice that follows would close things that should be open.
      // The first answer goes back to the list, so another Enter by habit does no harm.
      while (
        ticked?.length === 0 &&
        options.agentLastLine === undefined &&
        (await options.prompts.confirm(
          `Nothing is ticked, which says ${asking.length === 1 ? "it" : `all ${asking.length}`} should be closed to strangers. Go back to the list?`,
        ))
      ) {
        write("");
        ticked = await ask("Press Space on each one that is meant to be open to everyone, then Enter.");
      }
      decided = ticked !== undefined;
      for (const index of ticked ?? []) {
        const entry = asking[index];
        if (entry !== undefined) {
          meant.add(`${entry.who} ${entry.way}`);
        }
      }
      if (options.agentLastLine !== undefined) {
        // The agent can't see the form, so it's told that there was one and what came of it.
        say(whatTheySaid(asking, ticked));
      }
    }
    if (givesMore.length > 0 && options.prompts !== undefined && !json) {
      write("");
      const ticked = await options.prompts.tick(
        "These are open on purpose and now give more. Which are you happy with? Tick only those.",
        givesMore.map((item) => `${item.way}  ${caller(item.who)}now also gives ${fieldList(item.added)}`),
      );
      const happy = (ticked ?? []).flatMap((index) => givesMore[index] ?? []);
      happy.forEach((item) => meant.add(`${item.who} ${item.way}`));
      if (options.agentLastLine !== undefined) {
        say(
          "The user was shown a form about what these open routes now give" +
            (ticked === undefined
              ? ", and closed it without answering."
              : happy.length === 0
                ? ", and agreed to none of it."
                : `, and agreed to: ${happy.map((item) => item.way).join(", ")}.`),
        );
      }
    }
    if (!argv.includes("--check")) {
      const next = nextMap(entries, saved, meant);
      const fields = nextFields(entries, next, agreed, meant, publicRoutes);
      say("");
      if (saved !== undefined && mapText(saved, agreed) === mapText(next, fields)) {
        say(`${MAP_FILE} is unchanged.`);
      } else {
        saveMap(path, next, fields);
        say(`${saved === undefined ? "Saved" : "Updated"} ${MAP_FILE}. Commit it: a change to who can reach what then shows in review.`);
        if (saved === undefined && options.agentLastLine === undefined && options.inSetup !== true) {
          say("To have your coding agent check after each change, so you don't have to remember: npx validationroom setup");
        }
      }
    }

    const open = asking.filter((entry) => !meant.has(`${entry.who} ${entry.way}`));
    if (open.length > 0) {
      say("");
      say(style.bold(`${open.length === 1 ? "1 way in needs" : `${open.length} ways in need`} closing${decided ? "" : options.agentLastLine === undefined ? ", or your word that it's meant to be open" : ", or the user's word that it's meant to be open"}.`));
      say(options.agentLastLine === undefined ? "Paste this to the AI that builds your app:" : "To close them:");
      say("");
      fixPrompt(open, options.agentLastLine).forEach((line) => say(`  ${line}`));
    } else if (!json && needsOwner(comparison)) {
      say("Everything that's open is meant to be.");
    }
    const tooMuch = givesMore.filter((item) => !meant.has(`${item.who} ${item.way}`));
    if (tooMuch.length > 0) {
      say("");
      say(options.agentLastLine === undefined ? "If you didn't mean to give those out, paste this to the AI that builds your app:" : "If the user didn't ask for that:");
      say("");
      leaveOutPrompt(tooMuch).forEach((line) => say(`  ${line}`));
    }
    return mapExit({ ran: true, open_unconfirmed: open, secrets });
  } finally {
    if (app.started !== undefined) {
      if (options.onStarted === undefined) {
        app.started.stop();
      } else {
        options.onStarted(app.started);
      }
    }
  }
}

/** What the person answered in the form, for the agent that asked and couldn't see it. */
function whatTheySaid(asking: readonly AccessEntry[], ticked: readonly number[] | undefined): string {
  if (ticked === undefined) {
    return (
      "The user was shown a form asking which of these are meant to be open, and closed it without answering. " +
      "Nothing was recorded as meant to be open. Tell them they can answer by asking for the map again."
    );
  }
  const names = ticked.flatMap((index) => asking[index]?.way ?? []);
  return names.length === 0
    ? "The user was shown a form asking which of these are meant to be open, and ticked none. Their answer is that all of them should be closed."
    : `The user was shown a form asking which of these are meant to be open, and ticked: ${names.join(", ")}. ` +
        (names.length === asking.length ? "That is all of them." : "Their answer is that the others should be closed.");
}

/** Addresses other programs read before anybody signs in, by published convention. The owner still decides. */
const USUALLY_PUBLIC = /^GET \/(?:\.well-known\/.+|robots\.txt|sitemap[\w-]*\.xml|(?:site\.)?(?:web)?manifest(?:\.json|\.webmanifest)?|llms(?:-full)?\.txt|favicon\.ico)$/;
export const usuallyPublic = (way: string): boolean => USUALLY_PUBLIC.test(way);

/** What to tell a coding agent, built from what was asked and what came back. No model writes it. */
export function fixPrompt(open: readonly AccessEntry[], lastLine: string = AGENT_LAST_LINE): string[] {
  const routes = open.filter((entry) => entry.way.startsWith("GET ") && !usuallyPublic(entry.way));
  const conventional = open.filter((entry) => usuallyPublic(entry.way));
  const tables = open.filter((entry) => entry.way.startsWith("table "));
  const lines: string[] = [];
  if (routes.length > 0) {
    lines.push(
      `These answer a request with no session: ${routes.map((entry) => entry.way).join(", ")}.`,
      "Make each one check for a signed-in user on the server before it reads any data.",
      "Answer 401 when there isn't one.",
      "Where the data belongs to a user, return only the caller's own.",
    );
  }
  if (conventional.length > 0) {
    lines.push(
      `Ask ${lastLine === AGENT_LAST_LINE ? "me" : "the user"} before you close ${conventional.map((entry) => entry.way).join(", ")}.`,
      "Other programs usually read these before anybody signs in, and closing them can break that.",
    );
  }
  if (tables.length > 0) {
    lines.push(
      `These tables give a user's row to someone else: ${tables.map((entry) => `${entry.way.slice(6)} (to ${entry.who})`).join(", ")}.`,
      "Add a migration that turns on row level security for each and lets a user read only their own rows.",
    );
  }
  const changes = gathered(open.filter((entry) => readWriteWay(entry.way) !== undefined));
  if (changes.length > 0) {
    lines.push(
      `These tables can be changed by people who shouldn't: ${changes.map((line) => `${line.way.slice(6)} (${line.who === "a visitor" ? "anyone" : "any signed-in user"} can ${line.can ?? "change rows"})`).join(", ")}.`,
      "Add a migration that turns on row level security for each, and replace any insert, update or delete policy that lets everybody through, such as `using (true)`.",
      "Where a row belongs to a user, check `auth.uid()` against its owner in both `using` and `with check`.",
      `Where it doesn't, such as a list of products, ask ${lastLine === AGENT_LAST_LINE ? "me" : "the user"} who should be able to change it.`,
    );
  }
  lines.push(
    "Don't change what a signed-in user can do with their own data.",
    lastLine,
  );
  return lines;
}

/** What to tell a coding agent about an open route that gives more than was agreed. */
export function leaveOutPrompt(items: readonly GivesMore[]): string[] {
  return items.map(
    (item) =>
      `${item.way} is open to ${item.who === "a visitor" ? "anyone" : "other signed-in users"} and now also gives ${fieldList(item.added)}. ` +
      "Leave those out of the answer on the server, by naming the fields it returns.",
  );
}

function jsonResult(comparison: Comparison, secrets: SecretFinding[], first: boolean, app: string): unknown {
  const asking = [...comparison.opened, ...comparison.unconfirmed];
  const brief = (entries: readonly (AccessEntry & { before?: string })[]) =>
    entries.map(({ way, who, detail, before }) => ({ way, who, detail, ...(before === undefined ? {} : { before }) }));
  return {
    ran: true,
    app,
    first_map: first,
    opened: brief(comparison.opened),
    open_unconfirmed: brief(comparison.unconfirmed),
    closed: comparison.closed.length,
    open_on_purpose: comparison.onPurpose.length,
    pages: comparison.pages.length,
    // Open on purpose, and giving fields nobody has agreed to. It doesn't change the exit code.
    gives_more: comparison.givesMore,
    unclear: brief(comparison.unclear),
    secrets: secrets.map(({ kind, file, line, place }) => ({ kind, file, line, place })),
    // What to do about it, for the agent that reads this. No model writes it.
    fix: asking.length === 0 ? [] : fixPrompt(asking),
    leave_out: leaveOutPrompt(comparison.givesMore),
  };
}
