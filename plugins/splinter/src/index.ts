import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type {
  Advisory,
  AdvisoryContext,
  AdvisoryPlugin,
  AppModel,
} from "@validationroom/core";

/**
 * The vendored splinter lint query. It is read from the package root so the
 * same path works from `src` (tests) and `dist` (the built package).
 */
export const SPLINTER_SQL = readFileSync(
  fileURLToPath(new URL("../splinter.sql", import.meta.url)),
  "utf-8",
);

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Turns the rows of splinter's lint query into advisory items. The cache key is
 * the lint's own stable identifier, so a finding keeps the same id across runs.
 */
export function advisoriesFromLints(rows: Record<string, unknown>[]): Advisory[] {
  const seen = new Set<string>();
  const advisories: Advisory[] = [];

  for (const row of rows) {
    const name = text(row["name"]) ?? "lint";
    const key = text(row["cache_key"]) ?? name;
    const id = `splinter:${key}`;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);

    const title = text(row["title"]) ?? name;
    const level = text(row["level"]);
    const detail = text(row["detail"]);
    const remediation = text(row["remediation"]);

    const parts = [`${title}${level === undefined ? "" : ` (${level})`}.`];
    if (detail !== undefined) {
      parts.push(detail.endsWith(".") ? detail : `${detail}.`);
    }
    if (remediation !== undefined) {
      parts.push(`Remediation: ${remediation}`);
    }
    advisories.push({ id, detail: parts.join(" ") });
  }

  return advisories;
}

/**
 * Runs splinter's lints and reports them as advisories. It only reads the app
 * model for the plugin contract; the lints come from the database.
 */
export const splinterPlugin: AdvisoryPlugin = {
  id: "vr/splinter",
  version: "0.1.0",

  async analyse(_model: AppModel, context: AdvisoryContext): Promise<Advisory[]> {
    const rows = await context.query(SPLINTER_SQL);
    return advisoriesFromLints(rows);
  },
};
