import type { AppModel, Contract, Rule, RuleResult } from "@validationroom/core";
import { SYMBOLS, type Style } from "./style.js";

// Turns a run's results into something a person can read: each rule as its
// plain-English sentence, what happened, and what the rules don't cover.

function ruleTables(rule: Rule): string[] {
  if (
    rule.type === "isolation" ||
    rule.type === "team_isolation" ||
    rule.type === "role_access" ||
    rule.type === "route_isolation" ||
    rule.type === "protected_columns"
  ) {
    return [rule.table];
  }
  if (rule.type === "check") {
    if (rule.table !== undefined) {
      return [rule.table];
    }
    // A check that calls Supabase's REST API directly tests that table.
    const match = /^\s*[A-Z]+\s+supabase:\/rest\/v1\/([A-Za-z0-9_]+)/.exec(rule.request);
    return match?.[1] === undefined ? [] : [`public.${match[1]}`];
  }
  if (rule.type === "journey") {
    if (rule.table !== undefined) {
      return [rule.table];
    }
    const tables = rule.steps.flatMap((step) => {
      const match = /^\s*[A-Z]+\s+supabase:\/rest\/v1\/([A-Za-z0-9_]+)/.exec(step.request);
      return match?.[1] === undefined ? [] : [`public.${match[1]}`];
    });
    return [...new Set(tables)];
  }
  if (rule.type === "private") {
    return [...rule.tables];
  }
  return [];
}

function plainText(rule: Rule | undefined, id: string): string {
  const plain = rule?.plain;
  return plain !== undefined && plain.length > 0 ? plain.replace(/\.$/, "") : id;
}

export interface Coverage {
  tables: string[];
  covered: string[];
  uncovered: string[];
  /** Which of `tables` are views. */
  views?: string[];
}

/**
 * Which discovered tables have at least one rule. A view counts too when
 * Supabase's API serves it to visitors or signed-in users, because it is one
 * more way to read the tables. Storage and routes are left out.
 */
/**
 * The routes a rule that held was tried on, so "held" says what it covers.
 * Only for a rule that lists more than one route; one route is in its wording already.
 */
export function routesTried(rule: Rule | undefined): string | undefined {
  if (rule === undefined || (rule.type !== "route_auth" && rule.type !== "private_content")) {
    return undefined;
  }
  const routes = rule.routes;
  if (routes.length < 2) {
    return undefined;
  }
  const shown = routes.slice(0, 6).join(", ");
  return `Tried ${routes.length} routes: ${shown}${routes.length > 6 ? ` and ${routes.length - 6} more` : ""}`;
}

export function coverage(contract: Contract, model: AppModel): Coverage {
  const views = (model.views ?? [])
    .filter((view) => view.anon_can_select || view.authenticated_can_select)
    .map((view) => `${view.schema}.${view.name}`);
  const tables = [...model.tables.map((table) => `${table.schema}.${table.name}`), ...views];
  const ruled = new Set(contract.rules.flatMap(ruleTables));
  return {
    tables,
    covered: tables.filter((table) => ruled.has(table)),
    uncovered: tables.filter((table) => !ruled.has(table)),
    ...(views.length === 0 ? {} : { views }),
  };
}

export function renderResults(options: {
  contract: Contract;
  results: RuleResult[];
  coverage?: Coverage;
  /** The ways into the app's data, already rendered. Shown in place of the coverage line. */
  surface?: string[];
  style: Style;
}): string[] {
  const { contract, results, style } = options;
  const rules = new Map(contract.rules.map((rule) => [rule.id, rule]));
  const ruleResults = results.filter((result) => result.outcome !== "advisory");
  const advisories = results.filter((result) => result.outcome === "advisory");
  const failed = ruleResults.filter((result) => result.outcome === "proven_fail");
  const passed = ruleResults.filter((result) => result.outcome === "not_reproduced");
  const untested = ruleResults.filter(
    (result) => result.outcome === "not_tested" || result.outcome === "not_applicable",
  );

  const lines: string[] = [""];
  if (failed.length > 0) {
    const noun = failed.length === 1 ? "problem" : "problems";
    lines.push(style.red(style.bold(`  ${failed.length} ${noun} found`)));
    for (const result of failed) {
      lines.push(`  ${style.red(SYMBOLS.fail)} ${plainText(rules.get(result.rule), result.rule)}`);
      if (result.detail !== undefined) {
        lines.push(`    ${style.dim(result.detail)}`);
      }
    }
    lines.push("");
  } else {
    lines.push(style.green(style.bold("  No problems reproduced")));
  }

  if (passed.length > 0) {
    lines.push(style.bold(`  Held up under test (${passed.length})`));
    for (const result of passed) {
      lines.push(`  ${style.green(SYMBOLS.pass)} ${plainText(rules.get(result.rule), result.rule)}`);
      const tried = routesTried(rules.get(result.rule));
      if (tried !== undefined) {
        lines.push(style.dim(`    ${tried}`));
      }
    }
    lines.push("");
  }

  if (untested.length > 0) {
    lines.push(style.amber(style.bold(`  Not tested (${untested.length})`)));
    for (const result of untested) {
      const reason = result.reason ?? result.detail;
      lines.push(
        `  ${style.grey(SYMBOLS.skip)} ${plainText(rules.get(result.rule), result.rule)}` +
          (reason === undefined ? "" : style.dim(` (${reason})`)),
      );
    }
    lines.push("");
  }

  if (options.surface !== undefined && options.surface.length > 0) {
    lines.push(...options.surface);
  } else if (options.coverage !== undefined && options.coverage.tables.length > 0) {
    const { tables, covered, uncovered } = options.coverage;
    const views = new Set(options.coverage.views ?? []);
    const named = uncovered.map((name) => (views.has(name) ? `${name} (a view)` : name));
    lines.push(
      `  ${style.bold("Coverage")}  rules cover ${covered.length} of ${tables.length} ` +
        (views.size === 0 ? "tables" : "tables and views") +
        (uncovered.length === 0 ? "" : style.amber(`; no rule for ${named.join(", ")}`)),
    );
  }
  // What Supabase's linter calls an error is shown, not folded into a count.
  const serious = advisories.filter(isSerious);
  if (serious.length > 0) {
    lines.push("");
    lines.push(style.amber(style.bold(`  Worth a look (${serious.length})`)));
    for (const advisory of serious) {
      lines.push(`  ${style.amber(SYMBOLS.warn)} ${seriousLine(advisory)}`);
    }
    lines.push(style.dim("    Supabase's linter calls these errors. They aren't rule failures; the report has the detail."));
    lines.push("");
  }
  const rest = advisories.length - serious.length;
  if (rest > 0) {
    lines.push(
      `  ${style.bold("Notes")}     ${rest} ${serious.length > 0 ? "other " : ""}advisory ${
        rest === 1 ? "note" : "notes"
      } from Supabase's linter in the report (not failures)`,
    );
  }
  return lines;
}

/** A linter finding at the level Supabase calls an error. */
export function isSerious(result: RuleResult): boolean {
  return result.outcome === "advisory" && /\(ERROR\)\./.test(result.detail ?? "");
}

/** One line for a serious finding: what it is and what it is about. */
function seriousLine(result: RuleResult): string {
  const detail = (result.detail ?? result.rule).replace(/\\`/g, "`");
  const [title = "", about = ""] = detail.split(/ \(ERROR\)\. /);
  const sentence = about.split(" Remediation:")[0] ?? "";
  return sentence.length > 0 ? `${title}: ${sentence}` : title;
}
