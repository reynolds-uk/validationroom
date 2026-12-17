import type { Contract, Rule } from "./types/contract.js";

/**
 * Applies the contract's `routes:` block, where the owner says which routes a
 * visitor who isn't signed in may use and which only a signed-in user may use.
 *
 * - A route listed as public is taken out of every `route_auth` rule, so it is
 *   never tested as one that must refuse a visitor.
 * - A route listed as private that no rule already names gets a `route_auth`
 *   rule of its own, so it is tested even when the scan of the code missed it.
 *
 * The contract file is not changed. Both the run and the receipt use the
 * contract this returns, so what was tested is what the receipt lists.
 */
export const OWNER_PRIVATE_RULE_ID = "owner-listed-private-routes";

function samePath(path: string): string {
  return path
    .split("/")
    .map((segment) =>
      segment.startsWith(":") || (segment.startsWith("[") && segment.endsWith("]")) ? "*" : segment,
    )
    .join("/");
}

/** "GET /api/notes/:id" as "GET /api/notes/*", so spellings of one route compare equal. */
export function routeKey(route: string): string {
  const match = /^\s*([A-Za-z]+)\s+(\S+)\s*$/.exec(route);
  return match === null ? route.trim() : `${(match[1] as string).toUpperCase()} ${samePath(match[2] as string)}`;
}

function namedByRule(rule: Rule): string[] {
  if (
    rule.type === "route_auth" ||
    rule.type === "route_isolation" ||
    rule.type === "private_content" ||
    rule.type === "webhook_signature"
  ) {
    return rule.routes;
  }
  return [];
}

export function applyRouteLists(contract: Contract): Contract {
  const publicRoutes = new Set((contract.routes?.public ?? []).map(routeKey));
  const privateRoutes = contract.routes?.private ?? [];
  if (publicRoutes.size === 0 && privateRoutes.length === 0) {
    return contract;
  }

  const rules: Rule[] = contract.rules.map((rule) =>
    rule.type === "route_auth"
      ? { ...rule, routes: rule.routes.filter((route) => !publicRoutes.has(routeKey(route))) as [string, ...string[]] }
      : rule,
  );

  const named = new Set(rules.flatMap(namedByRule).map(routeKey));
  const uncovered = privateRoutes.filter(
    (route) => !named.has(routeKey(route)) && !publicRoutes.has(routeKey(route)),
  );
  if (uncovered.length > 0 && !rules.some((rule) => rule.id === OWNER_PRIVATE_RULE_ID)) {
    rules.push({
      id: OWNER_PRIVATE_RULE_ID,
      type: "route_auth",
      routes: uncovered as [string, ...string[]],
      plain: "Routes you listed as private don't answer a visitor who isn't signed in.",
    });
  }
  return { ...contract, rules: rules as [Rule, ...Rule[]] };
}
