import type { FingerprintType, ProbeCase, ProbeObservation, ResponseFingerprint } from "./types.js";

const MARKER = /\bVR-[A-Za-z0-9_-]+/g;

export function isMarker(value: string): boolean {
  return /^VR-[A-Za-z0-9_-]+$/.test(value);
}

/** Collects seed markers from a nested body, in order and without duplicates. */
export function markersIn(value: unknown): string[] {
  const found = new Set<string>();

  const visit = (item: unknown): void => {
    if (typeof item === "string") {
      for (const match of item.match(MARKER) ?? []) {
        found.add(match);
      }
      return;
    }

    if (Array.isArray(item)) {
      for (const child of item) {
        visit(child);
      }
      return;
    }

    if (typeof item === "object" && item !== null) {
      for (const child of Object.values(item)) {
        visit(child);
      }
    }
  };

  visit(value);
  return [...found];
}

function typeOf(value: unknown): FingerprintType {
  if (value === undefined || value === null) {
    return "empty";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  if (typeof value === "object") {
    return "object";
  }
  if (typeof value === "string") {
    return "text";
  }
  return "other";
}

function fieldNames(values: unknown[]): string[] {
  const names = new Set<string>();
  for (const value of values) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      for (const key of Object.keys(value)) {
        names.add(key);
      }
    }
  }
  return [...names].sort();
}

/** A structural summary of a response body: no field values. */
export function fingerprintOf(value: unknown): ResponseFingerprint {
  const type = typeOf(value);

  if (type === "array") {
    const items = value as unknown[];
    return {
      type,
      items: items.length,
      fields: fieldNames(items),
    };
  }

  if (type === "object") {
    return { type, fields: fieldNames([value]) };
  }

  return { type };
}

function countOf(value: unknown): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (Array.isArray(value)) {
    return value.length;
  }
  if (typeof value === "string") {
    return value.trim().length === 0 ? 0 : 1;
  }
  return 1;
}

export interface ObservationInput {
  probeCase: ProbeCase;
  operation: string;
  request: string;
  status: number | null;
  body?: unknown;
  effect?: ProbeObservation["effect"];
  error?: string;
}

/** Builds an observation with a consistent fingerprint, marker list and count. */
export function makeObservation(input: ObservationInput): ProbeObservation {
  return {
    case: input.probeCase.id,
    persona: input.probeCase.persona,
    operation: input.operation,
    request: input.request,
    status: input.status,
    fingerprint: fingerprintOf(input.body),
    markers: markersIn(input.body),
    count: countOf(input.body),
    ...(input.effect === undefined ? {} : { effect: input.effect }),
    ...(input.error === undefined ? {} : { error: input.error }),
    ...(input.body === undefined ? {} : { body: input.body }),
  };
}

/** A body that could not be read, for probes that give up before requesting. */
export function failedObservation(
  probeCase: ProbeCase,
  operation: string,
  request: string,
  error: string,
): ProbeObservation {
  return makeObservation({ probeCase, operation, request, status: null, error });
}
