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
  /** "serverfn" is a TanStack Start server function; `path` then holds its name. */
  target: "app" | "supabase" | "serverfn";
  path: string;
  /** For a server function: the source file it is defined in. */
  file?: string;
  table?: string;
  /** The JSON body for requests other than GET, HEAD and OPTIONS. */
  body?: Record<string, unknown>;
  problem?: string;
}

export function planRequest(request: string): CheckPlan {
  const fn = /^([A-Z]+)\s+serverfn:([A-Za-z_$][\w$]*)$/.exec(request.trim());
  if (fn?.[1] !== undefined && fn[2] !== undefined) {
    return { method: fn[1], target: "serverfn", path: fn[2] };
  }
  const match = /^([A-Z]+)\s+(supabase:)?(\/\S*)$/.exec(request.trim());
  if (match?.[1] === undefined || match[3] === undefined) {
    return {
      method: "GET",
      target: "app",
      path: "/",
      problem: `"${request}" isn't written as "METHOD /path", "METHOD supabase:/rest/v1/…" or "METHOD serverfn:<name>".`,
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

/**
 * The address of a TanStack Start server function, read from the module the
 * app's dev server gives the browser. The compiler replaces each handler with
 * createClientRpc("<id>"), and the browser calls /_serverFn/<id>. The id's
 * form has changed between versions of the framework, so it is read here and
 * never worked out. Seen with @tanstack/react-start 1.170.1 on vite dev:
 *   export const openNotes = createServerFn({ method: "GET" }).handler(createClientRpc("eyJ…"));
 */
export function serverFnId(moduleText: string, name: string): string | undefined {
  let declared: RegExpExecArray | undefined;
  for (const match of moduleText.matchAll(/(?:^|[^\w$])([A-Za-z_$][\w$]*)\s*=\s*createServerFn\(/g)) {
    if (match[1] === name) {
      declared = match;
      break;
    }
  }
  if (declared === undefined) {
    return undefined;
  }
  const from = declared.index + declared[0].length;
  const next = moduleText.indexOf("createServerFn(", from);
  const own = moduleText.slice(from, next === -1 ? undefined : next);
  const id = /createClientRpc\(\s*["']([A-Za-z0-9_\-.~$]+)["']/.exec(own)?.[1];
  return id;
}

function shown(plan: CheckPlan): string {
  const prefix = plan.target === "supabase" ? "supabase:" : plan.target === "serverfn" ? "serverfn:" : "";
  return `${plan.method} ${prefix}${plan.path}`;
}

/**
 * True when a server function's answer carries a thrown error and no result.
 * Seen with @tanstack/react-start 1.170.1: HTTP 200 and a serialised object
 * whose keys are ["error"], where a result has ["result"].
 */
export function serverFnThrew(body: unknown): boolean {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const record = body as Record<string, unknown>;
  const packed = (record["p"] as { k?: unknown } | undefined)?.k;
  const keys = Array.isArray(packed) ? (packed as unknown[]) : Object.keys(record);
  return keys.includes("error") && !keys.includes("result");
}

/** Answers that say nothing about whether a server function checks who is calling. */
function serverFnSaysNothing(status: number): boolean {
  return status === 404 || status === 405 || status >= 500;
}

export const yamlCheckPlugin: ProbePlugin = {
  id: "vr/checks",
  // 0.2.0: a body for POST and PATCH, status lists and "not", and no PATCH to Supabase without a body.
  // 0.3.0: a check can call a TanStack Start server function (serverfn:<name>).
  version: "0.3.0",
  handles: ["check"],
  permissions: { targets: ["app-http", "supabase-rest"], needsServiceRole: false },

  plan(rule: Rule, model: AppModel): ProbeCase[] {
    if (rule.type !== "check") {
      return [];
    }
    const plan = planRequest(rule.request);
    if (plan.target === "serverfn" && plan.problem === undefined) {
      const found = (model.server_functions ?? []).find((fn) => fn.name === plan.path);
      if (found === undefined) {
        plan.problem = `No server function named "${plan.path}" was found in the app's source (createServerFn under src/ or app/).`;
      } else if (found.method !== plan.method) {
        plan.problem = `"${plan.path}" is a ${found.method} server function, so the request is "${found.method} serverfn:${plan.path}".`;
      } else if (rule.body !== undefined) {
        plan.problem = "A server function is called with no input for now, so a check that calls one can't have a body.";
      } else {
        plan.file = found.file;
      }
    }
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
    const request = shown(plan);
    if (plan.problem !== undefined) {
      return failedObservation(probeCase, plan.method, request, plan.problem);
    }
    if (plan.target === "serverfn") {
      const file = (plan.file ?? "").split("/").map(encodeURIComponent).join("/");
      const source = await context.http.as("anon").request({
        method: "GET",
        path: `/${file}`,
        headers: { Accept: "*/*", "Sec-Fetch-Dest": "script" },
      });
      const id = source.status === 200 ? serverFnId(source.body, plan.path) : undefined;
      if (id === undefined) {
        return failedObservation(
          probeCase,
          plan.method,
          request,
          `Couldn't find the address of "${plan.path}" on the running app. This needs the app's dev server (vite dev), which gives out ${plan.file ?? "the file"} with each function's address in it.`,
        );
      }
      // Called with no input, with the headers a browser on the app's own
      // pages sends. The framework refuses a call that doesn't look like it
      // came from the app (HTTP 403), and anyone can send these headers, so a
      // call without them would report a refusal that protects nothing.
      const origin = new URL(context.http.baseUrl).origin;
      const response = await context.http.as(probeCase.persona).request({
        method: plan.method,
        path: `/_serverFn/${id}`,
        headers: {
          Accept: "application/json",
          "x-tsr-serverfn": "true",
          Origin: origin,
          Referer: `${origin}/`,
          "Sec-Fetch-Site": "same-origin",
          "Sec-Fetch-Mode": "cors",
          "Sec-Fetch-Dest": "empty",
        },
      });
      const answer = parseBody(response.body);
      if (response.status >= 200 && response.status < 300 && serverFnThrew(answer)) {
        // The framework answers 200 with the error inside. The error's text
        // is the app's own and is left out.
        return makeObservation({
          probeCase,
          operation: plan.method,
          request,
          status: response.status,
          error:
            "The function threw an error instead of answering. That may be its sign-in check or a complaint " +
            "about missing input (it was called with none), and the answer doesn't show which.",
        });
      }
      return makeObservation({
        probeCase,
        operation: plan.method,
        request,
        status: response.status,
        body: answer,
      });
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
    if (planRequest(rule.request).target === "serverfn" && serverFnSaysNothing(observation.status)) {
      return {
        outcome: "not_tested",
        reason:
          `The function answered HTTP ${observation.status}, which doesn't show whether it checks who is calling. ` +
          "It was called with no input, and a function that reads its input before checking the caller fails either way.",
      };
    }
    return { outcome: "not_reproduced" };
  },
};
