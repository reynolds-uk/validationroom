import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { appBlockedReason, contractCallsApp, remoteDataSettings, saysAppIsLocal } from "./app-env.js";
import { loadMap, MAP_FILE } from "./access-map.js";
import { defaultAddress } from "./app-address.js";
import { fixesFromEvidence } from "./evidence-fixes.js";
import { testUsersFrom } from "./test-users.js";
import { runComment } from "./comment.js";
import { runMap, type MapPrompts } from "./map-command.js";
import { runChecklist, runMenu, withKeys } from "./menu.js";
import type { SetupExec } from "./setup-command.js";
import { askIntent, intentFromArgs } from "./intent.js";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import {
  discoverApp,
  discoverAppFromSource,
  verifyContract,
  yamlCheckPlugin,
  journeyPlugin,
  tlsPlugin,
  clientSecretsPlugin,
  type Contract,
  type Hypothesis,
  type ProbePlugin,
  type AppModel,
} from "@validationroom/core";
import {
  buildIndependence,
  describeEyes,
  isRejectedKey,
  createAiClients,
  describeApp,
  detectBuilderVendor,
  EXPLAIN_SYSTEM,
  explainPrompt,
  explainResults,
  findSecrets,
  HYPOTHESES_SYSTEM,
  hypothesesPrompt,
  RULES_SCHEMA,
  RULES_SYSTEM,
  rulesPrompt,
  modelRoles,
  PromptCache,
  proposeHypotheses,
  readAiConfig,
  readPublicChoice,
  readUsersAnswer,
  renderExplanation,
  runInit,
  validateHypotheses,
  vendorName,
  withCostLog,
  withPromptCache,
  type Explanation,
  type RuleQuestion,
  type AuthBlock as SignInBlock,
} from "@validationroom/ai";
import {
  buildTestResultStatement,
  checkReceipt,
  createSigstoreVerifier,
  parseReceiptFile,
  signReceiptWithSigstore,
} from "@validationroom/sign";
import {
  protectedColumnsPlugin,
  supabaseIsolationPlugin,
  supabaseTeamsPlugin,
} from "@validationroom/plugin-supabase-isolation";
import { supabaseAnonPlugin } from "@validationroom/plugin-supabase-anon";
import { supabaseStoragePlugin } from "@validationroom/plugin-supabase-storage";
import {
  nextRouteAuthPlugin,
  routeIsolationPlugin,
  webhookSignaturePlugin,
  ownershipPlugin,
  privateContentPlugin,
} from "@validationroom/plugin-next-route-auth";
import { splinterPlugin } from "@validationroom/plugin-splinter";
import { checkPassed, formatCheckOutcome, readReceiptTarget } from "./check-command.js";
import { publishReceipt } from "./publish-command.js";
import { gitCommit, gitRepo } from "./git.js";
import { isRecord, promptLine } from "./util.js";
import { banner, canDrawBlocks, colourDepth } from "./banner.js";
import { forShell } from "./shell-words.js";
import { logo, makeStyle, useColour, type Style } from "./style.js";
import { withLocalDefaults } from "./local-env.js";
import { refusedProviders, withCredentials } from "./credentials.js";
import { nextStep, renderChecks, runChecks, wrap } from "./doctor.js";
import {
  describeProject,
  nestedAppsNote,
  preflight,
  projectDir,
  startYourApp,
  SUPPORTED_STACK,
} from "./project.js";
import { readLocalCopy } from "./start.js";
import { coverage, renderResults, type Coverage } from "./results.js";
import { renderSurface, surface, surfaceMarkdown, type WayIn } from "./surface.js";
import { contractChange, evaluatePolicy, loadPassport, recordRun, renderPassport } from "./passport.js";

export interface CliEnv {
  [key: string]: string | undefined;
}

const DEFAULT_LOG_URL = "https://validationroom.com";

const USAGE = `Usage:
  validationroom              Welcome screen and setup check
  validationroom shell        Interactive session with /commands (the default on a terminal)
  validationroom demo         See it catch a missing sign-in check in a small app of ours. Takes a
                              few seconds, and needs no app, account or AI key
  validationroom setup [options] Do everything once: make the map, then have your coding agent run
                              the check after each change
  validationroom map [options] Ask the running app who can reach what, save the answer, and say what
                              changed since last time. Needs no rules, AI key or account
  validationroom doctor       Check that everything a run needs is in place
  validationroom start        Start a local copy of the app's database from its migrations,
                              working round migrations that don't replay on a fresh database
  validationroom use-local    Point the app's dev server at the local Supabase
  validationroom repos        Pick one of your GitHub repos, clone it and start its Supabase
  validationroom passport     The app's record: identity, current status and every run
  validationroom pqc <site>   How a public site negotiates encryption, post-quantum first
  validationroom init [options]
  validationroom verify [options]
  validationroom prompts      Print, word for word, what would be sent to AI models; sends nothing
  validationroom check <receipt.json|receipt.dsse.json|id> [options]
  validationroom export [receipt] Write the last receipt as an in-toto test-result statement
                              (.validationroom/receipt.intoto.json), for tools that read that format
  validationroom publish --receipt <receipt.dsse.json> [options]
  validationroom mcp

Setup options:
  --agent <names>       claude, cursor, codex or other, with a comma between them. Without it, setup asks
  --remove              Take out what setup added. The map stays
  --app-dir <dir>, --app-url <url>, --start, --app-uses-local-data   As for map

Map options:
  --start               Start the app with its own dev script if it isn't running, without asking
  --check               Compare with the saved map and don't change it (for CI)
  --json                Print the result as JSON
  --app-url <url>, --app-dir <dir>, --app-uses-local-data   As for verify
  Exits 0 when everything open is meant to be, 1 when something needs you, 2 when it couldn't ask.

Init options:
  --app-dir <dir>       Next app/ directory or the folder that contains it (default: current folder)
  --supabase-url <url>  Local Supabase API URL (default: $SUPABASE_URL or $NEXT_PUBLIC_SUPABASE_URL)
  --anon-key <key>      Local anon key (default: $NEXT_PUBLIC_SUPABASE_ANON_KEY)
  --db-url <url>        Local Postgres URL (default: $DATABASE_URL)
  --out <file>          Contract to write (default: validationroom.yaml)
  --app-name <name>     App name in the contract (default: the folder name)
  --no-ai               Draft the rules from the database schema alone, without an AI model
                        (also what happens when no AI key is set)
  --purpose <text>      What the app is for, in your own words
  --users <text>        Who uses it, and the kinds of user it has
  --never <text>        Something that must never happen; repeat for each one
                        On a terminal, init asks these three when the contract doesn't have them.

Init and verify read the local Supabase URL and keys from \`supabase status\` when
they aren't set, and AI keys from .env.local or .env in the app folder.

Verify options:
  --contract <file>     Contract to check (default: validationroom.yaml)
  --require-complete    Fail when a rule wasn't tested or a table has no rule (overrides policy:)
  --app-dir <dir>       Next app/ directory or the folder that contains it (default: current folder)
  --supabase-url <url>  Local Supabase API URL (default: $SUPABASE_URL or $NEXT_PUBLIC_SUPABASE_URL)
  --anon-key <key>      Local anon key (default: $NEXT_PUBLIC_SUPABASE_ANON_KEY)
  --service-key <key>   Local service-role key, used for seeding only (default: $SUPABASE_SERVICE_ROLE_KEY)
  --db-url <url>        Local Postgres URL (default: $DATABASE_URL)
  --app-url <url>       Local app URL (default: $APP_URL, else where the app last
                        answered, else the port its own files name)
  --out <dir>           Where to write the report and receipt (default: .validationroom)
  --repo <name>         Repo name for the receipt (default: from git remote)
  --commit <sha>        Commit for the receipt (default: from git)
  --sign                Sign the receipt with Sigstore keyless (needs an OIDC identity)
  --public-receipt      The receipt will be published: a failed rule keeps its outcome, but which
                        request got through stays in the report, not the receipt
  --target <local|ci>   Target recorded in the receipt (default: local, or ci in GitHub Actions)
  --app-uses-local-data Say the app you started uses only data on this machine. Without it, nothing
                        is sent to the app when its settings point at a database that isn't on
                        this machine (--app-uses-local-supabase means the same)

Check options:
  --commit <sha>        Commit to compare against (default: git HEAD)
  --now <iso>           Time to check expiry against (default: now)
  --log-url <url>       Receipt log for id lookups (default: $VALIDATIONROOM_LOG_URL or ${DEFAULT_LOG_URL})

Publish options:
  --receipt <file>      Signed receipt bundle to publish (default: $VALIDATIONROOM_RECEIPT)
  --log-url <url>       Receipt log (default: $VALIDATIONROOM_LOG_URL or ${DEFAULT_LOG_URL})

  --help                Show this message
  --version             Show the version

The mcp command starts the stdio MCP server for coding agents such as
Claude Code, Cursor, Codex and Copilot. It uses the same environment settings as init and verify. See
docs/mcp.md.

Exit codes: verify 0 when the run meets the contract's policy (no rule is
proven_fail, plus any policy: settings), 1 when it doesn't; check 0 when valid,
1 when stale, expired or invalid; doctor 0 when nothing blocks a run, 1 otherwise;
2 on a run error.
`;

const PLUGINS: ProbePlugin[] = [
  supabaseIsolationPlugin,
  supabaseTeamsPlugin,
  supabaseAnonPlugin,
  supabaseStoragePlugin,
  nextRouteAuthPlugin,
  routeIsolationPlugin,
  protectedColumnsPlugin,
  yamlCheckPlugin,
  journeyPlugin,
  tlsPlugin,
  clientSecretsPlugin,
  webhookSignaturePlugin,
  ownershipPlugin,
  privateContentPlugin,
];

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

const RULE_TYPES = new Set([
  "isolation",
  "team_isolation",
  "role_access",
  "private",
  "storage_private",
  "route_auth",
  "route_isolation",
  "protected_columns",
  "check",
  "journey",
  "tls",
  "client_secrets",
  "webhook_signature",
  "private_content",
  "ownership",
]);

/** Fails early on the shapes the pipeline cannot use, with a plain message. */
/**
 * The contract plus any YAML checks in a checks/ folder beside it. A check
 * file holds one check or a list; its type defaults to "check". The check
 * files' text is added to the hashed source, so a receipt goes stale when a
 * check changes.
 */
export function readContractWithChecks(contractPath: string): {
  contract: Contract;
  contractSource: string;
  checkFiles: string[];
} {
  const source = readFileSync(contractPath, "utf-8");
  const checksDir = join(dirname(contractPath), "checks");
  const checkFiles = existsSync(checksDir)
    ? readdirSync(checksDir)
        .filter((name) => /\.ya?ml$/.test(name))
        .sort()
    : [];
  if (checkFiles.length === 0) {
    return { contract: readContract(source, contractPath), contractSource: source, checkFiles };
  }

  const base = yaml.load(source);
  if (!isRecord(base) || !Array.isArray(base["rules"])) {
    return { contract: readContract(source, contractPath), contractSource: source, checkFiles };
  }
  let combinedSource = source;
  const rules: unknown[] = [...base["rules"]];
  for (const name of checkFiles) {
    const text = readFileSync(join(checksDir, name), "utf-8");
    combinedSource += `\n# checks/${name}\n${text}`;
    let loaded: unknown;
    try {
      loaded = yaml.load(text);
    } catch (error) {
      throw new UsageError(
        `Could not read checks/${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const item of Array.isArray(loaded) ? loaded : [loaded]) {
      if (isRecord(item)) {
        rules.push({ type: "check", ...item });
      }
    }
  }
  const combined = yaml.dump({ ...base, rules }, { noRefs: true, lineWidth: 100 });
  return {
    contract: readContract(combined, contractPath),
    contractSource: combinedSource,
    checkFiles,
  };
}

function readContract(source: string, path: string): Contract {
  let value: unknown;
  try {
    value = yaml.load(source);
  } catch (error) {
    throw new UsageError(
      `Could not read ${path} as YAML: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!isRecord(value)) {
    throw new UsageError(`${path} is not a contract object.`);
  }
  if (value["version"] !== "0.1") {
    throw new UsageError(`${path} must have version: "0.1".`);
  }
  const app = value["app"];
  if (!isRecord(app) || typeof app["name"] !== "string" || app["name"].length === 0) {
    throw new UsageError(`${path} must name the app under app.name.`);
  }
  const rules = value["rules"];
  if (!Array.isArray(rules) || rules.length === 0) {
    throw new UsageError(`${path} must list at least one rule under rules.`);
  }

  for (const rule of rules) {
    if (!isRecord(rule) || typeof rule["id"] !== "string" || rule["id"].length === 0) {
      throw new UsageError(`${path} has a rule without an id.`);
    }
    if (typeof rule["type"] !== "string" || !RULE_TYPES.has(rule["type"])) {
      throw new UsageError(`${path} has rule "${rule["id"]}" with an unknown type.`);
    }
  }

  // A tls rule without its own url checks the app's declared URL.
  const appUrl = typeof app["url"] === "string" ? app["url"] : undefined;
  for (const rule of rules) {
    if (isRecord(rule) && rule["type"] === "tls" && rule["url"] === undefined && appUrl) {
      rule["url"] = appUrl;
    }
  }

  return value as unknown as Contract;
}

function readFlag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  if (index === -1) {
    return undefined;
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new UsageError(`--${name} needs a value.`);
  }
  return value;
}

const SUPABASE_SETTINGS = new Set([
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
]);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasSupabaseUrl(argv: string[], env: CliEnv): boolean {
  const url = readSetting(argv, "supabase-url", env, ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]);
  return url !== undefined && url.length > 0;
}

function required(value: string | undefined, flag: string, envName: string): string {
  if (value === undefined || value.length === 0) {
    if (SUPABASE_SETTINGS.has(envName)) {
      throw new UsageError(
        `Couldn't find ${envName}. Start local Supabase in your app's folder ` +
          `(npx validationroom start) and ValidationRoom will read it from there, or pass ${flag}. ` +
          "Run `npx validationroom doctor` to see what's missing.",
      );
    }
    throw new UsageError(`Set ${envName} or pass ${flag}.`);
  }
  return value;
}

function readSetting(
  argv: string[],
  flag: string,
  env: CliEnv,
  names: string[],
  fallback?: string,
): string | undefined {
  const flagValue = readFlag(argv, flag);
  if (flagValue !== undefined) {
    return flagValue;
  }
  for (const name of names) {
    const value = env[name];
    if (value !== undefined && value.length > 0) {
      return value;
    }
  }
  return fallback;
}

/** The run's totals in words, coloured when a person is reading. */
export function summariseLine(summary: Record<string, number>, style?: Style): string {
  const count = (key: string) => summary[key] ?? 0;
  const failed = count("proven_fail");
  const parts = [
    failed > 0 ? (style?.red ?? String)(`${failed} failed`) : "0 failed",
    count("not_reproduced") > 0
      ? (style?.green ?? String)(`${count("not_reproduced")} held`)
      : "0 held",
    `${count("not_tested")} not tested`,
    ...(count("not_applicable") > 0 ? [`${count("not_applicable")} not applicable`] : []),
    `${count("advisory")} ${count("advisory") === 1 ? "note" : "notes"}`,
  ];
  return `Results: ${parts.join(" · ")}`;
}

function aiSetup(
  env: CliEnv,
  outDir: string,
): {
  config: ReturnType<typeof readAiConfig>;
  models: ReturnType<typeof modelRoles>;
  cache: PromptCache;
  clients: ReturnType<typeof createAiClients>;
} {
  const config = readAiConfig(env);
  const models = modelRoles(config);
  const cache = PromptCache.load(join(outDir, "ai-cache.json"));
  const clients = createAiClients(config).map((client) =>
    withCostLog(withPromptCache(client, cache), join(outDir, "cost.json")),
  );
  return { config, models, cache, clients };
}

// In a session one writer serves every command, so a note said for /init is
// not said again for /verify. A one-off command has its own writer and says each once.
const notesSaid = new WeakMap<(line: string) => void, Set<string>>();

/** Writes each note the first time this writer sees it. */
export function sayNotes(write: (line: string) => void, notes: string[]): void {
  const said = notesSaid.get(write) ?? new Set<string>();
  notesSaid.set(write, said);
  for (const note of notes) {
    if (!said.has(note)) {
      said.add(note);
      write(`Note: ${note}`);
    }
  }
}

async function terminalPrompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(promptLine(question));
  } finally {
    rl.close();
  }
}

async function terminalAsk(question: RuleQuestion): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(
      `${question.question}\n  ${question.options.join(" / ")} (default: ${question.default}): `,
    );
  } finally {
    rl.close();
  }
}

export interface AgentRules {
  rules: readonly unknown[];
  /** How two test users sign in, as the agent read it from the code. */
  auth?: SignInBlock;
  askTogether?: (questions: RuleQuestion[]) => Promise<Record<string, string> | undefined>;
}

/** What the saved access map says about routes, for init's first guess at which are public. */
function knownFromMap(appDir: string): { knownRoutes?: { open: string[]; closed: string[] } } {
  const visitor = loadMap(join(projectDir(appDir), MAP_FILE))?.["a visitor"];
  if (visitor === undefined) {
    return {};
  }
  const routes = Object.entries(visitor).filter(([way]) => way.startsWith("GET "));
  return {
    knownRoutes: {
      open: routes.filter(([, state]) => state === "open on purpose").map(([way]) => way),
      closed: routes.filter(([, state]) => state === "closed").map(([way]) => way),
    },
  };
}

export async function runInitCommand(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
  ask: (question: RuleQuestion) => Promise<string> = terminalAsk,
  /** Asks an open question. Defaults to the terminal when init runs on one; agents pass the answers as flags instead. */
  prompt?: (question: string) => Promise<string>,
  /** Rules suggested by the person's own coding agent, and a way to put them all to the person at once. */
  agent?: AgentRules,
): Promise<number> {
  const cwd = process.cwd();
  const appDir = resolve(readFlag(argv, "app-dir") ?? cwd);
  const contractPath = resolve(readFlag(argv, "out") ?? "validationroom.yaml");

  const checked = preflight({
    command: "init",
    appDir,
    supabaseFound: hasSupabaseUrl(argv, env),
  });
  sayNotes(write, checked.notes);

  // An app with no Supabase project needs none of the Supabase settings.
  const supabase =
    checked.mode === "app-only"
      ? undefined
      : {
          supabaseUrl: required(
            readSetting(argv, "supabase-url", env, ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]),
            "--supabase-url",
            "SUPABASE_URL",
          ),
          anonKey: required(
            readSetting(argv, "anon-key", env, [
              "NEXT_PUBLIC_SUPABASE_ANON_KEY",
              "SUPABASE_ANON_KEY",
            ]),
            "--anon-key",
            "NEXT_PUBLIC_SUPABASE_ANON_KEY",
          ),
          dbUrl: required(
            readSetting(argv, "db-url", env, ["DATABASE_URL"]),
            "--db-url",
            "DATABASE_URL",
          ),
        };

  const costDir = join(cwd, ".validationroom");
  // With no AI key, or with --no-ai, the rules are drafted from the schema alone.
  const noAi = argv.includes("--no-ai") || agent !== undefined;
  const config = readAiConfig(env);
  const clients = noAi
    ? []
    : createAiClients(config).map((client) => withCostLog(client, join(costDir, "cost.json")));

  const existingText = readIfPresent(contractPath);
  const existingContract =
    existingText === undefined ? undefined : readContract(existingText, contractPath);
  const appName = readFlag(argv, "app-name");

  // What the owner says the app is for. Flags first; on a terminal, ask when
  // the contract doesn't already say. Agents pass it through vr_init.
  const intent = intentFromArgs(argv);
  const promptOwner =
    prompt ?? (ask === terminalAsk && process.stdin.isTTY === true ? terminalPrompt : undefined);

  const result = await runInit({
    appDir,
    ...supabase,
    cwd,
    clients,
    ask,
    contractPath,
    existingContract,
    ...(appName === undefined ? {} : { appName }),
    ...(intent === undefined ? {} : { intent }),
    ...knownFromMap(appDir),
    ...(agent === undefined ? {} : { proposed: agent.rules }),
    ...(agent?.auth === undefined ? {} : { proposedAuth: agent.auth }),
    ...(agent?.askTogether === undefined ? {} : { askTogether: agent.askTogether }),
    askOwnership: ask !== terminalAsk || process.stdin.isTTY === true,
    hasTestUsers: testUsersFrom(env).users !== undefined,
    // What the scan found, said before anything is drafted. On a terminal the
    // owner can put it right; their words go to the models with the scan.
    onFacts: async (facts) => {
      write("What ValidationRoom found in your app:");
      for (const fact of facts) {
        write(`  - ${fact}`);
      }
      if (promptOwner === undefined) {
        return undefined;
      }
      const correction = await promptOwner("Is that right? If something is different, say what");
      if (intent !== undefined || existingContract?.app.intent !== undefined) {
        return { correction };
      }
      write("Three questions about the app. Your answers help the models choose the rules.");
      const asked = await askIntent(promptOwner);
      return { correction, ...(asked === undefined ? {} : { intent: asked }) };
    },
    ...(promptOwner === undefined
      ? {}
      : {
          askUsers: async () => {
            const answer = await promptOwner(
              "Does more than one person sign in to this app? yes or no (Enter to skip)",
            );
            return readUsersAnswer(answer);
          },
        }),
    ...(promptOwner === undefined || checked.mode !== "app-only"
      ? {}
      : {
          // An app with no Supabase project is judged by its own routes, so the
          // owner says which of them a visitor who isn't signed in may use.
          askPublicRoutes: async (found: string[], guess: string[]) => {
            write("Routes found:");
            found.forEach((route, index) => {
              write(`  ${index + 1}. ${route}${guess.includes(route) ? "  (guessed public)" : ""}`);
            });
            const answer = await promptOwner(
              "Which of these should a visitor who isn't signed in be able to use? " +
                "Numbers separated by commas, all, none, or Enter to take the guess",
            );
            const read = readPublicChoice(answer, found, guess);
            if (read.ignored.length > 0) {
              write(`Not matched, so left as private: ${read.ignored.join(", ")}`);
            }
            return read.chosen;
          },
        }),
    sourceDir: projectDir(appDir),
  });

  writeFileSync(
    contractPath,
    yaml.dump(result.contract, { noRefs: true, lineWidth: 100 }),
    "utf-8",
  );
  write(`ValidationRoom init: ${result.contract.app.name}`);
  for (const warning of result.warnings) {
    write(`Note: ${warning}`);
  }
  write(
    agent !== undefined
      ? `Your coding agent suggested ${agent.rules.length} ${agent.rules.length === 1 ? "rule" : "rules"}, and ${result.proposed} could be used.`
      : result.cached
      ? "Reused the cached proposals for this app model."
      : clients.length === 0
        ? `Drafted ${result.proposed} rules from the database schema, without an AI model.`
        : `Proposed ${result.proposed} rules from ${clients.length} configured model vendors.`,
  );
  // Who chose what to test, and what would make that stronger.
  if (agent !== undefined) {
    write("AI: these rules came from your coding agent. If it also built the app, it may have missed the same things twice.");
    write("    A second AI from another company can look for those: run npx validationroom in a terminal and type /connect.");
  }
  const eyes = describeEyes(
    detectBuilderVendor({ cwd: appDir, contract: result.contract }),
    clients.map((client) => client.spec.vendor),
  );
  if (agent === undefined) {
    write(`AI: ${eyes.line}`);
  }
  if (agent === undefined && eyes.advice !== undefined) {
    write(`    ${eyes.advice}`);
  }
  const asked = result.questions.length;
  write(asked === 1 ? "Asked 1 question." : `Asked ${asked} questions.`);
  write(`Contract: ${contractPath} (${result.contract.rules.length} rules)`);
  write("");
  write("Read the rules in that file and change any that are wrong; it's yours to edit.");
  write(`Next: ${startYourApp(appDir)}, then run: npx validationroom verify`);
  return 0;
}

/**
 * The app as discovery reads it. An app with no Supabase project needs none of
 * the Supabase settings: its routes are read from the source.
 */
async function appModelFor(argv: string[], env: CliEnv, appDir: string): Promise<AppModel> {
  if (!hasSupabaseUrl(argv, env) && describeProject(appDir).mode === "app-only") {
    return discoverAppFromSource(appDir);
  }
  return discoverApp({
    supabaseUrl: required(
      readSetting(argv, "supabase-url", env, ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]),
      "--supabase-url",
      "SUPABASE_URL",
    ),
    anonKey: required(
      readSetting(argv, "anon-key", env, ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"]),
      "--anon-key",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ),
    dbUrl: required(
      readSetting(argv, "db-url", env, ["DATABASE_URL"]),
      "--db-url",
      "DATABASE_URL",
    ),
    appDir,
  });
}

/** What a coding agent needs to suggest rules: the same instructions, shapes and facts a model is sent. */
export async function rulesBrief(argv: string[], env: CliEnv): Promise<string> {
  const appDir = resolve(readFlag(argv, "app-dir") ?? process.cwd());
  const contractPath = resolve(readFlag(argv, "out") ?? join(appDir, "validationroom.yaml"));
  const model = await appModelFor(argv, env, appDir);
  const contract = existsSync(contractPath)
    ? readContract(readFileSync(contractPath, "utf-8"), contractPath)
    : undefined;
  const intent = intentFromArgs(argv) ?? contract?.app.intent;
  const prompt = rulesPrompt(model, intent, describeApp(model, projectDir(appDir)));
  const most = 40_000;
  return [
    RULES_SYSTEM,
    "",
    "The shape of each rule, as a JSON Schema:",
    JSON.stringify(RULES_SCHEMA.properties.rules.items),
    "",
    prompt.length <= most
      ? prompt
      : `${prompt.slice(0, most)}\n… The app model is longer than this. Read the rest from the migrations and route files.`,
  ].join("\n");
}

/**
 * Prints every prompt ValidationRoom would send to an AI model for this app,
 * word for word, and checks each for keys, tokens and test-row data. It makes
 * no model call.
 */
export async function runPromptsCommand(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
): Promise<number> {
  const appDir = resolve(readFlag(argv, "app-dir") ?? process.cwd());
  const contractPath = resolve(readFlag(argv, "contract") ?? "validationroom.yaml");
  const receiptPath = resolve(readFlag(argv, "receipt") ?? join(".validationroom", "receipt.json"));
  const model = await appModelFor(argv, env, appDir);
  const contract = existsSync(contractPath)
    ? readContract(readFileSync(contractPath, "utf-8"), contractPath)
    : undefined;

  const sections: { title: string; system: string; prompt: string }[] = [
    {
      title: "Drafting rules (init), sent to each AI vendor you have set up",
      system: RULES_SYSTEM,
      prompt: rulesPrompt(model, contract?.app.intent, describeApp(model, projectDir(appDir))),
    },
  ];
  if (contract !== undefined) {
    sections.push({
      title: "Suggesting extra test cases (verify), sent to each AI vendor",
      system: HYPOTHESES_SYSTEM,
      prompt: hypothesesPrompt(contract, model),
    });
  }
  if (existsSync(receiptPath)) {
    const receipt = JSON.parse(readFileSync(receiptPath, "utf-8")) as {
      results?: Parameters<typeof explainPrompt>[1];
    };
    if (Array.isArray(receipt.results)) {
      sections.push({
        title: "Writing the summary and fix prompts (verify), sent to one AI vendor",
        system: EXPLAIN_SYSTEM,
        prompt: explainPrompt(contract?.app.name ?? "app", receipt.results),
      });
    }
  }

  write("What ValidationRoom sends to AI models for this app, word for word.");
  write("This command sent nothing. A model only ever gets these texts, and never decides a result.");
  let found = false;
  sections.forEach((section, index) => {
    write("");
    write(`${index + 1}. ${section.title}`);
    write("");
    write("Instructions:");
    write(section.system);
    write("");
    write("Prompt:");
    write(section.prompt);
    const secrets = findSecrets(`${section.system}\n${section.prompt}`);
    if (secrets.length > 0) {
      found = true;
      write(`! This prompt looks like it contains ${secrets.join(" and ")}, so it would not be sent.`);
    }
  });
  write("");
  write(
    found
      ? "Something in these prompts looks like a secret or test data. ValidationRoom refuses to send a prompt like that; please report it."
      : "Checked every prompt for keys, tokens, passwords and test-row data: none found.",
  );
  if (contract === undefined) {
    write("Run init first to see the prompts verify sends; they need the contract.");
  }
  return 0;
}

export async function runVerify(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
): Promise<number> {
  const contractPath = resolve(readFlag(argv, "contract") ?? "validationroom.yaml");
  const appDir = resolve(readFlag(argv, "app-dir") ?? process.cwd());
  const outDir = resolve(readFlag(argv, "out") ?? ".validationroom");

  const checked = preflight({
    command: "verify",
    appDir,
    contractPath,
    supabaseFound: hasSupabaseUrl(argv, env),
  });
  sayNotes(write, checked.notes);

  const appOnly = checked.mode === "app-only";
  // An app with no Supabase project needs none of the Supabase settings.
  const supabase = appOnly
    ? undefined
    : {
        supabaseUrl: required(
          readSetting(argv, "supabase-url", env, ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]),
          "--supabase-url",
          "SUPABASE_URL",
        ),
        anonKey: required(
          readSetting(argv, "anon-key", env, ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"]),
          "--anon-key",
          "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        ),
        serviceKey: required(
          readSetting(argv, "service-key", env, ["SUPABASE_SERVICE_ROLE_KEY"]),
          "--service-key",
          "SUPABASE_SERVICE_ROLE_KEY",
        ),
        dbUrl: required(
          readSetting(argv, "db-url", env, ["DATABASE_URL"]),
          "--db-url",
          "DATABASE_URL",
        ),
      };
  const discoverModel = async () =>
    supabase === undefined
      ? discoverAppFromSource(appDir)
      : discoverApp({
          supabaseUrl: supabase.supabaseUrl,
          anonKey: supabase.anonKey,
          dbUrl: supabase.dbUrl,
          appDir,
        });
  const appUrl =
    readSetting(argv, "app-url", env, ["APP_URL", "VR_APP_URL"]) ?? defaultAddress(projectDir(appDir), env);

  const sign = argv.includes("--sign");
  const targetFlag = readFlag(argv, "target");
  const target = targetFlag ?? (env["GITHUB_ACTIONS"] === "true" ? "ci" : "local");
  if (target !== "local" && target !== "ci") {
    throw new UsageError('--target must be "local" or "ci".');
  }

  if (!existsSync(contractPath)) {
    throw new UsageError(
      `No contract at ${contractPath}. Run \`npx validationroom init\` first to draft one.`,
    );
  }
  const { contract, contractSource, checkFiles } = readContractWithChecks(contractPath);
  if (checkFiles.length > 0) {
    write(`Added ${checkFiles.length} check file(s) from ${join(dirname(contractPath), "checks")}.`);
  }
  const requireComplete = argv.includes("--require-complete");

  // Nothing is sent to the app unless its own settings keep it on local data,
  // whatever the rules are. See app-env.ts.
  let appBlocked: string | undefined;
  const remote = saysAppIsLocal(argv, env) ? [] : remoteDataSettings(appDir, env);
  if (remote.length > 0) {
    appBlocked = appBlockedReason(remote);
    if (contractCallsApp(contract)) {
      write(
        `Note: the app's settings point it at ${remote.map((item) => `${item.host} (${item.variable} in ${item.file})`).join(", ")}. ` +
          "The tests that go through the app won't run, so nothing reaches real data. The rest run as normal.",
      );
    }
  }

  // When `validationroom start` had to work round the app's migrations, the
  // report says which tables' results may not match the live app.
  const copy = readLocalCopy(appDir);
  const localCopy =
    copy === undefined
      ? undefined
      : {
          builtAt: copy.builtAt,
          differences: copy.steps.length,
          tablesThatMayDiffer: copy.tablesThatMayDiffer,
        };
  if (localCopy !== undefined && localCopy.tablesThatMayDiffer.length > 0) {
    write(
      `Note: the local copy was built round migrations that don't replay cleanly; results for ` +
        `${localCopy.tablesThatMayDiffer.length === 1 ? "1 table" : `${localCopy.tablesThatMayDiffer.length} tables`} may not match the live app. The report lists them.`,
    );
  }

  const ai = aiSetup(env, outDir);
  const builder = detectBuilderVendor({ cwd: appDir, contract });
  let independence = buildIndependence(builder, ai.models);

  let model: Awaited<ReturnType<typeof discoverApp>> | undefined;
  let hypotheses: Hypothesis[] = [];
  let advisories: { rule: string; detail: string }[] = [];

  // AI only adds suggested test cases and an explanation. If a model fails
  // (a revoked key, an outage), the checks still run without it.
  let aiFailed = false;
  // Set when a vendor refused the saved key, so the run can say so plainly.
  let keyRejected = false;
  if (ai.clients.length > 0) {
    model = await discoverModel();
    try {
      const proposed = await proposeHypotheses({
        contract,
        appModel: model,
        clients: ai.clients,
        cache: ai.cache,
      });
      const validated = validateHypotheses({
        proposals: proposed.hypotheses,
        concerns: proposed.concerns,
        contract,
        model,
        plugins: PLUGINS,
      });
      hypotheses = validated.hypotheses;
      advisories = validated.advisories.map((advisory) => ({
        rule: advisory.id,
        detail: advisory.detail,
      }));
    } catch (error) {
      aiFailed = true;
      // The receipt must not name models that took no part.
      independence = buildIndependence(builder, []);
      if (isRejectedKey(errorText(error))) {
        keyRejected = true;
      }
      write(
        `Note: the AI step failed (${errorText(error)}), so the run uses the contract's rules ` +
          "without extra suggested cases. Use /connect to replace a rejected key.",
      );
    }
  } else {
    write(
      "No AI key, so no model adds test cases or writes a summary. The checks and the fix prompts don't need one.",
    );
  }

  const testUsers = testUsersFrom(env);
  if (testUsers.problem !== undefined && contract.rules.some((rule) => rule.type === "ownership")) {
    write(`Note: ${testUsers.problem}`);
  }

  const result = await verifyContract({
    appDir,
    ...(model === undefined ? {} : { model }),
    contractPath,
    contract,
    contractSource,
    ...supabase,
    appUrl,
    ...(appBlocked === undefined ? {} : { appBlocked }),
    ...(testUsers.users === undefined ? {} : { appUsers: testUsers.users }),
    plugins: PLUGINS,
    advisoryPlugins: [splinterPlugin],
    repo: readFlag(argv, "repo") ?? gitRepo(appDir) ?? "local",
    commit: readFlag(argv, "commit") ?? gitCommit(appDir) ?? "unknown",
    target,
    runner: target === "ci" ? "github-actions" : "local",
    attestation: sign ? "sigstore" : "local-unsigned",
    independence,
    ...(argv.includes("--public-receipt") ? { withholdFailureDetails: true } : {}),
    ...(hypotheses.length === 0 ? {} : { hypotheses }),
    ...(advisories.length === 0 ? {} : { advisories }),
    ...(localCopy === undefined ? {} : { localCopy }),
  });

  let explanation: Explanation | undefined;
  const explainClient =
    ai.clients.find((client) => client.spec.vendor === ai.config.explainVendor) ?? ai.clients[0];
  if (explainClient !== undefined && !aiFailed) {
    try {
      explanation = await explainResults({
        appName: contract.app.name,
        results: result.probe.results,
        client: explainClient,
        cache: ai.cache,
      });
    } catch (error) {
      if (isRejectedKey(errorText(error))) {
        keyRejected = true;
        write(
          `Note: ${vendorName(explainClient.spec.vendor)} refused the saved key (${errorText(error)}), ` +
            "so there is no written explanation this time. Replace the key with /connect.",
        );
      } else {
        write(`Note: no written explanation this time (${errorText(error)}).`);
      }
    }
  }

  // With no model, or one that failed, the fix prompts come from the evidence.
  explanation ??= fixesFromEvidence(contract, result.probe.results, result.probe.evidence);

  const bundle = sign ? await signReceiptWithSigstore(result.receipt) : undefined;

  mkdirSync(outDir, { recursive: true });
  const reportPath = join(outDir, "report.md");
  const receiptPath = join(outDir, "receipt.json");
  const explanationText = explanation === undefined ? "" : renderExplanation(explanation);
  const report =
    explanationText.length === 0
      ? result.report
      : `${result.report.trimEnd()}\n\n${explanationText}`;
  writeFileSync(reportPath, report, "utf-8");
  const receiptText = `${JSON.stringify(result.receipt, null, 2)}\n`;
  writeFileSync(receiptPath, receiptText, "utf-8");
  if (bundle !== undefined) {
    writeFileSync(
      join(outDir, "receipt.dsse.json"),
      `${JSON.stringify(bundle, null, 2)}\n`,
      "utf-8",
    );
  }

  let tableCoverage: Coverage | undefined;
  let waysIn: WayIn[] = [];
  try {
    const discovered = model ?? (await discoverModel());
    tableCoverage = coverage(contract, discovered);
    waysIn = surface(contract, discovered, projectDir(appDir), appOnly);
  } catch {
    tableCoverage = undefined;
  }
  if (waysIn.length > 0) {
    // Kept beside the report, so /report can show it again.
    writeFileSync(join(outDir, "surface.json"), `${JSON.stringify(waysIn, null, 2)}\n`, "utf-8");
    writeFileSync(reportPath, `${report.trimEnd()}\n\n${surfaceMarkdown(waysIn)}`, "utf-8");
  }

  const style = styleFor(env);
  write(style.bold(`ValidationRoom verify: ${contract.app.name}`));
  write(style.dim(`Run ${result.runId} finished in ${result.receipt.run.duration_s}s.`));
  for (const line of renderResults({
    contract,
    // The receipt's results include the linter's notes; the probe's alone don't.
    results: result.receipt.results,
    ...(tableCoverage === undefined ? {} : { coverage: tableCoverage }),
    ...(waysIn.length === 0 ? {} : { surface: renderSurface(waysIn, style) }),
    style,
  })) {
    write(line);
  }
  write("");
  write(summariseLine(result.receipt.summary, style));
  if (result.teardownWarning !== undefined) {
    write(style.amber(`Note: ${result.teardownWarning}`));
  }
  // Who chose what to test. It never changes a result, and it is in the receipt.
  // A run that needed no model never finds out that a key is refused, so at a
  // terminal each provider is asked, and the line agrees with the setup screen.
  const refusedNow = !keyRejected && isInteractive(env) ? await refusedProviders(env) : [];
  write(
    keyRejected
      ? style.amber("AI: a saved key was refused during this run, so check it with /connect or /models.")
      : refusedNow.length > 0
        ? style.amber(
            `AI: ${refusedNow.map((provider) => provider.name).join(" and ")} refused ` +
              `${refusedNow.length === 1 ? "its key" : "their keys"}, so replace ` +
              `${refusedNow.length === 1 ? "it" : "them"} with /connect or remove with /disconnect. No model was needed for this run.`,
          )
        : style.dim(`AI: ${describeEyes(builder, independence.models.map((item) => item.vendor)).line}`),
  );
  write(`Report: ${reportPath}`);
  write(
    bundle === undefined
      ? `Receipt: ${receiptPath} (unsigned)`
      : `Receipt: ${receiptPath} (signed; bundle in receipt.dsse.json)`,
  );

  // The decision about the evidence, kept out of the signed receipt.
  // With no database there are no tables to cover, so table coverage isn't asked for.
  const basePolicy = appOnly ? { ...contract.policy, min_coverage: 0 } : contract.policy;
  const policy = evaluatePolicy(
    requireComplete ? { ...basePolicy, fail_on_not_tested: true, min_coverage: appOnly ? 0 : 1 } : basePolicy,
    result.probe.results,
    tableCoverage,
  );
  const notTestedCount = result.receipt.summary.not_tested ?? 0;
  // A changed contract changes what a result means, so it is never silent.
  const changed = contractChange(loadPassport(join(outDir, "passport.json")), result.receipt);
  if (changed !== undefined) {
    write(style.amber(changed));
  }
  const passport = recordRun(
    join(outDir, "passport.json"),
    {
      name: contract.app.name,
      repo: result.receipt.subject.repo,
      ...(contract.app.url === undefined ? {} : { url: contract.app.url }),
      ...(contract.app.owner === undefined ? {} : { owner: contract.app.owner }),
      ...(contract.app.data === undefined ? {} : { data: contract.app.data }),
    },
    result.receipt,
    receiptText,
    policy,
    tableCoverage,
    bundle !== undefined,
  );
  write(
    policy.passed
      ? notTestedCount > 0
        ? style.amber(
            `Policy: passed, with ${notTestedCount} ${notTestedCount === 1 ? "rule" : "rules"} not tested. Nothing was tried against a rule that wasn't tested.`,
          )
        : style.green("Policy: passed.")
      : style.red(`Policy: failed: ${policy.reasons.join("; ")}.`),
  );
  write(
    style.dim(
      `Passport: ${join(outDir, "passport.json")} (${passport.entries.length} ` +
        `${passport.entries.length === 1 ? "run" : "runs"}). See it with: validationroom passport`,
    ),
  );
  if ((result.receipt.summary.proven_fail ?? 0) > 0) {
    write("");
    write("The report explains each failure and has a prompt you can give your AI builder.");
  }
  // On someone's first few runs at a terminal, ask how it went. Never in CI.
  if (isInteractive(env) && passport.entries.length <= 3) {
    write("");
    write(style.dim(`Was anything wrong or confusing? Two minutes here helps: ${FEEDBACK_URL}`));
  }
  return policy.passed ? 0 : 1;
}

/**
 * Writes a receipt as an in-toto statement with the test-result predicate, the
 * shape other supply-chain tools read. It is a view of the receipt and holds
 * less than it. It is not signed here: the signed evidence is receipt.dsse.json.
 */
export function runExport(argv: string[], write: (line: string) => void): number {
  const given = argv[1] !== undefined && !argv[1].startsWith("--") ? argv[1] : undefined;
  const outDir = resolve(".validationroom");
  const source = resolve(given ?? readFlag(argv, "receipt") ?? join(outDir, "receipt.json"));
  const text = readIfPresent(source);
  if (text === undefined) {
    throw new UsageError(`No receipt at ${source}. Run validationroom verify first, or name a receipt file.`);
  }
  const { receipt } = parseReceiptFile(text);
  const contractName = readFlag(argv, "contract") ?? "validationroom.yaml";
  const url = readFlag(argv, "url");
  const statement = buildTestResultStatement(receipt, {
    contractName,
    ...(url === undefined ? {} : { url }),
  });
  const out = resolve(readFlag(argv, "out") ?? join(dirname(source), "receipt.intoto.json"));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(statement, null, 2)}\n`, "utf-8");
  const { predicate } = statement;
  write(`Statement: ${out}`);
  write(
    `Result: ${predicate.result} (${predicate.failedTests.length} failed, ${predicate.passedTests.length} passed, ` +
      `${predicate.warnedTests.length} not tested) for commit ${receipt.subject.commit.slice(0, 12)}`,
  );
  if (receipt.mode === "app-only") {
    write("This was an app-only run: no database tests are behind this result.");
  }
  write(
    "It is an in-toto statement with the test-result predicate (v0.1). It isn't signed: sign it in your own " +
      "pipeline, or use the signed receipt (receipt.dsse.json) as the evidence.",
  );
  return 0;
}

async function runCheck(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
): Promise<number> {
  const target = argv[1];
  if (target === undefined || target.startsWith("--")) {
    throw new UsageError("check needs a receipt file or receipt id.");
  }

  const nowFlag = readFlag(argv, "now");
  const now = nowFlag === undefined ? undefined : new Date(nowFlag);
  if (now !== undefined && Number.isNaN(now.getTime())) {
    throw new UsageError(`--now is not a date: ${nowFlag}`);
  }
  const commit = readFlag(argv, "commit") ?? gitCommit(process.cwd()) ?? undefined;
  const logUrl =
    readSetting(argv, "log-url", env, ["VALIDATIONROOM_LOG_URL"], DEFAULT_LOG_URL) ??
    DEFAULT_LOG_URL;

  const file = await readReceiptTarget({ target, logUrl });
  const result = await checkReceipt({
    receipt: file.receipt,
    ...(file.bundle === undefined ? {} : { bundle: file.bundle }),
    ...(file.bundle === undefined ? {} : { verifier: createSigstoreVerifier() }),
    ...(commit === undefined ? {} : { commit }),
    ...(now === undefined ? {} : { now }),
  });

  for (const line of formatCheckOutcome({
    receipt: file.receipt,
    result,
    ...(file.inclusion === undefined ? {} : { inclusion: file.inclusion }),
  })) {
    write(line);
  }
  return checkPassed(result, file.inclusion) ? 0 : 1;
}

async function runPublish(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
): Promise<number> {
  const receiptPath = required(
    readSetting(argv, "receipt", env, ["VALIDATIONROOM_RECEIPT"]),
    "--receipt",
    "VALIDATIONROOM_RECEIPT",
  );
  const logUrl =
    readSetting(argv, "log-url", env, ["VALIDATIONROOM_LOG_URL"], DEFAULT_LOG_URL) ??
    DEFAULT_LOG_URL;
  const published = await publishReceipt({ receiptPath: resolve(receiptPath), logUrl });
  write(`Published receipt ${published.id}.`);
  return 0;
}

/** The version in this package's package.json. */
export function cliVersion(): string {
  try {
    const pkg: unknown = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
    );
    return isRecord(pkg) && typeof pkg["version"] === "string" ? pkg["version"] : "unknown";
  } catch {
    return "unknown";
  }
}

function styleFor(env: CliEnv): Style {
  return makeStyle(useColour(env, process.stdout.isTTY === true));
}

/** The issue form for a person's first runs. Nothing is sent unless they open it. */
export const FEEDBACK_URL = "https://github.com/reynolds-uk/validationroom/issues/new?template=first-run.yml";

/** The terminal's width. Some terminals report 0 until they are resized. */
function terminalColumns(env: CliEnv): number {
  const reported = process.stdout.columns;
  if (reported !== undefined && reported > 0) {
    return reported;
  }
  const fromEnv = Number(env["COLUMNS"]);
  return Number.isInteger(fromEnv) && fromEnv > 0 ? fromEnv : 80;
}

function isInteractive(env: CliEnv): boolean {
  return process.stdout.isTTY === true && env["CI"] === undefined;
}

const COMMANDS = [
  ["shell", "the interactive session (what you get with no command)"],
  ["demo", "see it catch a missing sign-in check in a small app of ours"],
  ["setup", "do everything once: make the map, then have your coding agent check each change"],
  ["map", "ask your app who can reach what, and what changed since last time"],
  ["doctor", "check your setup"],
  ["start", "start a local copy of the app's database from its migrations"],
  ["use-local", "point the app's dev server at the local Supabase (.env.development.local)"],
  ["init", "read your app and draft the rules it should follow (best with an AI key)"],
  ["verify", "run the checks against local test users and write a report and receipt"],
  ["passport", "the app's record: who it is, where it stands and every run"],
  ["pqc <site>", "does a live site offer post-quantum key exchange (no setup needed)"],
  ["check <receipt>", "say whether a receipt still matches this commit"],
  ["mcp", "run as an MCP server for coding agents"],
  ["hooks <agent>", "have Cursor or Codex run the check by itself after each change"],
] as const;

/** `validationroom` with no arguments: what it is, what's ready, what to do next. */
async function runWelcome(
  env: CliEnv,
  print: (line: string) => void,
  shell = false,
): Promise<number> {
  const style = styleFor(env);
  // Going straight into the session: advise /commands, not shell commands.
  const write = shell ? (line: string) => print(forShell(line)) : print;
  // The big banner is for a person at a terminal; logs, pipes and CI get the small mark.
  const big = isInteractive(env)
    ? banner({
        version: cliVersion(),
        columns: terminalColumns(env),
        depth: colourDepth(env, useColour(env, true)),
        unicode: canDrawBlocks(env, process.platform),
      })
    : undefined;
  for (const line of big ?? logo(style, cliVersion())) {
    write(line);
  }
  const about = `${SUPPORTED_STACK} Nothing touches your live site.`;
  const aboutWidth = isInteractive(env) ? Math.min(78, terminalColumns(env) - 3) : 78;
  for (const line of wrap(about, Math.max(40, aboutWidth))) {
    write(`  ${line}`);
  }
  write("");

  if (isInteractive(env)) {
    const cwd = process.cwd();
    const checks = await runChecks({
      cwd,
      env: withLocalDefaults(withCredentials(env).env, cwd).env,
      checkKeys: true,
    });
    write(style.bold("  Setup"));
    for (const line of renderChecks(checks, style, shell ? forShell : undefined)) {
      write(line);
    }
    write("");
    write(`  ${style.bold("Next:")} ${nextStep(checks)}`);
    write("");
  }
  if (shell) {
    return 0;
  }

  write(style.bold("  Commands"));
  const width = Math.max(...COMMANDS.map(([name]) => name.length));
  for (const [name, text] of COMMANDS) {
    write(`  validationroom ${name.padEnd(width)}  ${style.dim(text)}`);
  }
  write("");
  write("Usage: validationroom <command> [options]   (--help for every option)");
  write("Docs: https://validationroom.com/docs");
  return 0;
}

export async function runDoctor(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void,
): Promise<number> {
  const cwd = projectDir(resolve(readFlag(argv, "app-dir") ?? process.cwd()));
  // Keys saved with /connect beat an app's own .env files: the app's key is
  // for the app, the saved one was chosen for ValidationRoom.
  const saved = withCredentials(env);
  const filled = withLocalDefaults(saved.env, cwd);
  // At a terminal, each provider is asked whether it accepts its key. Not in CI or when piped.
  const checks = await runChecks({ cwd, env: filled.env, checkKeys: isInteractive(env) });
  const style = styleFor(env);
  write(style.bold(`ValidationRoom doctor: ${cwd}`));
  // Inside the interactive session, advice names /commands.
  const reword = env["VR_SHELL"] === "1" ? forShell : undefined;
  for (const line of renderChecks(checks, style, reword)) {
    write(line);
  }
  if (filled.supabase !== undefined) {
    write(style.dim("  Supabase URL and keys come from `supabase status`, so you needn't set them."));
  }
  if (filled.fromDotEnv.length > 0) {
    write(style.dim(`  Read from .env: ${filled.fromDotEnv.join(", ")}`));
  }
  if (saved.fromSaved.length > 0) {
    write(style.dim(`  Saved with /connect: ${saved.fromSaved.join(", ")}`));
  }
  write("");
  write(`Next: ${nextStep(checks)}`);
  return checks.some((check) => check.level === "fail") ? 1 : 0;
}

/** Waits for Enter. False for Ctrl+C, Ctrl+D or a closed terminal. */
async function pressEnter(question: string): Promise<boolean> {
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<boolean>((resolve) => {
      reader.once("SIGINT", () => resolve(false));
      reader.once("close", () => resolve(false));
      void reader.question(`${question} `).then(() => resolve(true));
    });
  } finally {
    reader.close();
  }
}

/** What a one-off command can ask when a person is at a terminal. */
function terminalPrompts(env: CliEnv): MapPrompts | undefined {
  if (!isInteractive(env) || process.stdin.isTTY !== true) {
    return undefined;
  }
  return {
    confirm: (question) =>
      withKeys(async (terminal) => (await runMenu(terminal, question, ["yes", "no"])) === 0),
    tick: (question, choices, ticked) => withKeys((terminal) => runChecklist(terminal, question, choices, undefined, ticked)),
  };
}

export const contractAt = (path: string): Contract => readContract(readFileSync(path, "utf-8"), path);

/** An app folder with no map yet, whose settings don't rule one out. */
function shouldOfferMap(env: CliEnv): boolean {
  const folder = projectDir(process.cwd());
  const project = describeProject(folder);
  return (
    (project.hasPackageJson || project.hasSupabaseFolder) &&
    !existsSync(join(folder, MAP_FILE)) &&
    remoteDataSettings(folder, env).length === 0 &&
    nestedAppsNote(folder) === undefined
  );
}

/** Runs another program for setup, which only needs to know how it went. */
const setupExec: SetupExec = (command, args, cwd) => {
  const done = spawnSync(command, args, { cwd, encoding: "utf-8", timeout: 180_000, shell: process.platform === "win32" });
  const missing = done.error !== undefined && (done.error as NodeJS.ErrnoException).code === "ENOENT";
  return { code: missing ? undefined : (done.status ?? 1), output: `${done.stdout ?? ""}\n${done.stderr ?? ""}` };
};

async function setup(
  argv: string[],
  settings: CliEnv,
  write: (line: string) => void,
  prompts: MapPrompts | undefined,
  style: Style,
): Promise<number> {
  const { runSetup } = await import("./setup-command.js");
  return runSetup(
    argv,
    { env: settings, write, style, version: cliVersion(), exec: setupExec, ...(prompts === undefined ? {} : { prompts }) },
    contractAt,
  );
}

async function startShell(env: CliEnv): Promise<number> {
  const { runShell } = await import("./shell.js");
  const { runReposCommand } = await import("./repos.js");
  return runShell({
    env,
    style: styleFor(env),
    offerMap: shouldOfferMap(env),
    commands: {
      doctor: runDoctor,
      map: (argv, settings, write, prompts, onStarted) =>
        runMap(
          argv,
          { env: settings, write, style: styleFor(env), onStarted, ...(prompts === undefined ? {} : { prompts }) },
          contractAt,
        ),
      setup: (argv, settings, write, prompts) => setup(argv, settings, write, prompts, styleFor(env)),
      init: (argv, settings, write, ask, prompt) =>
        runInitCommand(argv, settings, write, ask, prompt),
      verify: runVerify,
      repos: runReposCommand,
      passport: runPassport,
      readContract: (path) => readContract(readFileSync(path, "utf-8"), path),
    },
  });
}

export function runPassport(argv: string[], env: CliEnv, write: (line: string) => void): number {
  const outDir = resolve(readFlag(argv, "out") ?? ".validationroom");
  const appDir = resolve(readFlag(argv, "app-dir") ?? process.cwd());
  const passport = loadPassport(join(outDir, "passport.json"));
  for (const line of renderPassport(passport, gitCommit(appDir) ?? undefined, styleFor(env))) {
    write(line);
  }
  return 0;
}

/** Runs the CLI. Returns the process exit code. */
export async function main(
  argv: string[],
  env: CliEnv,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
  writeError: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
): Promise<number> {
  if (argv[0] === "--version" || argv[0] === "-v") {
    write(cliVersion());
    return 0;
  }
  if (argv.includes("--help") || argv[0] === "help") {
    write(USAGE.trimEnd());
    return 0;
  }
  if (argv.length === 0) {
    const shell = isInteractive(env) && process.stdin.isTTY === true;
    const code = await runWelcome(env, write, shell);
    return shell ? await startShell(env) : code;
  }

  const command = argv[0];
  try {
    if (command === "doctor") {
      return await runDoctor(argv, env, write);
    }
    if (command === "shell") {
      return await startShell(env);
    }
    if (command === "demo") {
      const { runDemo } = await import("./demo-command.js");
      const attended = isInteractive(env) && process.stdin.isTTY === true;
      return await runDemo({ write, style: styleFor(env), ...(attended ? { pause: pressEnter } : {}) });
    }
    if (command === "pqc") {
      const { runPqc } = await import("./pqc.js");
      return await runPqc(argv, write, styleFor(env));
    }
    if (command === "passport") {
      return runPassport(argv, env, write);
    }
    if (command === "use-local") {
      const { runUseLocal } = await import("./use-local.js");
      return runUseLocal(projectDir(resolve(readFlag(argv, "app-dir") ?? process.cwd())), write);
    }
    if (command === "start") {
      const { afterStart, startLocalCopy } = await import("./start.js");
      const { realExec } = await import("./repos.js");
      const folder = projectDir(resolve(readFlag(argv, "app-dir") ?? process.cwd()));
      if (!(await startLocalCopy(folder, write, undefined, realExec))) {
        return 1;
      }
      for (const line of afterStart(folder)) {
        write(line);
      }
      return 0;
    }
    if (command === "repos") {
      const { runReposCommand } = await import("./repos.js");
      const folder = await runReposCommand(argv, env, write);
      return argv[1] !== undefined && folder === undefined ? 1 : 0;
    }
    const appDir = projectDir(resolve(readFlag(argv, "app-dir") ?? process.cwd()));
    const settings =
      command === "init" || command === "verify" || command === "map" || command === "setup"
        ? withLocalDefaults(withCredentials(env).env, appDir).env
        : env;
    if (command === "map") {
      const prompts = terminalPrompts(env);
      return await runMap(
        argv,
        { env: settings, write, style: styleFor(env), ...(prompts === undefined ? {} : { prompts }) },
        contractAt,
      );
    }
    if (command === "setup") {
      return await setup(argv, settings, write, terminalPrompts(env), styleFor(env));
    }
    if (command === "comment") {
      return runComment(argv, write);
    }
    if (command === "hooks") {
      const { HOOK_AGENTS, installHooks, isHookAgent, runHookFromStdin } = await import("./hooks-command.js");
      const running = argv[1] === "run";
      const agent = argv[running ? 2 : 1];
      if (!isHookAgent(agent)) {
        writeError(
          `validationroom: say which agent, ${HOOK_AGENTS.join(" or ")}, as in: npx validationroom hooks cursor. ` +
            "In Claude Code the plugin does this: https://validationroom.com/docs/claude-code",
        );
        return 2;
      }
      return running
        ? await runHookFromStdin(agent, fileURLToPath(new URL("./cli.js", import.meta.url)), write)
        : installHooks(agent, appDir, cliVersion(), argv.includes("--remove"), write);
    }
    if (command === "init") {
      return await runInitCommand(argv, settings, write);
    }
    if (command === "prompts") {
      return await runPromptsCommand(argv, withLocalDefaults(env, appDir).env, write);
    }
    if (command === "verify") {
      return await runVerify(argv, settings, write);
    }
    if (command === "check") {
      return await runCheck(argv, env, write);
    }
    if (command === "export") {
      return runExport(argv, write);
    }
    if (command === "publish") {
      return await runPublish(argv, env, write);
    }
    if (command === "mcp") {
      const { runMcpCommand } = await import("./mcp-command.js");
      // Each MCP tool call reads its own app's settings, from its app_dir.
      return await runMcpCommand(env);
    }
    writeError(`validationroom: unknown command "${command ?? ""}".`);
    writeError(USAGE.trimEnd());
    return 2;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeError(`validationroom: ${message}`);
    if (error instanceof UsageError) {
      writeError("Run `validationroom --help` for every option.");
    }
    return 2;
  }
}

/**
 * A file's text, or undefined when it doesn't exist. Reading and catching,
 * rather than checking first, leaves no gap for the file to change between.
 */
function readIfPresent(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}
