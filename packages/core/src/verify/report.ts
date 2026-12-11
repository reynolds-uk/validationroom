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

  lines.push("# ValidationRoom report");
  lines.push("");
  lines.push(`App: ${input.appName}`);
  lines.push(`Contract: ${code(input.contractPath)}`);
  lines.push(`Run: ${code(input.runId)}`);
  lines.push(`Started: ${input.at}`);
  lines.push(`Target: ${input.target} (this machine only)`);
  lines.push(`Commit: ${code(input.commit ?? "unknown")}`);
  lines.push(`Duration: ${input.durationS}s`);
  lines.push("");

  lines.push("## Results");
  lines.push("");
  lines.push("| Rule | Outcome | Detail |");
  lines.push("| --- | --- | --- |");
  for (const result of input.results) {
    const detail = result.detail ?? result.reason ?? "";
    lines.push(`| ${result.rule} | ${result.outcome} | ${detail.replace(/\|/g, "\\|")} |`);
  }
  lines.push("");

  const summary = input.receipt.summary;
  lines.push(
    `Summary: ${summary.proven_fail} proven_fail, ${summary.not_reproduced} not_reproduced, ` +
      `${summary.advisory} advisory, ${summary.not_tested} not_tested, ` +
      `${summary.not_applicable} not_applicable.`,
  );
  lines.push("");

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
      `It says nothing about routes, tables or behaviour outside the contract, and it does not test a deployed app.`,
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
