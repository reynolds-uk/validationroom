import type { AppModel, Contract, Rule, RuleResult } from "@validationroom/core";
import { SYMBOLS, type Style } from "./style.js";

// Turns a run's results into something a person can read: each rule as its
// plain-English sentence, what happened, and what the rules don't cover.

function ruleTables(rule: Rule): string[] {
  if (
    rule.type === "isolation" ||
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
}

/** Which discovered tables have at least one rule. Storage and routes are left out. */
export function coverage(contract: Contract, model: AppModel): Coverage {
  const tables = model.tables.map((table) => `${table.schema}.${table.name}`);
  const ruled = new Set(contract.rules.flatMap(ruleTables));
  return {
    tables,
    covered: tables.filter((table) => ruled.has(table)),
    uncovered: tables.filter((table) => !ruled.has(table)),
  };
}

export function renderResults(options: {
  contract: Contract;
  results: RuleResult[];
  coverage?: Coverage;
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

  if (options.coverage !== undefined && options.coverage.tables.length > 0) {
    const { tables, covered, uncovered } = options.coverage;
    lines.push(
      `  ${style.bold("Coverage")}  rules cover ${covered.length} of ${tables.length} tables` +
        (uncovered.length === 0 ? "" : style.amber(`; no rule for ${uncovered.join(", ")}`)),
    );
  }
  if (advisories.length > 0) {
    lines.push(
      `  ${style.bold("Notes")}     ${advisories.length} advisory ${
        advisories.length === 1 ? "note" : "notes"
      } from Supabase's linter in the report (not failures)`,
    );
  }
  return lines;
}
