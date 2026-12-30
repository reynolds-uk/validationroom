import { routeKey, type AppModel, type Contract, type Rule } from "@validationroom/core";
import { WEBHOOK_PATH } from "./draft.js";

// For an app with no Supabase project, init lists the routes it found and asks
// which ones a visitor who isn't signed in may use. The answer becomes the
// contract's `routes:` block, and one route_auth rule covers the private ones.
// Nothing here is drafted by a model: the owner's answer, or a plain guess, is
// all there is.

export interface RouteLists {
  public: string[];
  private: string[];
}

/** Path segments that a visitor has to be able to reach to sign in or to be checked on. */
const OPEN_SEGMENT =
  /^(?:login|log-in|signin|sign-in|signup|sign-up|register|logout|sign-out|signout|auth|session|csrf|health|healthz|ready|ping|status|version|favicon\.ico|robots\.txt)$/i;

/** Every route the scan found, as "METHOD /path", in a stable order. */
export function routeList(model: AppModel): string[] {
  return model.api_routes
    .flatMap((route) => route.methods.map((method) => `${method} ${route.path}`))
    .sort();
}

/**
 * A plain guess at which routes are private: every route that changes
 * something, and every route under /api, unless its path is about signing in
 * or checking that the app is up. A webhook is sent by a service, which never
 * signs in, so it has a rule of its own about signatures. The owner edits it.
 */
export function guessRoutes(found: string[]): RouteLists {
  const lists: RouteLists = { public: [], private: [] };
  for (const route of found) {
    const [method = "GET", path = "/"] = route.split(" ");
    const open = path.split("/").some((segment) => OPEN_SEGMENT.test(segment));
    const webhook = method === "POST" && WEBHOOK_PATH.test(path);
    const guarded = !open && !webhook && (method !== "GET" || /^\/api(?:\/|$)/i.test(path));
    (guarded ? lists.private : lists.public).push(route);
  }
  return lists;
}

/** The guess, put right by what the access map knows: the owner's own answers, and what the app refused. */
export function guessFromMap(
  guess: string[],
  found: string[],
  known: { open: string[]; closed: string[] } | undefined,
): string[] {
  if (known === undefined) {
    return guess;
  }
  const open = new Set([...guess, ...known.open].map(routeKey));
  known.closed.forEach((route) => open.delete(routeKey(route)));
  return found.filter((route) => open.has(routeKey(route)));
}

/**
 * Reads the owner's answer to "which of these may a visitor use?". Numbers
 * point at the list, "all" and "none" take the whole list or nothing, and an
 * empty answer takes the guess. Anything it can't match is returned so the
 * caller can say so.
 */
export function readPublicChoice(
  answer: string,
  found: string[],
  guess: string[],
): { chosen: string[]; ignored: string[] } {
  const text = answer.trim();
  if (text.length === 0) {
    return { chosen: guess, ignored: [] };
  }
  if (/^all$/i.test(text)) {
    return { chosen: found, ignored: [] };
  }
  if (/^none$/i.test(text)) {
    return { chosen: [], ignored: [] };
  }
  const chosen = new Set<string>();
  const ignored: string[] = [];
  for (const token of text.split(/[,\n]/).map((part) => part.trim()).filter(Boolean)) {
    const index = /^\d+$/.test(token) ? Number(token) - 1 : -1;
    const byNumber = index >= 0 ? found[index] : undefined;
    const byText = found.find((route) => route.toLowerCase() === token.toLowerCase());
    const hit = byNumber ?? byText;
    if (hit === undefined) {
      ignored.push(token);
    } else {
      chosen.add(hit);
    }
  }
  return { chosen: found.filter((route) => chosen.has(route)), ignored };
}

export const ROUTES_RULE_ID = "routes-need-sign-in";

/** The `routes:` block and the rule that covers the private routes. */
export function routesFrom(
  found: string[],
  publicRoutes: string[],
): { routes: RouteLists; rule?: Rule } {
  const open = new Set(publicRoutes);
  const routes: RouteLists = {
    public: found.filter((route) => open.has(route)),
    private: found.filter((route) => !open.has(route)),
  };
  if (routes.private.length === 0) {
    return { routes };
  }
  return {
    routes,
    rule: {
      id: ROUTES_RULE_ID,
      type: "route_auth",
      routes: routes.private as [string, ...string[]],
      plain: "Routes that need a signed-in user don't answer a visitor who isn't signed in.",
    },
  };
}

/**
 * Takes out drafted route_auth rules that the routes: block already covers, so
 * no route is tested twice and the report has no two lines that say the same
 * thing. A rule is covered when every route in it is in the block. Rules with
 * the given ids (the owner's own, and the block's rule) are kept.
 */
export function withoutCoveredRouteRules(rules: Rule[], routes: RouteLists, keep: Set<string>): Rule[] {
  const listed = new Set([...routes.public, ...routes.private].map(routeKey));
  return rules.filter(
    (rule) =>
      keep.has(rule.id) ||
      rule.type !== "route_auth" ||
      !rule.routes.every((route) => listed.has(routeKey(route))),
  );
}

/** True when the contract already says which routes are public and private. */
export function hasRoutesBlock(contract: Contract | undefined): boolean {
  return contract?.routes !== undefined;
}

export function patternRoutesNote(model: AppModel): string | undefined {
  // Counted the way the list is shown: one for each method of each path.
  const count = model.api_routes
    .filter((route) => route.confidence === "pattern")
    .reduce((total, route) => total + route.methods.length, 0);
  return count === 0
    ? undefined
    : `Found ${count} ${count === 1 ? "route" : "routes"} by reading the code. There may be more. ` +
        "Add any that are missing under routes: in validationroom.yaml.";
}

/**
 * Reads the answer to "Does more than one person sign in to this app?".
 * Yes-like answers are "many", no-like answers are "one", and anything else,
 * including an empty answer, says nothing, so the contract is left alone.
 */
export function readUsersAnswer(answer: string): "one" | "many" | undefined {
  const text = answer.trim().toLowerCase();
  if (/^(y|yes|yeah|yep|many|more|more than one|several|lots)\b/.test(text)) {
    return "many";
  }
  if (/^(n|no|nope|one|just me|only me|only one|single|just one)\b/.test(text)) {
    return "one";
  }
  return undefined;
}

/**
 * Routes that look like records a user owns: one that makes a record
 * (POST /notes) beside one that reads a single record (GET /notes/*). Says how
 * to test that one signed-in user can't reach another's. Undefined when no
 * such pair is found.
 */
export function ownershipHint(routes: string[]): string | undefined {
  const set = new Set(routes);
  const pairs: string[] = [];
  for (const route of routes) {
    const match = /^POST (\/\S+)$/.exec(route);
    const base = match?.[1];
    if (base !== undefined && !base.includes("*") && set.has(`GET ${base}/*`)) {
      pairs.push(`${route} with GET ${base}/*`);
    }
  }
  if (pairs.length === 0) {
    return undefined;
  }
  return (
    `These look like records that each belong to one user: ${pairs.slice(0, 3).join("; ")}` +
    `${pairs.length > 3 ? ` and ${pairs.length - 3} more` : ""}. ` +
    "To test that one signed-in user can't read, change or delete another's, add an auth: block " +
    "and an ownership rule to the contract. The docs show both under \"Apps with their own sign-in\"."
  );
}
