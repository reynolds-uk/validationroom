import { basename } from "node:path";
import { methodologyMarkdown } from "./methodology.js";
import type { EvidenceEntry } from "../plugin/types.js";
import type { Receipt, RuleResult } from "../types/receipt.js";

export interface ReportInput {
  appName: string;
  contractPath: string;
  runId: string;
  at: string;
  target: string;
  commit?: string;
  durationS: number;
  results: RuleResult[];
  evidence: EvidenceEntry[];
  receipt: Receipt;
  /** Model-written prose. It explains, and never changes a result. */
  explanation?: string;
  fixPrompts?: { rule: string; prompt: string }[];
  /** Each rule's one-line plain description from the contract, by rule id. */
  plain?: Record<string, string | undefined>;
  /** True when the contract has tls rules, which make passive handshakes with public hosts. */
  checksPublicTls?: boolean;
  /** How the local database was built, when `validationroom start` had to work round its migrations. */
  localCopy?: LocalCopyNote;
  /** The tables each rule tests, by rule id. */
  ruleTables?: Record<string, string[]>;
}

export interface LocalCopyNote {
  builtAt: string;
  /** Statements that didn't apply as written. */
  differences: number;
  /** Tables whose structure or policies may differ from the live app's. */
  tablesThatMayDiffer: string[];
}

function code(value: string): string {
  return `\`${value.replace(/`/g, "'")}\``;
}

function evidenceById(evidence: EvidenceEntry[], id: string | undefined): EvidenceEntry[] {
  if (id === undefined) {
    return [];
  }
  const entry = evidence.find((candidate) => candidate.id === id);
  return entry === undefined ? [] : [entry];
}

function renderEvidence(entry: EvidenceEntry): string[] {
  const lines: string[] = [];
  lines.push(`### ${entry.id}: ${entry.plugin} / ${entry.rule}`);
  lines.push("");
  lines.push(`- Case: ${code(entry.case)}`);
  lines.push(`- Persona: ${code(entry.persona)}`);
  lines.push(`- Request: ${code(entry.request)}`);
  lines.push(`- HTTP status: ${entry.status === null ? "no response" : entry.status}`);
  lines.push(
    `- Response shape: ${entry.fingerprint.type}${
      entry.fingerprint.items === undefined ? "" : ` (${entry.fingerprint.items} items)`
    }${entry.fingerprint.fields === undefined ? "" : `, fields ${entry.fingerprint.fields.join(", ")}`}`,
  );
  lines.push(`- Rows or objects returned: ${entry.count}`);
  if (entry.markers.length > 0) {
    lines.push(`- Markers seen: ${entry.markers.join(", ")}`);
  }
  if (entry.effect !== undefined) {
    lines.push(`- Effect: ${entry.effect}`);
  }
  if (entry.error !== undefined) {
    lines.push(`- Probe error: ${entry.error}`);
  }
  lines.push("");
  lines.push("Redacted body:");
  lines.push("");
  lines.push("```json");
  lines.push(JSON.stringify(entry.body, null, 2));
  lines.push("```");
  lines.push("");
  return lines;
}

/**
 * Renders the human report. It keeps the redacted evidence for every case and
 * names the rules that were not tested, so nothing is silently skipped.
 */
export function renderReport(input: ReportInput): string {
  const lines: string[] = [];
  const skipped = input.results.filter((result) => result.outcome === "not_tested");

  const ruleResults = input.results.filter((result) => result.outcome !== "advisory");
  const advisories = input.results.filter((result) => result.outcome === "advisory");
  const failed = ruleResults.filter((result) => result.outcome === "proven_fail");
  const held = ruleResults.filter((result) => result.outcome === "not_reproduced");
  const said = (rule: string) => input.plain?.[rule]?.replace(/\.$/, "") ?? rule;
  // Backslashes first, so an escaped pipe can't be turned back into a column break.
  const cell = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const mayDiffer = new Set(input.localCopy?.tablesThatMayDiffer ?? []);
  const differs = (rule: string): boolean =>
    (input.ruleTables?.[rule] ?? []).some((table) => mayDiffer.has(table));
  const caveat = (rule: string): string =>
    differs(rule) ? " The local copy of this rule's table may differ from the live app." : "";

  lines.push("# ValidationRoom report");
  lines.push("");
  lines.push(`App: ${input.appName}`);
  lines.push(`Contract: ${code(basename(input.contractPath))}`);
  lines.push(`Run: ${code(input.runId)}`);
  lines.push(`Started: ${input.at}`);
  lines.push(`Target: ${input.target} (this machine only)`);
  lines.push(`Commit: ${code(input.commit ?? "unknown")}`);
  lines.push(`Duration: ${input.durationS}s`);
  if (input.receipt.mode === "app-only") {
    lines.push(
      "Mode: app only. This app has no Supabase project, so no database tests were run. " +
        "Only tests that go through the app itself were.",
    );
  }
  lines.push("");

  if (failed.length > 0) {
    lines.push(`## What broke (${failed.length})`);
    lines.push("");
    for (const result of failed) {
      const detail = result.detail === undefined ? "" : ` ${result.detail}`;
      lines.push(`- ${said(result.rule)}.${detail} Rule ${code(result.rule)}.${caveat(result.rule)}`);
    }
    lines.push("");
  } else {
    lines.push("## Result");
    lines.push("");
    lines.push(
      `No rule broke. ${held.length} held up under test` +
        (skipped.length > 0 ? ` and ${skipped.length} couldn't be tested.` : "."),
    );
    lines.push("");
  }

  lines.push("## Results");
  lines.push("");
  lines.push("| Rule | Outcome | Detail |");
  lines.push("| --- | --- | --- |");
  for (const result of ruleResults) {
    const detail = `${result.detail ?? result.reason ?? ""}${caveat(result.rule)}`.trim();
    lines.push(`| ${result.rule} | ${result.outcome} | ${cell(detail)} |`);
  }
  lines.push("");

  if (input.localCopy !== undefined && input.localCopy.differences > 0) {
    const copy = input.localCopy;
    lines.push("## The local copy");
    lines.push("");
    lines.push(
      `This app's migrations don't all replay on a fresh database, so \`validationroom start\` built the local copy ` +
        `a statement at a time (${copy.builtAt}). ${copy.differences} ` +
        `${copy.differences === 1 ? "statement" : "statements"} didn't apply as written; ` +
        `${code(".validationroom/local-copy.json")} lists them.` +
        (copy.tablesThatMayDiffer.length === 0
          ? " None of them change a table's structure or policies, so the results aren't affected."
          : ` The structure or policies of these tables may differ from the live app, and so may results on them: ` +
            `${copy.tablesThatMayDiffer.map(code).join(", ")}.`),
    );
    lines.push("");
  }

  const summary = input.receipt.summary;
  lines.push(
    `Summary: ${summary.proven_fail} proven_fail, ${summary.not_reproduced} not_reproduced, ` +
      `${summary.advisory} advisory, ${summary.not_tested} not_tested, ` +
      `${summary.not_applicable} not_applicable.`,
  );
  lines.push("");

  // What the linter calls an error is shown in full, above the folded notes.
  const serious = advisories.filter((result) => /\(ERROR\)\./.test(result.detail ?? ""));
  if (serious.length > 0) {
    lines.push("## Worth a look");
    lines.push("");
    lines.push(
      "Supabase's linter calls these errors. They aren't rule failures, and no request tested them, but read them.",
    );
    lines.push("");
    for (const result of serious) {
      lines.push(`- ${code(result.rule)}: ${result.detail ?? ""}`);
    }
    lines.push("");
  }

  if (advisories.length > 0) {
    const noun = advisories.length === 1 ? "note" : "notes";
    lines.push("<details>");
    lines.push(
      `<summary>${advisories.length} advisory ${noun}. These are suggestions, not failures.</summary>`,
    );
    lines.push("");
    for (const result of advisories) {
      lines.push(`- ${code(result.rule)}: ${result.detail ?? result.reason ?? ""}`);
    }
    lines.push("");
    lines.push("</details>");
    lines.push("");
  }

  if (skipped.length > 0) {
    lines.push("## Rules that were not tested");
    lines.push("");
    for (const result of skipped) {
      lines.push(`- ${code(result.rule)}: ${result.reason ?? "no reason recorded"}`);
    }
    lines.push("");
  }

  lines.push("## What this run covers");
  lines.push("");
  lines.push(
    `This run tested the rules in the contract against the local app between ` +
      `${input.at} and the report time. Every outcome comes from a deterministic probe, not from a model. ` +
      `The result is bound to one commit, schema and contract, and expires at ${input.receipt.expires_at}. ` +
      `It says nothing about routes, tables or behaviour outside the contract. ` +
      (input.checksPublicTls === true
        ? `Apart from ordinary TLS handshakes with the addresses its tls rules name, it did not contact a deployed app.`
        : `It does not test a deployed app.`),
  );
  lines.push("");

  if (input.explanation !== undefined && input.explanation.length > 0) {
    lines.push("## Explanation");
    lines.push("");
    lines.push(input.explanation);
    lines.push("");
  }

  if (input.fixPrompts !== undefined && input.fixPrompts.length > 0) {
    lines.push("## Fix prompts");
    lines.push("");
    for (const fix of input.fixPrompts) {
      lines.push(`### ${fix.rule}`);
      lines.push("");
      lines.push(fix.prompt);
      lines.push("");
    }
  }

  lines.push("## Evidence");
  lines.push("");
  if (input.evidence.length === 0) {
    lines.push("No probe cases ran.");
    lines.push("");
  }
  for (const entry of input.evidence) {
    lines.push(...renderEvidence(entry));
  }

  const cited = input.results
    .map((result) => result.evidence)
    .filter((id): id is string => id !== undefined);
  if (cited.length > 0) {
    lines.push("## Decisive evidence");
    lines.push("");
    for (const result of input.results) {
      for (const entry of evidenceById(input.evidence, result.evidence)) {
        lines.push(
          `- ${result.rule}: ${entry.id} (${entry.request}, HTTP ${entry.status ?? "no response"})`,
        );
      }
    }
    lines.push("");
  }

  lines.push("");
  lines.push(...methodologyMarkdown());
  return `${lines.join("\n").trimEnd()}\n`;
}
