import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { METHODOLOGY, type Contract, type Receipt, type RuleResult } from "@validationroom/core";
import type { Coverage } from "./results.js";
import { SYMBOLS, type Style } from "./style.js";
import { isRecord } from "./util.js";

// The passport is an app's record: who it is (as declared), and every run
// against it, newest last. Entries are only ever appended; an old result is
// never rewritten when the app is tested again. The receipt holds the
// evidence; the passport also records the policy decision about it, which
// stays outside the signed evidence.

export const SITE = "https://validationroom.com";

export interface PolicyResult {
  passed: boolean;
  reasons: string[];
}

export interface PassportEntry {
  run_id: string;
  at: string;
  commit: string;
  target: "local" | "ci";
  methodology: string;
  contract_hash: string;
  receipt_sha256: string;
  signed: boolean;
  summary: Receipt["summary"];
  coverage?: { covered: number; tables: number };
  policy: PolicyResult;
}

export interface Passport {
  version: 1;
  app: {
    name: string;
    repo: string;
    url?: string;
    owner?: string;
    data?: string;
  };
  entries: PassportEntry[];
}

/**
 * The decision about the evidence. A proven failure always fails; the
 * contract's policy can also fail untested rules or thin coverage.
 */
export function evaluatePolicy(
  policy: Contract["policy"],
  results: RuleResult[],
  coverage: Coverage | undefined,
): PolicyResult {
  const reasons: string[] = [];
  const failed = results.filter((result) => result.outcome === "proven_fail").length;
  if (failed > 0) {
    reasons.push(`${failed} ${failed === 1 ? "rule" : "rules"} failed`);
  }
  if (policy?.fail_on_not_tested === true) {
    const untested = results.filter((result) => result.outcome === "not_tested").length;
    if (untested > 0) {
      reasons.push(`${untested} ${untested === 1 ? "rule wasn't" : "rules weren't"} tested`);
    }
  }
  const minimum = policy?.min_coverage ?? 0;
  if (minimum > 0) {
    if (coverage === undefined || coverage.tables.length === 0) {
      reasons.push("table coverage couldn't be measured");
    } else {
      const share = coverage.covered.length / coverage.tables.length;
      if (share < minimum) {
        reasons.push(
          `rules cover ${coverage.covered.length} of ${coverage.tables.length} tables, ` +
            `below the policy's ${Math.round(minimum * 100)}%`,
        );
      }
    }
  }
  return { passed: reasons.length === 0, reasons };
}

export function loadPassport(path: string): Passport | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf-8"));
    if (isRecord(value) && value["version"] === 1 && Array.isArray(value["entries"])) {
      return value as unknown as Passport;
    }
  } catch {
    // A damaged file is replaced by a fresh passport below.
  }
  return undefined;
}

/**
 * Says so when the contract is not the one the last run used. A rule taken
 * out or loosened makes a run look better without the app changing, so the
 * reader is told every time. Undefined on a first run or an unchanged contract.
 */
export function contractChange(passport: Passport | undefined, receipt: Receipt): string | undefined {
  const last = passport?.entries.at(-1);
  if (last === undefined || last.contract_hash === receipt.subject.contract_hash) {
    return undefined;
  }
  return (
    `The contract changed since the last run (${last.at.slice(0, 10)}). ` +
    "This result is for the rules as they are now, so compare it with earlier runs with care."
  );
}

/** Appends a run. Earlier entries are kept exactly as they were. */
export function recordRun(
  path: string,
  app: Passport["app"],
  receipt: Receipt,
  receiptText: string,
  policy: PolicyResult,
  coverage: Coverage | undefined,
  signed: boolean,
): Passport {
  const existing = loadPassport(path);
  const entry: PassportEntry = {
    run_id: receipt.run.id,
    at: receipt.run.at,
    commit: receipt.subject.commit,
    target: receipt.subject.target,
    methodology: receipt.methodology ?? "unknown",
    contract_hash: receipt.subject.contract_hash,
    receipt_sha256: createHash("sha256").update(receiptText).digest("hex"),
    signed,
    summary: receipt.summary,
    ...(coverage === undefined
      ? {}
      : { coverage: { covered: coverage.covered.length, tables: coverage.tables.length } }),
    policy,
  };
  const passport: Passport = {
    version: 1,
    app,
    entries: [...(existing?.entries ?? []), entry],
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(passport, null, 2)}\n`, "utf-8");
  return passport;
}

export type Status = "passing" | "failing" | "stale" | "expired" | "none";

/** Where the app stands now: the latest run, judged against today and HEAD. */
export function currentStatus(
  passport: Passport | undefined,
  headCommit: string | undefined,
  now: Date = new Date(),
): { status: Status; latest?: PassportEntry } {
  const latest = passport?.entries.at(-1);
  if (latest === undefined) {
    return { status: "none" };
  }
  const ageDays = (now.getTime() - new Date(latest.at).getTime()) / 86_400_000;
  if (ageDays > 30) {
    return { status: "expired", latest };
  }
  if (headCommit !== undefined && latest.commit !== headCommit) {
    return { status: "stale", latest };
  }
  return { status: latest.policy.passed ? "passing" : "failing", latest };
}

const STATUS_TEXT: Record<Status, string> = {
  passing: "Passing: the latest run met the policy, at the current commit",
  failing: "Failing: the latest run didn't meet the policy",
  stale: "Stale: the code has changed since the latest run",
  expired: "Expired: the latest run is more than 30 days old",
  none: "No runs yet",
};

function shortDate(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

/** The repo part of a GitHub remote, if it is one. */
export function githubSlug(repo: string): string | undefined {
  const match = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(repo);
  return match?.[1];
}

export function renderPassport(
  passport: Passport | undefined,
  headCommit: string | undefined,
  style: Style,
  now: Date = new Date(),
): string[] {
  if (passport === undefined) {
    return ["No passport here yet. It starts with the first /verify (or validationroom verify)."];
  }
  const { status, latest } = currentStatus(passport, headCommit, now);
  const colour =
    status === "passing" ? style.green : status === "failing" ? style.red : style.amber;
  const lines: string[] = [
    "",
    `  ${style.bold(passport.app.name)}  ${style.dim(passport.app.repo)}`,
  ];
  const declared: [string, string | undefined][] = [
    ["URL", passport.app.url],
    ["Owner", passport.app.owner],
    ["Data", passport.app.data],
  ];
  for (const [label, value] of declared) {
    if (value !== undefined) {
      lines.push(`  ${label.padEnd(6)} ${value} ${style.dim("(declared)")}`);
    }
  }
  lines.push("");
  lines.push(`  ${colour(style.bold(STATUS_TEXT[status]))}`);
  if (latest !== undefined && !latest.policy.passed) {
    lines.push(`  ${style.dim(latest.policy.reasons.join("; "))}`);
  }
  lines.push("");
  lines.push(style.bold("  History (newest first)"));
  for (const entry of [...passport.entries].reverse().slice(0, 10)) {
    // A run that met the policy with rules not tested isn't shown as a clean pass.
    const mark = !entry.policy.passed
      ? style.red(SYMBOLS.fail)
      : entry.summary.not_tested > 0
        ? style.amber(SYMBOLS.warn)
        : style.green(SYMBOLS.pass);
    const coverage =
      entry.coverage === undefined ? "" : `, ${entry.coverage.covered}/${entry.coverage.tables} tables`;
    lines.push(
      `  ${mark} ${shortDate(entry.at)}  ${entry.commit === "unknown" ? "no git " : entry.commit.slice(0, 7)}  ` +
        style.dim(
          `${entry.summary.proven_fail} failed, ${entry.summary.not_reproduced} held, ` +
            `${entry.summary.not_tested} not tested${coverage}` +
            `${entry.signed ? ", signed" : ""} · ${entry.methodology}`,
        ),
    );
  }
  if (passport.entries.length > 10) {
    lines.push(style.dim(`  …and ${passport.entries.length - 10} earlier runs`));
  }
  lines.push("");
  lines.push(style.bold(`  What a run shows (${METHODOLOGY.id})`));
  for (const line of METHODOLOGY.shows) {
    lines.push(`  ${style.dim("·")} ${line}`);
  }
  lines.push(style.bold("  What it doesn't show"));
  for (const line of METHODOLOGY.doesNotShow) {
    lines.push(`  ${style.dim("·")} ${line}`);
  }
  const slug = githubSlug(passport.app.repo);
  if (slug !== undefined) {
    lines.push("");
    lines.push(style.dim("  Public passport, once CI publishes a signed receipt:"));
    lines.push(`  ${SITE}/p/${slug}`);
    lines.push(style.dim("  README badge:"));
    lines.push(`  [![ValidationRoom](${SITE}/p/${slug}/badge.svg)](${SITE}/p/${slug})`);
  }
  return lines;
}
