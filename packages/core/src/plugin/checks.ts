import type { Rule } from "../types/contract.js";
import type { AppModel } from "../types/app-model.js";
import { failedObservation, makeObservation } from "./observation.js";
import type { ProbeCase, ProbePlugin, RuleJudgement } from "./types.js";

// Runs checks written in YAML (rule type `check`, docs/checks.md): one request
// as one test user, and a plain condition for failure. Built in, so a person
// can add a check without writing or installing a plugin.

const TAGS: Record<string, string> = { vr_a: "A", vr_b: "B", vr_admin: "ADMIN" };

interface CheckPlan {
  method: string;
  target: "app" | "supabase";
  path: string;
  table?: string;
  problem?: string;
}

function planRequest(request: string): CheckPlan {
  const match = /^([A-Z]+)\s+(supabase:)?(\/\S*)$/.exec(request.trim());
  if (match?.[1] === undefined || match[3] === undefined) {
    return {
      method: "GET",
      target: "app",
      path: "/",
      problem: `"${request}" isn't written as "METHOD /path" or "METHOD supabase:/rest/v1/…".`,
    };
  }
  const target = match[2] === undefined ? "app" : "supabase";
  if (target === "supabase" && !match[3].startsWith("/rest/v1/")) {
    return {
      method: match[1],
      target,
      path: match[3],
      problem: "Supabase requests in a check go to /rest/v1/<table> only.",
    };
  }
  return { method: match[1], target, path: match[3] };
}

/** Replaces {vr_a.id} and {vr_b.id} with seeded row ids. Returns a problem string if one is missing. */
function fillIds(
  path: string,
  table: string | undefined,
  seeded: readonly { table: string; value: string; persona?: string }[] | undefined,
): string | { problem: string } {
  let missing: string | undefined;
  const filled = path.replace(/\{(vr_[a-z]+)\.id\}/g, (_whole, persona: string) => {
    const id = seeded?.find((row) => row.table === table && row.persona === persona)?.value;
    if (id === undefined) {
      missing = persona;
      return "";
    }
    return encodeURIComponent(id);
  });
  if (missing !== undefined) {
    return {
      problem:
        table === undefined
          ? `The request uses {${missing}.id} but the check names no table to seed.`
          : `No ${table} row was seeded for ${missing}.`,
    };
  }
  return filled;
}

function statusMatches(expected: string | number | undefined, status: number): boolean {
  if (expected === undefined) {
    return true;
  }
  if (typeof expected === "number") {
    return status === expected;
  }
  const text = expected.trim().toLowerCase();
  if (/^[1-5]xx$/.test(text)) {
    return Math.floor(status / 100) === Number(text[0]);
  }
  return String(status) === text;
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

export const yamlCheckPlugin: ProbePlugin = {
  id: "vr/checks",
  version: "0.1.0",
  handles: ["check"],
  permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "check") {
      return [];
    }
    const plan = planRequest(rule.request);
    const failIf = rule.fail_if as Record<string, unknown> | undefined;
    const problem =
      plan.problem ??
      (failIf === undefined ||
      (failIf["status"] === undefined && failIf["contains_marker_of"] === undefined)
        ? "fail_if needs status, contains_marker_of or both."
        : undefined);
    return [
      {
        id: `check:${rule.id}`,
        rule: rule.id,
        persona: rule.as,
        description: `${rule.as}: ${rule.request}`,
        params: {
          ...plan,
          ...(rule.table === undefined ? {} : { table: rule.table }),
          ...(problem === undefined ? {} : { problem }),
        } satisfies CheckPlan,
      },
    ];
  },

  async run(probeCase, context) {
    const plan = probeCase.params as unknown as CheckPlan;
    const request = `${plan.method} ${plan.target === "supabase" ? "supabase:" : ""}${plan.path}`;
    if (plan.problem !== undefined) {
      return failedObservation(probeCase, plan.method, request, plan.problem);
    }
    const path = fillIds(plan.path, plan.table, context.seeded);
    if (typeof path !== "string") {
      return failedObservation(probeCase, plan.method, request, path.problem);
    }

    if (plan.target === "app") {
      const hasBody = !["GET", "HEAD", "OPTIONS"].includes(plan.method);
      const response = await context.http.as(probeCase.persona).request({
        method: plan.method,
        path,
        headers: {
          Accept: "application/json",
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
        },
        ...(hasBody ? { body: "{}" } : {}),
      });
      return makeObservation({
        probeCase,
        operation: plan.method,
        request,
        status: response.status,
        body: parseBody(response.body),
      });
    }

    const client =
      probeCase.persona === "anon" ? context.anon : context.personas[probeCase.persona];
    if (client === undefined) {
      return failedObservation(
        probeCase,
        plan.method,
        request,
        `The test user "${probeCase.persona}" is not available.`,
      );
    }
    const [tablePart = "", query] = path.slice("/rest/v1/".length).split("?");
    const method = plan.method as "GET" | "POST" | "PATCH" | "DELETE";
    const response = await client.rest(decodeURIComponent(tablePart), {
      method,
      ...(query === undefined ? {} : { query }),
      ...(method === "GET" || method === "DELETE" ? {} : { body: {} }),
    });
    return makeObservation({
      probeCase,
      operation: plan.method,
      request,
      status: response.status,
      body: response.body,
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "check") {
      return { outcome: "not_tested", reason: "The plugin only judges check rules." };
    }
    const observation = observations[0];
    if (observation === undefined) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }
    if (observation.error !== undefined || observation.status === null) {
      return { outcome: "not_tested", reason: observation.error ?? "No response." };
    }

    const markerOf = rule.fail_if.contains_marker_of;
    const tag = markerOf === undefined ? undefined : TAGS[markerOf];
    const markerHit =
      tag === undefined || observation.markers.some((marker) => marker.endsWith(`-${tag}`));
    if (statusMatches(rule.fail_if.status, observation.status) && markerHit) {
      return {
        outcome: "proven_fail",
        detail:
          `${rule.as} sent ${observation.request} and got HTTP ${observation.status}` +
          (markerOf === undefined ? "." : `, with ${markerOf}'s data in the response.`),
        evidence_case: observation.case,
      };
    }
    return { outcome: "not_reproduced" };
  },
};
