// v0.1 only tests systems on the machine running the validator. Every entry
// point that takes a Supabase, database or app URL calls this guard first.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "postgres:", "postgresql:"]);

export class LoopbackRefusedError extends Error {
  readonly label: string;
  /** The sanitised target: hostname only, never credentials. */
  readonly target: string;

  constructor(label: string, value: string) {
    const target = describeTarget(value);
    super(
      `Refusing to run: the ${label} target is not loopback (${target}). ` +
        "v0.1 only tests systems on this machine: 127.0.0.1, ::1 or localhost.",
    );
    this.name = "LoopbackRefusedError";
    this.label = label;
    this.target = target;
  }
}

/** Hostname only, never the full URL, so credentials cannot leak into an error. */
function describeTarget(value: string): string {
  try {
    const url = new URL(value);
    return url.hostname || "no host";
  } catch {
    return "not a valid URL";
  }
}

function normaliseHost(hostname: string): string {
  const lower = hostname.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

export function isLoopbackUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    return false;
  }

  return LOOPBACK_HOSTS.has(normaliseHost(url.hostname));
}

export function assertLoopbackUrl(value: string, label: string): URL {
  if (!isLoopbackUrl(value)) {
    throw new LoopbackRefusedError(label, value);
  }
  return new URL(value);
}

/**
 * The value without slashes at its end. A loop, not a regular expression, so
 * the time it takes grows only with the length of the value.
 */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}
