import type { AppModel } from "../types/app-model.js";

/**
 * One advisory finding. Advisory items are notes, never verdicts: they are
 * always recorded with the `advisory` outcome and can never set a rule's
 * outcome.
 */
export interface Advisory {
  /** A stable id for the finding, e.g. "splinter:rls_disabled_in_public". */
  id: string;
  /** Plain-English text for the report. */
  detail: string;
}

/**
 * What an advisory plugin may use. The query function runs read-only SQL
 * against the local database, inside a read-only transaction.
 */
export interface AdvisoryContext {
  query(sql: string): Promise<Record<string, unknown>[]>;
}

/**
 * The advisory half of the plugin SDK (SPEC §9). It reads the app model and
 * returns notes. It has no way to return an outcome.
 */
export interface AdvisoryPlugin {
  id: string;
  version: string;
  analyse(model: AppModel, context: AdvisoryContext): Promise<Advisory[]> | Advisory[];
}

export interface RunAdvisoriesOptions {
  model: AppModel;
  plugins: AdvisoryPlugin[];
  context: AdvisoryContext;
}

export interface AdvisoryRunResult {
  /** Ready for the receipt: every item has the `advisory` outcome by construction. */
  items: { rule: string; detail: string }[];
  plugins: { id: string; version: string }[];
}

const PLUGIN_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const PLUGIN_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.length > 300 ? `${message.slice(0, 297)}...` : message;
}

function validatePlugins(plugins: AdvisoryPlugin[]): void {
  const seen = new Set<string>();

  for (const plugin of plugins) {
    if (!PLUGIN_ID.test(plugin.id)) {
      throw new Error(`Advisory plugin id "${plugin.id}" is not in "namespace/name" form.`);
    }
    if (!PLUGIN_VERSION.test(plugin.version)) {
      throw new Error(`Advisory plugin "${plugin.id}" has a version that is not x.y.z.`);
    }
    if (seen.has(plugin.id)) {
      throw new Error(`Advisory plugin id "${plugin.id}" is registered twice.`);
    }
    seen.add(plugin.id);
  }
}

/**
 * Runs every advisory plugin and returns their notes. A plugin that crashes
 * becomes one advisory note, so a run never fails and no plugin can turn its
 * output into an outcome.
 */
export async function runAdvisories(
  options: RunAdvisoriesOptions,
): Promise<AdvisoryRunResult> {
  validatePlugins(options.plugins);

  const items: { rule: string; detail: string }[] = [];
  const seen = new Set<string>();

  for (const plugin of options.plugins) {
    let findings: Advisory[];
    try {
      findings = await plugin.analyse(options.model, options.context);
    } catch (error) {
      items.push({
        rule: plugin.id,
        detail: `The advisory plugin could not run: ${errorMessage(error)}`,
      });
      continue;
    }

    if (!Array.isArray(findings)) {
      items.push({
        rule: plugin.id,
        detail: "The advisory plugin returned something that is not a list of findings.",
      });
      continue;
    }

    for (const finding of findings) {
      if (
        typeof finding?.id !== "string" ||
        finding.id.length === 0 ||
        typeof finding.detail !== "string" ||
        finding.detail.length === 0
      ) {
        continue;
      }
      const key = `${finding.id}\u0000${finding.detail}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      items.push({ rule: finding.id, detail: finding.detail });
    }
  }

  return {
    items,
    plugins: options.plugins.map((plugin) => ({ id: plugin.id, version: plugin.version })),
  };
}
