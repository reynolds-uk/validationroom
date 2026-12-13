import { randomUUID } from "node:crypto";
import {
  failedObservation,
  makeObservation,
  type AppModel,
  type ProbeCase,
  type ProbePlugin,
  type Rule,
  type RuleJudgement,
} from "@validationroom/core";

// The webhook_signature rule: a webhook route must refuse a request it can't
// trust. The plugin sends two requests to the local app as an anonymous
// caller: one with no signature at all, and one with signature headers in the
// shapes the common providers use (Stripe, GitHub, Svix and Standard
// Webhooks) but values that can't be right. A route that checks signatures
// refuses both. A route that answers either with 2xx accepted a request
// anyone could send. The body is a made-up event marked VR-webhook-...; it only
// goes to the app on this machine.

interface WebhookPlan {
  method: string;
  path: string;
  signed: boolean;
  problem?: string;
}

const ZEROS = "0".repeat(64);

/** Signature headers that look right in shape but can't verify. */
export function badSignatureHeaders(now: number): Record<string, string> {
  const seconds = String(Math.floor(now / 1000));
  return {
    "stripe-signature": `t=${seconds},v1=${ZEROS}`,
    "x-hub-signature-256": `sha256=${ZEROS}`,
    "svix-id": "msg_validationroom",
    "svix-timestamp": seconds,
    "svix-signature": `v1,${Buffer.from(ZEROS).toString("base64")}`,
    "webhook-id": "msg_validationroom",
    "webhook-timestamp": seconds,
    "webhook-signature": `v1,${Buffer.from(ZEROS).toString("base64")}`,
    "x-signature": ZEROS,
  };
}

function parseRoute(route: string): { method: string; path: string; problem?: string } {
  const match = /^([A-Z]+)\s+(\/\S*)$/.exec(route.trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    return { method: "POST", path: "/", problem: `Route "${route}" is not written as "METHOD /path".` };
  }
  return { method: match[1], path: match[2] };
}

function parseBody(text: string): unknown {
  if (text.trim().length === 0) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text.slice(0, 500);
  }
}

function describe(status: number): string {
  return `HTTP ${status}`;
}

export const webhookSignaturePlugin: ProbePlugin = {
  id: "vr/webhook-signature",
  version: "0.1.0",
  handles: ["webhook_signature"],
  permissions: { targets: ["app-http"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "webhook_signature") {
      return [];
    }
    const cases: ProbeCase[] = [];
    for (const route of rule.routes) {
      const parsed = parseRoute(route);
      for (const signed of [false, true]) {
        cases.push({
          id: `webhook:${parsed.method}:${parsed.path}:${signed ? "bad-signature" : "unsigned"}`,
          rule: rule.id,
          persona: "anon",
          description: `${parsed.method} ${parsed.path} with ${
            signed ? "a signature that can't verify" : "no signature"
          }`,
          params: {
            method: parsed.method,
            path: parsed.path,
            signed,
            ...(parsed.problem === undefined ? {} : { problem: parsed.problem }),
          } satisfies WebhookPlan,
        });
      }
    }
    return cases;
  },

  async run(probeCase, context) {
    const params = probeCase.params as unknown as WebhookPlan;
    const label = params.signed ? "with a signature that can't verify" : "with no signature";
    const request = `${params.method} ${params.path} ${label}`;
    if (params.problem !== undefined) {
      return failedObservation(probeCase, params.method, request, params.problem);
    }

    const path = params.path.replace(/\*/g, "validationroom");
    const id = randomUUID().slice(0, 8);
    const marker = `VR-webhook-${id}`;
    const body = JSON.stringify({
      id: `evt_validationroom_${id}`,
      object: "event",
      type: "validationroom.test",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: marker, description: marker } },
    });
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(params.signed ? badSignatureHeaders(Date.now()) : {}),
    };

    const response = await context.http.as("anon").request({
      method: params.method,
      path,
      headers,
      body,
    });
    return makeObservation({
      probeCase,
      operation: params.method,
      request,
      status: response.status,
      body: parseBody(response.body),
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "webhook_signature") {
      return { outcome: "not_tested", reason: "The plugin only judges webhook_signature rules." };
    }
    if (observations.length === 0) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }

    const accepted = observations.find(
      (observation) =>
        observation.status !== null && observation.status >= 200 && observation.status < 300,
    );
    if (accepted !== undefined) {
      return {
        outcome: "proven_fail",
        detail:
          `${accepted.request} was accepted (${describe(accepted.status ?? 0)}). ` +
          "Anyone who knows the address could send this route a made-up event.",
        evidence_case: accepted.case,
      };
    }

    const unclear = observations.find(
      (observation) =>
        observation.error !== undefined ||
        observation.status === null ||
        observation.status === 404 ||
        observation.status === 405 ||
        observation.status >= 500,
    );
    if (unclear !== undefined) {
      const why =
        unclear.error ??
        (unclear.status === null
          ? "no response"
          : unclear.status === 404 || unclear.status === 405
            ? `${describe(unclear.status)}: the route isn't served at that method and path`
            : `${describe(unclear.status)}: the app failed, so whether it checks signatures couldn't be told`);
      return { outcome: "not_tested", reason: `${unclear.request}: ${why}` };
    }

    const statuses = [...new Set(observations.map((observation) => observation.status))].join(", ");
    return {
      outcome: "not_reproduced",
      detail: `Requests with no signature and with a wrong one were refused (HTTP ${statuses}).`,
    };
  },
};
