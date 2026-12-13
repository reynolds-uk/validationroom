import {
  SEED_PERSONA_NAMES,
  failedObservation,
  makeObservation,
  type AppModel,
  type ProbeCase,
  type ProbeObservation,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
} from "@validationroom/core";
import { noAnswer } from "./no-answer.js";

// route_isolation: an app route that takes a row id must only return the
// caller's own row. This tests the app's own server code, which often reads
// with the service key and so skips the database's row rules entirely.
//
// For each route: test user A asks for A's own row (the control), and test
// user B asks for A's row (the probe). The rule fails only if B's response
// carries A's seed marker. If A can't read their own row, the app didn't
// accept the test session, so B's refusal proves nothing: not_tested.

const OWNER = SEED_PERSONA_NAMES[0];
const OTHER = SEED_PERSONA_NAMES[1];
const OWNER_TAG = "-A";

/** [id], :id or * — the first one is replaced by the row id. */
/** A dynamic segment of a route: [id], :id or *. Matched one whole segment at a time. */
const PLACEHOLDER_SEGMENT = /^(?:\[[^\]/]+\]|:[A-Za-z_]\w*|\*)$/;

/** True when the route has a dynamic segment. */
function hasPlaceholder(template: string): boolean {
  return template.split("/").some((segment) => PLACEHOLDER_SEGMENT.test(segment));
}

/** The route with its first dynamic segment replaced by the value. */
function fillPlaceholder(template: string, value: string): string {
  const segments = template.split("/");
  const index = segments.findIndex((segment) => PLACEHOLDER_SEGMENT.test(segment));
  if (index >= 0) {
    segments[index] = value;
  }
  return segments.join("/");
}

interface Plan {
  method: string;
  template: string;
  table: string;
  role: "control" | "probe";
  problem?: string;
}

function planRoute(route: string, table: string): Omit<Plan, "role"> {
  const match = /^([A-Z]+)\s+(\/\S*)$/.exec(route.trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    return {
      method: "GET",
      template: "/",
      table,
      problem: `Route "${route}" is not written as "METHOD /path".`,
    };
  }
  const method = match[1];
  const template = match[2];
  if (method !== "GET") {
    return {
      method,
      template,
      table,
      problem: `Only GET routes are tested in 0.1, so "${route}" was left alone.`,
    };
  }
  if (!hasPlaceholder(template)) {
    return {
      method,
      template,
      table,
      problem: `Route "${route}" has no id in the path ([id], :id or *).`,
    };
  }
  return { method, template, table };
}

function tableExists(model: AppModel, table: string): boolean {
  const [schema, name] = table.includes(".") ? table.split(".") : ["public", table];
  return model.tables.some((candidate) => candidate.schema === schema && candidate.name === name);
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

function hasOwnerMarker(observation: ProbeObservation): boolean {
  return observation.markers.some((marker) => marker.endsWith(OWNER_TAG));
}

export const routeIsolationPlugin: ProbePlugin = {
  id: "vr/next-route-isolation",
  version: "0.1.0",
  handles: ["route_isolation"],
  permissions: { targets: ["app-http"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    if (rule.type !== "route_isolation") {
      return [];
    }
    const cases: ProbeCase[] = [];
    for (const route of [...new Set(rule.routes)]) {
      const base = planRoute(route, rule.table);
      const plan = tableExists(model, rule.table)
        ? base
        : { ...base, problem: `Table "${rule.table}" is not in the app model.` };
      cases.push({
        id: `route-isolation:${route}:control`,
        rule: rule.id,
        persona: OWNER,
        description: `${OWNER} reads their own ${rule.table} row through ${route}`,
        params: { ...plan, role: "control" } satisfies Plan,
      });
      cases.push({
        id: `route-isolation:${route}`,
        rule: rule.id,
        persona: OTHER,
        description: `${OTHER} asks ${route} for ${OWNER}'s ${rule.table} row`,
        params: { ...plan, role: "probe" } satisfies Plan,
      });
    }
    return cases;
  },

  async run(probeCase, context) {
    const plan = probeCase.params as unknown as Plan;
    const request = `${plan.method} ${plan.template}`;
    if (plan.problem !== undefined) {
      return failedObservation(probeCase, plan.method, request, plan.problem);
    }

    const id = context.seeded?.find(
      (row) => row.table === plan.table && row.persona === OWNER,
    )?.value;
    if (id === undefined) {
      return failedObservation(
        probeCase,
        plan.method,
        request,
        `No ${plan.table} row was seeded for ${OWNER}.`,
      );
    }

    const response = await context.http.as(probeCase.persona).request({
      method: plan.method,
      path: fillPlaceholder(plan.template, encodeURIComponent(id)),
      headers: { Accept: "application/json" },
    });

    return makeObservation({
      probeCase,
      operation: plan.method,
      request: `${plan.method} ${fillPlaceholder(plan.template, `<${OWNER}'s id>`)}`,
      status: response.status,
      body: parseBody(response.body),
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "route_isolation") {
      return { outcome: "not_tested", reason: "The plugin only judges route_isolation rules." };
    }

    const probes = observations.filter((observation) => observation.persona === OTHER);
    const leaked = probes.find(
      (observation) =>
        observation.error === undefined &&
        observation.status !== null &&
        observation.status < 300 &&
        hasOwnerMarker(observation),
    );
    if (leaked !== undefined) {
      return {
        outcome: "proven_fail",
        detail:
          `Test user ${OTHER} got ${OWNER}'s ${rule.table} row from ` +
          `${leaked.request} (HTTP ${leaked.status ?? "no response"}).`,
        evidence_case: leaked.case,
      };
    }

    const broken = observations.find(
      (observation) => observation.error !== undefined || observation.status === null,
    );
    if (broken !== undefined) {
      return { outcome: "not_tested", reason: noAnswer(broken) };
    }

    const controls = observations.filter((observation) => observation.persona === OWNER);
    const unproven = controls.find(
      (observation) =>
        observation.status === null || observation.status >= 300 || !hasOwnerMarker(observation),
    );
    if (unproven !== undefined) {
      return {
        outcome: "not_tested",
        reason:
          `${OWNER} couldn't read their own row through ${unproven.request} ` +
          `(HTTP ${unproven.status ?? "no response"}), so the app didn't accept the test ` +
          "session and the other user's refusal proves nothing.",
      };
    }

    if (probes.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }
    return { outcome: "not_reproduced" };
  },
};
