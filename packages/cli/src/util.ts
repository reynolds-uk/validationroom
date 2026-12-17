/** True for a plain object, not an array or null. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drops a single trailing slash so a base URL can be joined with a path. */
export function trimSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}

/** A question as the terminal shows it. One that already says what Enter does isn't told a second time. */
export function promptLine(question: string): string {
  return /\bEnter\b/.test(question) ? `${question}\n  : ` : `${question}\n  (press Enter to skip): `;
}
