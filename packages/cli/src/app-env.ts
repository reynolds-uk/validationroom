import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Contract, Rule } from "@validationroom/core/types";

// Every request that goes through the app reaches whatever data the app itself
// uses. The app's address is on this machine either way, and the runner can't
// see how it was started, but it can read the settings the app would load. If
// any of them points at a hosted database, a request through the app could
// read, add to or change real data, so no request is sent to the app at all.
//
// The rule is one-sided on purpose: a setting that might be a hosted database
// counts as one, and the person can say otherwise with a flag.

/** Schemes that only a data store uses. A value with one is a data address, whatever its name. */
const DATA_SCHEMES =
  /^(?:jdbc:)?(?:postgres|postgresql|mysql|mysql2|mariadb|mongodb|mongodb\+srv|redis|rediss|valkey|valkeys|libsql|sqlserver|mssql|cockroachdb|cockroach|clickhouse|neo4j|neo4j\+s|bolt|cassandra|prisma|prisma\+postgres|couchdb|surrealdb|edgedb|gel|amqp|amqps):\/\//i;

/** Names that say a web address is where the data is. */
const DATA_NAME =
  /(?:^|_)(?:SUPABASE|DATABASE|DB|POSTGRES|POSTGRESQL|PG|MYSQL|MARIADB|MONGO|MONGODB|REDIS|KV|TURSO|LIBSQL|NEON|PLANETSCALE|CONVEX|UPSTASH|HASURA|APPWRITE|POCKETBASE|SURREAL|SURREALDB|ELASTICSEARCH|DYNAMODB|DIRECT)(?:_|$)/;

/** Names about the data service that hold somewhere to send a browser or a message, not the data's address. */
const NOT_DATA_NAME = /(?:^|_)(?:REDIRECT|CALLBACK|WEBHOOK|DOCS|DASHBOARD|SITE)(?:_|$)/;

/** Names that hold only a host, such as PGHOST or DB_HOST. */
const DATA_HOST_NAME =
  /(?:^|_)(?:PG|DB|DATABASE|POSTGRES|POSTGRESQL|MYSQL|MARIADB|MONGO|MONGODB|REDIS|SQL)_?(?:HOST|HOSTNAME|SERVER)$/;

/** Hosted data services, recognised by their address whatever the setting is called. */
const HOSTED_SUFFIX =
  /\.(?:supabase\.(?:co|in|net)|neon\.tech|turso\.io|upstash\.io|convex\.cloud|convex\.site|firebaseio\.com|firebasedatabase\.app|mongodb\.net|psdb\.cloud|rds\.amazonaws\.com|database\.windows\.net|cosmos\.azure\.com|cockroachlabs\.cloud|aivencloud\.com|appwrite\.io|hasura\.app|xata\.sh)$/i;

/** A Firebase project has no address in the settings, only its id. */
const FIREBASE_NAME = /(?:^|_)(?:FIREBASE|FIRESTORE)_PROJECT_ID$/;
const FIREBASE_EMULATOR = /^(?:FIRESTORE|FIREBASE_AUTH|FIREBASE_DATABASE)_EMULATOR_HOST$/;

/** The files Next.js (and Vite) load in development, the one that wins first. */
const DEV_FILES = [".env.development.local", ".env.local", ".env.development", ".env"];

const LOOPBACK = new Set(["::1", "[::1]", "localhost", "0.0.0.0", "host.docker.internal"]);

function isLocal(host: string): boolean {
  return LOOPBACK.has(host) || /^127(?:\.\d{1,3}){3}$/.test(host) || host.endsWith(".localhost");
}

/** Dev servers that layer .env files, so a local value in an earlier file wins. */
const LAYERED =
  /^(?:next|vite|astro|nuxt|react-scripts|@sveltejs\/kit|@remix-run\/.+|@react-router\/dev|@tanstack\/(?:react-)?start|expo|bun-types)$/;

/** Folders beside a front end that often hold its server, with settings of their own. */
const SERVER_FOLDERS = ["server", "backend", "api"];

export interface RemoteSetting {
  variable: string;
  file: string;
  host: string;
}

function parseEnv(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    let value = (match[2] ?? "").trim();
    if (
      value.length >= 2 &&
      (value.startsWith('"') || value.startsWith("'")) &&
      value.endsWith(value[0] ?? "")
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values.set(match[1] ?? "", value);
  }
  return values;
}

/** Every host an address names. Empty for a file, a socket or something that isn't an address. */
function hostsOf(value: string): string[] {
  const address = value.replace(/^jdbc:/i, "");
  const query = /[?&]host=([^&#]+)/i.exec(address)?.[1];
  // The driver uses ?host= over the address itself. A path there is a local socket.
  if (query !== undefined) {
    const host = decodeURIComponentSafe(query);
    return host.startsWith("/") ? [] : host.split(",").map(bareHost).filter(notEmpty);
  }
  try {
    const host = new URL(address).hostname.toLowerCase();
    if (!host.includes(",")) {
      return host.length === 0 ? [] : [host];
    }
  } catch {
    // Several hosts, or an unusual password: taken from the text below.
  }
  const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(address)?.[1];
  if (authority === undefined) {
    return [];
  }
  const afterUser = /@/.test(address) ? (/@([^/?#@]*)(?:[/?#]|$)/.exec(address)?.[1] ?? authority) : authority;
  return afterUser.split(",").map(bareHost).filter(notEmpty);
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function bareHost(text: string): string {
  return text.trim().toLowerCase().replace(/^tcp:/, "").replace(/(?<!:):\d+$/, "");
}

const notEmpty = (text: string): boolean => text.length > 0;

/** The hosted data store a setting points at, or undefined when it is local or not about data. */
export function remoteDataHost(variable: string, value: string): string | undefined {
  const name = variable.toUpperCase();
  const isAddress = /^[a-z][a-z0-9+.-]*:\/\//i.test(value.replace(/^jdbc:/i, ""));
  const remote = (hosts: string[]): string | undefined => hosts.find((host) => !isLocal(host));

  if (isAddress) {
    const host = remote(hostsOf(value));
    return host !== undefined &&
      (DATA_SCHEMES.test(value) ||
        HOSTED_SUFFIX.test(host) ||
        (DATA_NAME.test(name) && !NOT_DATA_NAME.test(name)))
      ? host
      : undefined;
  }
  if (DATA_HOST_NAME.test(name)) {
    return /^[\w.,:[\]-]+$/.test(value) ? remote(value.split(",").map(bareHost).filter(notEmpty)) : undefined;
  }
  // "Server=tcp:db.example.com,1433;Database=app" and "host=db.example.com dbname=app".
  const inside = DATA_NAME.test(name)
    ? /(?:^|[;\s])(?:server|host|data source)\s*=\s*([^;\s,]+)/i.exec(value)?.[1]
    : undefined;
  return inside === undefined || inside.startsWith("/") ? undefined : remote([bareHost(inside)]);
}

function readSettings(path: string): Map<string, string> | undefined {
  try {
    return parseEnv(readFileSync(path, "utf-8"));
  } catch {
    return undefined;
  }
}

/** True when the app's dev server is one that reads .env.local over .env. */
function layersEnvFiles(appDir: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(join(appDir, "package.json"), "utf-8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).some((name) =>
      LAYERED.test(name),
    );
  } catch {
    return true;
  }
}

/** Folders above the app, up to the top of its git repository. Tools such as Turborepo load a .env from there. */
function foldersAbove(appDir: string): string[] {
  const folders: string[] = [];
  let folder = appDir;
  while (!existsSync(join(folder, ".git"))) {
    const parent = dirname(folder);
    if (parent === folder) {
      // Not in a git repository, so there is no top to stop at.
      return [];
    }
    folder = parent;
    folders.push(folder);
  }
  return folders;
}

/**
 * The data settings the app would use in development that point somewhere
 * other than this machine, with the file each comes from. Empty when every
 * such setting is local, or there are none. `env` is the environment
 * ValidationRoom was run with: the app was probably started from the same one,
 * and a value there beats the files.
 */
export function remoteDataSettings(
  appDir: string,
  env: Readonly<Record<string, string | undefined>> = {},
): RemoteSetting[] {
  const remote = new Map<string, RemoteSetting>();
  const seen = new Map<string, Set<string>>();
  let emulated = Object.keys(env).some((name) => FIREBASE_EMULATOR.test(name) && Boolean(env[name]));
  const firebase: RemoteSetting[] = [];

  const consider = (variable: string, value: string, file: string): void => {
    if (FIREBASE_EMULATOR.test(variable)) {
      emulated = true;
      return;
    }
    if (FIREBASE_NAME.test(variable.toUpperCase()) && !value.startsWith("demo-")) {
      firebase.push({ variable, file, host: "a hosted Firebase project" });
      return;
    }
    const host = remoteDataHost(variable, value);
    if (host !== undefined && !remote.has(variable)) {
      remote.set(variable, { variable, file, host });
    }
  };

  const layered = layersEnvFiles(appDir);
  const readFolder = (folder: string, settled: Set<string>): void => {
    for (const name of DEV_FILES) {
      const path = join(folder, name);
      const values = readSettings(path);
      for (const [variable, value] of values ?? []) {
        if (value.length === 0) {
          continue;
        }
        const known = seen.get(variable) ?? new Set<string>();
        known.add(value);
        seen.set(variable, known);
        if (settled.has(variable)) {
          continue;
        }
        if (layered) {
          settled.add(variable);
        }
        consider(variable, value, relative(appDir, path) || name);
      }
    }
  };

  const settled = new Set<string>();
  for (const folder of [appDir, ...foldersAbove(appDir)]) {
    readFolder(folder, settled);
  }
  for (const name of SERVER_FOLDERS) {
    const folder = join(appDir, name);
    if (existsSync(folder) && statSync(folder).isDirectory() && readdirSync(folder).some((file) => DEV_FILES.includes(file))) {
      readFolder(folder, new Set());
    }
  }
  for (const [variable, value] of Object.entries(env)) {
    // A value that one of the files gives was read from there, and which file wins is settled above.
    if (value !== undefined && value.length > 0 && seen.get(variable)?.has(value) !== true) {
      consider(variable, value, "the environment");
    }
  }
  if (!emulated) {
    for (const setting of firebase) {
      if (!remote.has(setting.variable)) {
        remote.set(setting.variable, setting);
      }
    }
  }
  return [...remote.values()].sort((left, right) => left.variable.localeCompare(right.variable));
}

/** Why the tests that go through the app won't run, with what to do about it. */
export function appBlockedReason(remote: RemoteSetting[]): string {
  const first = remote[0];
  const where =
    first === undefined ? "" : `${first.variable} in ${first.file} points at ${first.host}`;
  const supabase = remote.every((setting) => /SUPABASE/i.test(setting.variable));
  return (
    `Not run, so nothing reaches real data: the app's settings point it at a database that isn't on ` +
    `this machine (${where}${remote.length > 1 ? `, and ${remote.length - 1} more` : ""}), so a ` +
    "request through the app could change real data. " +
    (supabase
      ? "Run `npx validationroom use-local`, which writes the local Supabase settings to " +
        ".env.development.local (read before .env.local), restart the app and run verify again. "
      : "Give the app a test database on this machine, restart it and run verify again. ") +
    "If the app you started already uses local data, add --app-uses-local-data."
  );
}

/** True when the person has said the app they started uses local data only. */
export function saysAppIsLocal(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  return (
    argv.includes("--app-uses-local-data") ||
    argv.includes("--app-uses-local-supabase") ||
    env["VR_APP_USES_LOCAL_DATA"] === "1" ||
    env["VR_APP_USES_LOCAL_SUPABASE"] === "1"
  );
}

/**
 * Whether each type of rule sends requests to the app. Every type is listed,
 * so a new one doesn't compile until someone has answered the question.
 *
 * This only decides whether to tell the person that tests were left out. It
 * does not decide whether the guard acts: when the app points at hosted data,
 * no request goes to it whatever the rules are.
 */
const CALLS_APP: Record<Rule["type"], boolean | "by request"> = {
  isolation: false,
  team_isolation: false,
  role_access: false,
  private: false,
  storage_private: false,
  protected_columns: false,
  tls: false,
  // Reads the code either way. The report says when the running app's scripts weren't read.
  client_secrets: false,
  route_auth: true,
  route_isolation: true,
  webhook_signature: true,
  private_content: true,
  ownership: true,
  check: "by request",
  journey: "by request",
};

interface RuleLike {
  type: string;
  request?: string;
  steps?: readonly { request: string }[];
}

/** True when a run of this contract would send requests to the app itself. */
export function contractCallsApp(contract: {
  rules: readonly RuleLike[];
  routes?: Contract["routes"];
}): boolean {
  if ((contract.routes?.private ?? []).length > 0) {
    // Each of these is tested, with or without a rule of its own.
    return true;
  }
  return contract.rules.some((rule) => {
    const answer = CALLS_APP[rule.type as Rule["type"]] ?? true;
    if (answer !== "by request") {
      return answer;
    }
    const requests = rule.type === "journey" ? (rule.steps ?? []).map((step) => step.request) : [rule.request ?? ""];
    return requests.some((request) => !request.includes("supabase:"));
  });
}
