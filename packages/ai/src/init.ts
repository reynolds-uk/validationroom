import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { draftAuth, draftOwnership, type AuthBlock } from "./ownership.js";
import {
  discoverApp,
  discoverAppFromSource,
  serialiseAppModel,
  type AppIntent,
  type AppModel,
  type Contract,
  ruleIsAboutOtherUsers,
  type Rule,
} from "@validationroom/core";
import type { PromptCache } from "./cache.js";
import { PromptCache as Cache } from "./cache.js";
import type { ModelClient } from "./model.js";
import { debugRoutes, draftRulesFromSchema, SCHEMA_DRAFT_NOTE, webhookRoutes } from "./draft.js";
import {
  applyAnswers,
  filterCovered,
  hasIntent,
  mergeRules,
  describeOutcome,
  proposeRulesDetailed,
  ruleKey,
  rulesFromAgent,
  type MergeResult,
  type RuleQuestion,
} from "./rules.js";
import { describeApp, leftOutNote, needsSignIn, usesSupabaseSignIn } from "./sign-in.js";
import {
  guessFromMap,
  guessRoutes,
  ownershipHint,
  patternRoutesNote,
  routeList,
  routesFrom,
  ROUTES_RULE_ID,
  withoutCoveredRouteRules,
} from "./routes-block.js";
import { sha256Hex, stableJson } from "./util.js";

/**
 * A rule for views that run with their owner's rights over tables with row
 * level security, when Supabase's API serves them: such a view shows rows the
 * tables' own rules keep back. Views a private rule already names are left out.
 */
export function viewsRule(model: AppModel, existing: Rule[]): Rule | undefined {
  const guarded = new Set(
    model.tables.filter((table) => table.rls_enabled).map((table) => `${table.schema}.${table.name}`),
  );
  const named = new Set(existing.flatMap((rule) => (rule.type === "private" ? rule.tables : [])));
  const views = (model.views ?? [])
    .filter(
      (view) =>
        !view.security_invoker &&
        (view.anon_can_select || view.authenticated_can_select) &&
        view.base_tables.some((table) => guarded.has(table)),
    )
    .map((view) => `${view.schema}.${view.name}`)
    .filter((name) => !named.has(name));
  if (views.length === 0) {
    return undefined;
  }
  const taken = new Set(existing.map((rule) => rule.id));
  let id = "views-keep-table-rules";
  for (let n = 2; taken.has(id); n += 1) {
    id = `views-keep-table-rules-${n}`;
  }
  return {
    id,
    type: "private",
    tables: views as [string, ...string[]],
    signed_in: true,
    plain: "Views don't show rows that the tables' own rules keep private.",
  };
}

/**
 * Rules every app gets, whatever it is for: no secret key in the browser,
 * webhook routes that check signatures, and debug or test routes that don't
 * answer anonymous visitors. Each one is added only when it applies.
 */
export function standardRules(model: AppModel, appOnly = false): Rule[] {
  // An app with no Supabase project has no service-role key to name.
  const rules: Rule[] = [
    appOnly
      ? { ...CLIENT_SECRETS_RULE, plain: "No secret key is written into the code or reaches the browser." }
      : CLIENT_SECRETS_RULE,
  ];
  const webhooks = webhookRoutes(model);
  if (webhooks.length > 0) {
    rules.push({
      id: "webhooks-check-signatures",
      type: "webhook_signature",
      routes: webhooks as [string, ...string[]],
      plain: "Webhook routes refuse a request that isn't signed by the service that sends it.",
    });
  }
  const debug = debugRoutes(model);
  if (debug.length > 0) {
    rules.push({
      id: "debug-routes-need-sign-in",
      type: "route_auth",
      routes: debug as [string, ...string[]],
      plain: "Debug, test and seed routes don't answer visitors who aren't signed in.",
    });
  }
  return rules;
}

/** Said when neither a model nor the schema gave a table or bucket rule. */
export const NOTHING_FROM_SCHEMA =
  "The schema alone didn't point to a rule about whose data is whose: no table has a column " +
  "holding the signed-in user's id, and no storage bucket is private. The contract has the " +
  "check that no secret key reaches the browser. To add rules about your data, add an AI key " +
  "(validationroom, then /connect; OpenRouter has free models) or write them in " +
  "validationroom.yaml yourself.";

/** Said when an app with no Supabase project got no rule beyond the standard ones. */
export const NOTHING_FROM_SCHEMA_APP_ONLY =
  "This app has no Supabase project, so there are no table or bucket rules to draft. The " +
  "contract has the check that no secret key reaches the browser, and checks for webhook and " +
  "debug routes where they were found. To test other routes, write checks in validationroom.yaml " +
  "(see docs/checks.md).";

/** The rule init adds to every new contract. */
export const CLIENT_SECRETS_RULE: Rule = {
  id: "no-secret-keys-in-browser",
  type: "client_secrets",
  plain:
    "No secret key, such as the Supabase service-role key, is written into the code or reaches the browser.",
};

export type DiscoverFunction = (options: {
  supabaseUrl: string;
  anonKey: string;
  dbUrl: string;
  appDir: string;
  fetchImpl?: typeof fetch;
}) => Promise<AppModel>;

export interface InitOptions {
  /** What the access map already says: routes the owner confirmed as open, and routes that refused a visitor. */
  knownRoutes?: { open: string[]; closed: string[] };
  appDir: string;
  /** The three Supabase settings are left out for an app with no Supabase project. */
  supabaseUrl?: string;
  anonKey?: string;
  dbUrl?: string;
  /** Where relative paths resolve from, usually the repo root. */
  cwd: string;
  /** The AI vendors to ask. With none, the rules are drafted from the schema alone. */
  clients: ModelClient[];
  /** Asks one question and returns the answer. An empty answer takes the default. */
  ask: (question: RuleQuestion) => Promise<string>;
  /** Asks several yes or no questions at once. Returns the answers by question id, or undefined to ask one at a time. */
  askTogether?: (questions: RuleQuestion[]) => Promise<Record<string, string> | undefined>;
  /** Rules the person's coding agent suggests, read and checked like a model's. No model is asked when they're given. */
  proposed?: readonly unknown[];
  /** How to sign in, as the coding agent read it from the code. Used when the contract doesn't say. */
  proposedAuth?: AuthBlock;
  /** True when the person can be asked about rules that make records in their app. They are never added unasked. */
  askOwnership?: boolean;
  /** True when the person supplied two test users through settings, so no sign-up is needed. */
  hasTestUsers?: boolean;
  contractPath?: string;
  cacheDir?: string;
  appName?: string;
  existingContract?: Contract;
  /**
   * What the owner says the app is for. Given to the models with the app
   * model, and kept in the contract. Defaults to the existing contract's.
   */
  intent?: AppIntent;
  /**
   * Called with what the scan found, before any rule is drafted. It can show
   * the owner and return what they say is different, which the models are
   * given and the contract keeps.
   */
  /**
   * For an app with no Supabase project: shown the routes the scan found and
   * a guess at the public ones, returns the routes the owner says a visitor
   * who isn't signed in may use. Without it the guess is written as it is.
   */
  /**
   * Asks whether more than one person signs in to the app. Called when the
   * contract doesn't already say. "one" keeps rules about one user reaching
   * another's data out of the contract; the answer is written to app.users.
   */
  askUsers?: () => Promise<"one" | "many" | undefined>;
  askPublicRoutes?: (found: string[], guess: string[]) => Promise<string[] | undefined>;
  onFacts?: (facts: string[]) => Promise<{ correction?: string; intent?: AppIntent } | undefined>;
  /** The app's source folder, read for signs of sign-in. Defaults to appDir. */
  sourceDir?: string;
  /** For tests; defaults to the real discovery. */
  discover?: DiscoverFunction;
  fetchImpl?: typeof fetch;
}

export interface InitResult {
  contract: Contract;
  path: string;
  questions: RuleQuestion[];
  answers: Record<string, string>;
  cached: boolean;
  proposed: number;
  /** Things the person should know: a vendor that failed, or a single-vendor run. */
  warnings: string[];
}

type RulesCache = Record<string, MergeResult>;

const NEVER_WITHOUT_AI =
  "What you said must never happen is kept in the contract, but turning it into checks " +
  "needs an AI model. Add a key (validationroom, then /connect) and run init again, or " +
  "write a journey for each one yourself (see docs/checks.md).";

function readRulesCache(path: string): RulesCache {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }

  const cache: RulesCache = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof entry === "object" &&
      entry !== null &&
      Array.isArray((entry as Record<string, unknown>)["rules"]) &&
      Array.isArray((entry as Record<string, unknown>)["questions"]) &&
      Array.isArray((entry as Record<string, unknown>)["dropped"])
    ) {
      cache[key] = entry as MergeResult;
    }
  }
  return cache;
}

function writeRulesCache(path: string, cache: RulesCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(cache, null, 2)}\n`, "utf-8");
}

/**
 * Discover, propose, ask and assemble a contract. The rules cache is keyed on
 * the app-model hash, and rules already in the contract are kept, so a re-run
 * only asks about new tables and routes.
 */
/** Puts one drafted ownership rule to the owner, saying what the test does to their local app. */
function ownershipQuestion(rule: Rule): RuleQuestion {
  const key = ruleKey(rule);
  return {
    id: `q_${rule.id.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}_keep`,
    ruleKey: key,
    question:
      `${rule.plain ?? rule.id} Should this always be true? ` +
      "Testing it signs in two test users and makes a record in your local app.",
    kind: "keep",
    options: ["yes", "no"],
    default: "yes",
    base: rule,
  };
}

export async function runInit(options: InitOptions): Promise<InitResult> {
  const contractPath = options.contractPath ?? join(options.cwd, "validationroom.yaml");
  const cacheDir = options.cacheDir ?? join(options.cwd, ".validationroom");
  const cache: PromptCache = Cache.load(join(cacheDir, "ai-cache.json"));
  const rulesCachePath = join(cacheDir, "rules-cache.json");

  const discover = options.discover ?? discoverApp;
  const { supabaseUrl, anonKey, dbUrl } = options;
  const appOnly = supabaseUrl === undefined || anonKey === undefined || dbUrl === undefined;
  const model =
    supabaseUrl === undefined || anonKey === undefined || dbUrl === undefined
      ? discoverAppFromSource(options.appDir)
      : await discover({
          supabaseUrl,
          anonKey,
          dbUrl,
          appDir: options.appDir,
          ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        });
  const nothingFromSchema = appOnly ? NOTHING_FROM_SCHEMA_APP_ONLY : NOTHING_FROM_SCHEMA;

  // Say what the scan found before drafting anything, so the owner can put it right.
  const sourceDir = options.sourceDir ?? options.appDir;
  const facts = appOnly
    ? describeApp(model, sourceDir)
        .filter((fact) => !fact.startsWith("Nothing signs people in with Supabase"))
        .map((fact) =>
          fact === "No tables in the public schema."
            ? "No Supabase project, so there are no tables to test. The app's own routes are tested."
            : fact,
        )
    : describeApp(model, sourceDir);
  const said = await options.onFacts?.(facts);
  const correction = (said?.correction ?? "").trim();
  const given = hasIntent(options.intent)
    ? options.intent
    : hasIntent(said?.intent)
      ? said?.intent
      : hasIntent(options.existingContract?.app.intent)
        ? options.existingContract?.app.intent
        : undefined;
  const intent: AppIntent | undefined =
    correction.length === 0
      ? given
      : {
          ...(given ?? {}),
          users: [given?.users, `The owner says the scan got this wrong: ${correction}`]
            .filter((part) => part !== undefined && part.length > 0)
            .join(" "),
        };
  // The owner's words and what the scan found change what the models propose,
  // so both are part of the key.
  const appModelHash = sha256Hex(
    serialiseAppModel(model) +
      (intent === undefined ? "" : `\n${stableJson(intent)}`) +
      `\n${facts.join("\n")}`,
  );
  const rulesCache = readRulesCache(rulesCachePath);
  let merge = options.proposed === undefined ? rulesCache[appModelHash] : undefined;
  const cached = merge !== undefined;
  let proposed = 0;
  const warnings: string[] = [];

  if (options.proposed !== undefined) {
    // Never cached: the agent may put a rejected rule right and send it again.
    const read = rulesFromAgent(options.proposed, model);
    merge = read.merge;
    proposed = read.merge.questions.length;
    for (const reason of read.rejected) {
      warnings.push(`A suggested rule was left out: ${reason}.`);
    }
  }

  if (merge === undefined && options.clients.length === 0) {
    const drafted = draftRulesFromSchema(model);
    proposed = drafted.length;
    merge = { rules: drafted, questions: [], dropped: [] };
    warnings.push(drafted.length === 0 ? nothingFromSchema : SCHEMA_DRAFT_NOTE);
    if ((intent?.never ?? []).length > 0) {
      warnings.push(NEVER_WITHOUT_AI);
    }
  }

  if (merge === undefined) {
    const { proposals, outcomes } = await proposeRulesDetailed({
      appModel: model,
      clients: options.clients,
      cache,
      ...(intent === undefined ? {} : { intent }),
      facts,
    });
    // A vendor counts as answering when its call worked and its reply could be
    // read. An empty list is a valid answer; a list of unreadable rules is not.
    const answering = outcomes.filter(
      (outcome) =>
        outcome.error === undefined && (outcome.usable > 0 || outcome.rejected.length === 0),
    );
    if (answering.length === 0) {
      // A refused key or an outage shouldn't stop the person: draft from the
      // schema instead, and say why.
      const drafted = draftRulesFromSchema(model);
      warnings.push(
        "No AI model answered (" +
          outcomes.map((outcome) => describeOutcome(outcome)).join("; ") +
          "). If a key was refused, replace it with /connect.",
      );
      warnings.push(drafted.length === 0 ? nothingFromSchema : SCHEMA_DRAFT_NOTE);
      proposed = drafted.length;
      merge = { rules: drafted, questions: [], dropped: [] };
    } else {
      for (const outcome of outcomes) {
        if (!answering.includes(outcome)) {
          warnings.push(`Left out of this run: ${describeOutcome(outcome)}`);
        }
      }
      if (answering.length === 1) {
        warnings.push(
          `Only ${answering[0]?.vendor ?? "one vendor"} answered, so no second vendor ` +
            "checked these rules. Review the contract before relying on it.",
        );
      }
      proposed = proposals.length;
      merge = mergeRules(
        proposals,
        answering.map((outcome) => outcome.vendor),
        model,
      );
      // Only cache a result that every configured vendor contributed to, so a
      // transient failure is retried next time rather than remembered.
      if (answering.length === outcomes.length) {
        rulesCache[appModelHash] = merge;
        writeRulesCache(rulesCachePath, rulesCache);
      }
    }
  }

  // Rules about signed-in users only make sense in an app that signs people in.
  if (!appOnly && (options.clients.length > 0 || options.proposed !== undefined) && !usesSupabaseSignIn(model, sourceDir)) {
    const leftOut = [
      ...merge.rules.filter(needsSignIn),
      ...merge.questions.map((question) => question.base).filter(needsSignIn),
    ];
    if (leftOut.length > 0) {
      merge = {
        ...merge,
        rules: merge.rules.filter((rule) => !needsSignIn(rule)),
        questions: merge.questions.filter((question) => !needsSignIn(question.base)),
      };
      warnings.push(leftOutNote(leftOut));
    }
  }

  // With one user there is nobody else's data to reach, so no rule about it is drafted.
  const users = options.existingContract?.app.users ?? (await options.askUsers?.());
  if (users === "one") {
    merge = {
      ...merge,
      rules: merge.rules.filter((rule) => !ruleIsAboutOtherUsers(rule)),
      questions: merge.questions.filter((question) => !ruleIsAboutOtherUsers(question.base)),
    };
  }

  // Two signed-in users can be tested through the app's own sign-in, once the
  // contract says how to sign in. The owner knows which records are private and
  // the code doesn't, so each rule is put to them and none is added unasked.
  const isOwnership = (rule: Rule): boolean => rule.type === "ownership";
  const auth =
    options.existingContract?.auth ?? options.proposedAuth ?? (appOnly ? draftAuth(model, sourceDir) : undefined);
  const canSignIn = auth !== undefined || options.hasTestUsers === true;
  if (!appOnly) {
    merge = {
      ...merge,
      rules: merge.rules.filter((rule) => !isOwnership(rule)),
      questions: merge.questions.filter((question) => !isOwnership(question.base)),
    };
  } else {
    const suggested = [...merge.rules.filter(isOwnership), ...merge.questions.map(({ base }) => base).filter(isOwnership)];
    const drafts =
      users === "one" || !canSignIn || options.askOwnership !== true
        ? []
        : suggested.length > 0
          ? suggested
          : draftOwnership(model, options.appDir);
    if (suggested.length > 0 && users !== "one" && !canSignIn) {
      warnings.push(
        "Rules about one user reaching another's records were left out, because nothing says how to sign two test users in. " +
          "See https://validationroom.com/docs/own-sign-in",
      );
    }
    merge = {
      ...merge,
      rules: merge.rules.filter((rule) => !isOwnership(rule)),
      questions: [...merge.questions.filter((question) => !isOwnership(question.base)), ...drafts.map(ownershipQuestion)],
    };
    proposed = Math.max(proposed, merge.rules.length + merge.questions.length);
  }

  if (options.existingContract !== undefined) {
    merge = filterCovered(merge, options.existingContract.rules);
  }

  const together = merge.questions.length > 1 ? await options.askTogether?.(merge.questions) : undefined;
  const answers: Record<string, string> = { ...together };
  for (const question of merge.questions) {
    if (answers[question.id] !== undefined) {
      continue;
    }
    const answer = (await options.ask(question)).trim();
    answers[question.id] = answer.length > 0 ? answer : question.default;
  }

  const newRules = applyAnswers(merge, answers);
  const existingRules = options.existingContract?.rules ?? [];
  const rules = [...existingRules, ...newRules];
  // Every app should keep secret keys out of the browser, whatever it is for,
  // so this rule is added unless the contract already has one. The owner can
  // take it out of the contract. It also means a contract is never empty, so
  // an app with no user-owned table still gets a run.
  for (const rule of standardRules(model, appOnly)) {
    const covered = rules.some(
      (existing) =>
        existing.id === rule.id ||
        (rule.type !== "route_auth" && existing.type === rule.type),
    );
    if (!covered) {
      rules.push(rule);
    }
  }
  // An app with no Supabase project is judged by its own routes, so the
  // contract says which of them are private.
  let routes: Contract["routes"] = options.existingContract?.routes;
  if (appOnly) {
    const note = patternRoutesNote(model);
    if (note !== undefined) {
      warnings.push(note);
    }
    const found = routeList(model);
    if (routes === undefined && found.length > 0) {
      const guess = guessFromMap(guessRoutes(found).public, found, options.knownRoutes);
      const said = await options.askPublicRoutes?.(found, guess);
      if (said === undefined) {
        warnings.push(
          "The routes: block in the contract is a guess: every route that changes something, and " +
            "every route under /api, is marked private, apart from webhooks. Edit it to say which routes a visitor who " +
            "isn't signed in may use.",
        );
      }
      const made = routesFrom(found, said ?? guess);
      routes = made.routes;
      if (made.rule !== undefined && !rules.some((rule) => rule.id === made.rule?.id)) {
        rules.push(made.rule);
      }
      // The block's rule tests every private route, so a drafted rule for the
      // same routes would only test them a second time.
      const keep = new Set([ROUTES_RULE_ID, ...existingRules.map((rule) => rule.id)]);
      const kept = withoutCoveredRouteRules(rules, made.routes, keep);
      rules.splice(0, rules.length, ...kept);
    }
    // Records that look as if each belongs to one user can be tested with two
    // signed-in users, once the contract says how to sign in. Never drafted
    // silently: the owner knows which records are private, the code doesn't.
    if (users !== "one" && !rules.some((rule) => rule.type === "ownership")) {
      const hint = ownershipHint(found);
      if (hint !== undefined && !(canSignIn && options.askOwnership === true)) {
        warnings.push(hint);
      }
    }
  }
  const views = viewsRule(model, rules);
  if (views !== undefined) {
    rules.push(views);
  }

  const contract: Contract = {
    ...(options.existingContract ?? {}),
    version: "0.1",
    app: {
      // Keep everything the owner wrote about the app: builder, url, owner, data.
      ...(options.existingContract?.app ?? {}),
      name:
        options.appName ??
        options.existingContract?.app.name ??
        basename(options.cwd).replace(/[^a-zA-Z0-9-]+/g, "-"),
      ...(users === undefined ? {} : { users }),
      ...(intent === undefined ? {} : { intent }),
    },
    ...(routes === undefined ? {} : { routes }),
    ...(auth === undefined || !rules.some((rule) => rule.type === "ownership") ? {} : { auth }),
    ...(options.existingContract?.personas === undefined
      ? {}
      : { personas: options.existingContract.personas }),
    rules: rules as [Rule, ...Rule[]],
    ...(options.existingContract?.out_of_scope === undefined
      ? {}
      : { out_of_scope: options.existingContract.out_of_scope }),
  };

  return {
    contract,
    path: contractPath,
    questions: merge.questions,
    answers,
    cached,
    proposed,
    warnings,
  };
}
