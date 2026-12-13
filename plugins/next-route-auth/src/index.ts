import {
  SEED_PERSONA_NAMES,
  failedObservation,
  makeObservation,
  type AppModel,
  type PersonaClient,
  type ProbeCase,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
} from "@validationroom/core";
import { noAnswer } from "./no-answer.js";

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

interface TableRef {
  name: string;
  primaryKey: string;
}

interface RoutePlan {
  method: string;
  path: string;
  actor: string;
  tables: TableRef[];
  problem?: string;
}

interface ParsedRoute {
  method: string;
  path: string;
  problem?: string;
}

function parseRoute(route: string): ParsedRoute {
  const match = /^([A-Z]+)\s+(\/\S*)$/.exec(route.trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    return {
      method: "GET",
      path: "/",
      problem: `Route "${route}" is not written as "METHOD /path".`,
    };
  }
  if (!METHODS.has(match[1])) {
    return {
      method: match[1],
      path: match[2],
      problem: `Route "${route}" uses an unknown method.`,
    };
  }
  return { method: match[1], path: match[2] };
}

function seededTables(model: AppModel): TableRef[] {
  return model.tables
    .filter((table) => table.schema === "public")
    .map((table) => {
      const primaryKey = table.columns.find((column) => column.is_primary_key === true);
      return primaryKey === undefined
        ? undefined
        : { name: table.name, primaryKey: primaryKey.name };
    })
    .filter((entry): entry is TableRef => entry !== undefined);
}

/** Prefers the table the route names, so a dynamic segment gets a row from it. */
function tablesForPath(tables: TableRef[], path: string): TableRef[] {
  const segments = path
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((segment) => segment.length > 0);
  const named = tables.filter((table) => segments.includes(table.name.toLowerCase()));
  return named.length === 0 ? tables : named;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function markerInRow(row: Record<string, unknown>): boolean {
  return Object.values(row).some(
    (value) => typeof value === "string" && /\bVR-[A-Za-z0-9_-]+/.test(value),
  );
}

function reader(context: Parameters<ProbePlugin["run"]>[1]): PersonaClient | undefined {
  for (const name of SEED_PERSONA_NAMES) {
    const persona = context.personas[name];
    if (persona !== undefined) {
      return persona;
    }
  }
  return Object.values(context.personas)[0];
}

async function findSeededId(
  context: Parameters<ProbePlugin["run"]>[1],
  tables: TableRef[],
): Promise<{ id: string } | { problem: string }> {
  const persona = reader(context);
  if (persona === undefined) {
    return { problem: "No authenticated persona is available to find a seeded row." };
  }

  for (const table of tables) {
    const response = await persona.rest(table.name, { query: "select=*&limit=20" });
    if (response.status >= 300 || !Array.isArray(response.body)) {
      continue;
    }
    const rows = response.body.filter(isRecord);
    const row = rows.find((candidate) => markerInRow(candidate));
    if (row === undefined) {
      continue;
    }
    const id = row[table.primaryKey];
    if (typeof id === "string" || typeof id === "number") {
      return { id: String(id) };
    }
  }

  return { problem: "No seeded row id was found to use in a dynamic route." };
}

function parseBody(text: string): unknown {
  if (text.trim().length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function pathHasBody(method: string): boolean {
  return method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
}

export const nextRouteAuthPlugin: ProbePlugin = {
  id: "vr/next-route-auth",
  version: "0.1.0",
  handles: ["route_auth"],
  permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    if (rule.type !== "route_auth") {
      return [];
    }

    const tables = seededTables(model);
    const cases: ProbeCase[] = [];
    for (const route of rule.routes) {
      const parsed = parseRoute(route);
      for (const actor of ["anon", ...SEED_PERSONA_NAMES]) {
        cases.push({
          id: `route:${parsed.method}:${parsed.path}:${actor}`,
          rule: rule.id,
          persona: actor,
          description: `${actor} calls ${parsed.method} ${parsed.path}`,
          params: {
            method: parsed.method,
            path: parsed.path,
            actor,
            tables: tablesForPath(tables, parsed.path),
            ...(parsed.problem === undefined ? {} : { problem: parsed.problem }),
          } satisfies RoutePlan,
        });
      }
    }

    return cases;
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as RoutePlan;
    const operation = params.method;
    const baseRequest = `${params.method} ${params.path}`;

    if (params.problem !== undefined) {
      return failedObservation(probeCase, operation, baseRequest, params.problem);
    }

    let concretePath = params.path;
    let shownPath = params.path;
    if (params.path.includes("*")) {
      const found = await findSeededId(context, params.tables);
      if ("problem" in found) {
        return failedObservation(probeCase, operation, baseRequest, found.problem);
      }
      concretePath = params.path.replace(/\*/g, encodeURIComponent(found.id));
      shownPath = params.path.replace(/\*/g, "<seeded>");
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    let body: string | undefined;
    if (pathHasBody(params.method)) {
      headers["Content-Type"] = "application/json";
      body = "{}";
    }

    const response = await context.http.as(params.actor).request({
      method: params.method,
      path: concretePath,
      headers,
      ...(body === undefined ? {} : { body }),
    });

    return makeObservation({
      probeCase,
      operation,
      request: `${params.method} ${shownPath}`,
      status: response.status,
      body: parseBody(response.body),
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "route_auth") {
      return { outcome: "not_tested", reason: "The plugin only judges route_auth rules." };
    }

    const anonymous = observations.filter((observation) => observation.persona === "anon");
    if (anonymous.length === 0) {
      return { outcome: "not_tested", reason: "No anon probe cases ran." };
    }

    const answered = anonymous.find((observation) => {
      if (observation.status === null) {
        return false;
      }
      // 401/403 prove a session check; 405 means the contract names a method
      // the route does not serve, which is a contract problem, not a bypass.
      return (
        observation.status >= 200 &&
        observation.status < 500 &&
        observation.status !== 401 &&
        observation.status !== 403 &&
        observation.status !== 405
      );
    });

    if (answered !== undefined) {
      return {
        outcome: "proven_fail",
        detail: `${answered.request} answered anon with HTTP ${answered.status ?? "no response"}.`,
        evidence_case: answered.case,
      };
    }

    const skipped = anonymous.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (skipped !== undefined) {
      return {
        outcome: "not_tested",
        reason: noAnswer(skipped),
      };
    }

    return { outcome: "not_reproduced" };
  },
};

export default nextRouteAuthPlugin;

export { routeIsolationPlugin } from "./isolation.js";
export { webhookSignaturePlugin, badSignatureHeaders } from "./webhook.js";
