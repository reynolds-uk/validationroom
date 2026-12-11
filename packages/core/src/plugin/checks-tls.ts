import { hostOf, PQ_GROUP, type TlsFacts } from "../tls.js";
import type { AppModel } from "../types/app-model.js";
import type { Rule, TlsRule } from "../types/contract.js";
import { failedObservation, makeObservation } from "./observation.js";
import type { ProbeCase, ProbePlugin, RuleJudgement } from "./types.js";

// The tls rule: how the app's public HTTPS endpoint negotiates encryption.
// The only network contact is three ordinary TLS handshakes with the URL the
// contract names; no request is sent and nothing is read from the app.

type Requirement = NonNullable<TlsRule["require"]>[number];

const DEFAULT_REQUIRE: Requirement[] = ["tls13", "no_legacy_protocols"];

const LABEL: Record<Requirement, string> = {
  pq_key_exchange: `post-quantum key exchange (${PQ_GROUP})`,
  tls13: "TLS 1.3",
  no_legacy_protocols: "refusing TLS 1.0 and 1.1",
};

interface TlsPlan {
  host?: string;
  require: Requirement[];
  problem?: string;
}

function isFacts(value: unknown): value is TlsFacts {
  return typeof value === "object" && value !== null && "reachable" in value && "host" in value;
}

/** Whether a requirement held: true, false, or null when it couldn't be tested. */
function met(requirement: Requirement, facts: TlsFacts): boolean | null {
  switch (requirement) {
    case "pq_key_exchange":
      return facts.pqKeyExchange;
    case "tls13":
      return facts.protocol === undefined ? null : facts.protocol === "TLSv1.3";
    case "no_legacy_protocols":
      return facts.legacyAccepted === null ? null : !facts.legacyAccepted;
  }
}

export const tlsPlugin: ProbePlugin = {
  id: "vr/tls",
  version: "0.1.0",
  handles: ["tls"],
  permissions: { targets: ["public-tls"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "tls") {
      return [];
    }
    const host = rule.url === undefined ? undefined : hostOf(rule.url);
    const plan: TlsPlan = {
      ...(host === undefined ? {} : { host }),
      require: rule.require ?? DEFAULT_REQUIRE,
      ...(host === undefined
        ? { problem: "No HTTPS URL to check: set url on the rule or app.url in the contract." }
        : {}),
    };
    return [
      {
        id: `tls:${host ?? "unknown"}`,
        rule: rule.id,
        persona: "anon",
        description: `TLS handshakes with ${host ?? "no host"}`,
        params: { ...plan },
      },
    ];
  },

  async run(probeCase, context) {
    const plan = probeCase.params as unknown as TlsPlan;
    const request = `TLS handshakes with ${plan.host ?? "no host"}:443`;
    if (plan.problem !== undefined || plan.host === undefined) {
      return failedObservation(probeCase, "handshake", request, plan.problem ?? "No host.");
    }
    if (context.tls === undefined) {
      return failedObservation(
        probeCase,
        "handshake",
        request,
        "This run wasn't allowed to make TLS handshakes.",
      );
    }
    const facts = await context.tls.inspect(plan.host);
    return makeObservation({
      probeCase,
      operation: "handshake",
      request,
      status: facts.reachable ? 200 : null,
      body: facts,
      ...(facts.reachable ? {} : { error: facts.error ?? "Couldn't connect." }),
    });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "tls") {
      return { outcome: "not_tested", reason: "The plugin only judges tls rules." };
    }
    const observation = observations[0];
    if (observation === undefined) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }
    if (observation.error !== undefined || !isFacts(observation.body)) {
      return { outcome: "not_tested", reason: observation.error ?? "No handshake result." };
    }
    const facts = observation.body;
    const required = rule.require ?? DEFAULT_REQUIRE;
    const missing = required.filter((requirement) => met(requirement, facts) === false);
    const untested = required.filter((requirement) => met(requirement, facts) === null);
    const pq =
      facts.pqKeyExchange === true
        ? "offers post-quantum key exchange"
        : facts.pqKeyExchange === false
          ? "doesn't offer post-quantum key exchange"
          : "post-quantum key exchange not tested";
    const summary = `${facts.host}: ${facts.protocol ?? "unknown TLS version"}, ${pq}.`;

    if (missing.length > 0) {
      return {
        outcome: "proven_fail",
        detail: `${summary} Missing: ${missing.map((item) => LABEL[item]).join(", ")}.`,
        evidence_case: observation.case,
      };
    }
    if (untested.length > 0) {
      return {
        outcome: "not_tested",
        reason: `Couldn't test ${untested.map((item) => LABEL[item]).join(", ")} from this machine (OpenSSL ${facts.openssl}).`,
      };
    }
    return { outcome: "not_reproduced", detail: summary };
  },
};
