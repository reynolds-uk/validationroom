import { createHash } from "node:crypto";
import { isMarker } from "./observation.js";
import type { EvidenceEntry, ProbeObservation } from "./types.js";

function hash(value: string): string {
  return `sha256:${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

/**
 * Keeps structure and seed markers, replaces every other string with a short
 * hash. Numbers, booleans and nulls are kept because they are counts and flags,
 * not personal data.
 */
export function redactBody(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.length === 0 || isMarker(value)) {
      return value;
    }
    return hash(value);
  }

  if (Array.isArray(value)) {
    return value.map(redactBody);
  }

  if (typeof value === "object" && value !== null) {
    const redacted: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      redacted[key] = redactBody(child);
    }
    return redacted;
  }

  return value;
}

export function toEvidence(
  id: string,
  plugin: string,
  rule: string,
  observation: ProbeObservation,
): EvidenceEntry {
  return {
    id,
    case: observation.case,
    plugin,
    rule,
    persona: observation.persona,
    operation: observation.operation,
    request: observation.request,
    status: observation.status,
    fingerprint: observation.fingerprint,
    markers: observation.markers,
    count: observation.count,
    ...(observation.effect === undefined ? {} : { effect: observation.effect }),
    ...(observation.error === undefined ? {} : { error: observation.error }),
    body: redactBody(observation.body ?? null),
  };
}
