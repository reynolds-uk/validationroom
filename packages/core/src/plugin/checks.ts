import type { Rule } from "../types/contract.js";
import type { AppModel } from "../types/app-model.js";
import { failedObservation, makeObservation } from "./observation.js";
import type { ProbeCase, ProbePlugin, RuleJudgement } from "./types.js";

// Runs checks written in YAML (rule type `check`, docs/checks.md): one request
// as one test user, and a plain condition for failure. Built in, so a person
// can add a check without writing or installing a plugin.

export const TAGS: Record<string, string> = { vr_a: "A", vr_b: "B", vr_admin: "ADMIN" };

export interface CheckPlan {
  method: string;
  target: "app" | "supabase";
  path: string;
  table?: string;
  /** The JSON body for requests other than GET, HEAD and OPTIONS. */
  body?: Record<string, unknown>;
  problem?: string;
}

export function planRequest(request: string): CheckPlan {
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
export function fillIds(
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

interface StatusPattern {
  negate: boolean;
  /** Exact codes ("401") and classes ("2xx"). */
  parts: string[];
}

/**
 * Reads fail_if.status: an exact code (403), a class ("2xx"), several of
 * either ("401, 403" or "401 or 403"), and "not" in front to fail on anything
 * else ("not 401, 403"). Undefined when the text can't be read.
 */
export function parseStatus(expected: string | number): StatusPattern | undefined {
  if (typeof expected === "number") {
    return Number.isInteger(expected) && expected >= 100 && expected <= 599
      ? { negate: false, parts: [String(expected)] }
      : undefined;
  }
  let text = expected.trim().toLowerCase();
  const negate = text.startsWith("not ");
  if (negate) {
    text = text.slice(4).trim();
  }
  // Split on commas and the word "or", then trim: no regex with surrounding
  // whitespace, so the time taken grows only with the length of the text.
  const parts = text
    .split(/,|\bor\b/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0 || parts.some((part) => !/^[1-5](?:xx|[0-9]{2})$/.test(part))) {
    return undefined;
  }
  return { negate, parts };
}

export function statusMatches(expected: string | number | undefined, status: number): boolean {
  if (expected === undefined) {
    return true;
  }
  const pattern = parseStatus(expected);
  if (pattern === undefined) {
    return false;
  }
  const hit = pattern.parts.some((part) =>
    part.endsWith("xx") ? Math.floor(status / 100) === Number(part[0]) : String(status) === part,
  );
  return pattern.negate ? !hit : hit;
}

export function parseBody(text: string): unknown {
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
  // 0.2.0: a body for POST and PATCH, status lists and "not", and no PATCH to Supabase without a body.
  version: "0.2.0",
  handles: ["check"],
  permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "check") {
      return [];
    }
    const plan = planRequest(rule.request);
    const failIf = rule.fail_if as Record<string, unknown> | undefined;
    const body = rule.body;
    const emptyBody = body === undefined || Object.keys(body).length === 0;
    const problem =
      plan.problem ??
      (plan.target === "supabase" && plan.method === "PATCH" && emptyBody
        ? "A PATCH to Supabase needs a body: with an empty one PostgREST changes nothing and replies 204, so the check would prove nothing."
        : undefined) ??
      (failIf === undefined ||
      (failIf["status"] === undefined && failIf["contains_marker_of"] === undefined)
        ? "fail_if needs status, contains_marker_of or both."
        : failIf["status"] !== undefined &&
            parseStatus(failIf["status"] as string | number) === undefined
          ? `fail_if.status "${String(failIf["status"])}" isn't a status code, a class such as 2xx, or a list of them.`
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
          ...(body === undefined ? {} : { body }),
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
        ...(hasBody ? { body: JSON.stringify(plan.body ?? {}) } : {}),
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
      ...(method === "GET" || method === "DELETE" ? {} : { body: plan.body ?? {} }),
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
