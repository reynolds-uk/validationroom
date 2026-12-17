import type { Receipt } from "@validationroom/core/types";
import { INTOTO_STATEMENT_TYPE } from "./statement.js";

// A receipt in the shape other supply-chain tools already read: an in-toto
// Statement whose predicate is the in-toto test-result predicate, v0.1.
// It is a view of a receipt, made from it and holding less than it does. The
// evidence is still the receipt, signed in CI. Nothing here decides an outcome.

/** The predicate type of the in-toto test-result predicate, version 0.1. */
export const TEST_RESULT_PREDICATE_TYPE = "https://in-toto.io/attestation/test-result/v0.1";

export type TestResult = "PASSED" | "WARNED" | "FAILED";

export interface ResourceDescriptor {
  name: string;
  digest: Record<string, string>;
  uri?: string;
}

export interface TestResultPredicate {
  result: TestResult;
  configuration: ResourceDescriptor[];
  url?: string;
  passedTests: string[];
  warnedTests: string[];
  failedTests: string[];
}

export interface TestResultStatement {
  _type: typeof INTOTO_STATEMENT_TYPE;
  subject: ResourceDescriptor[];
  predicateType: typeof TEST_RESULT_PREDICATE_TYPE;
  predicate: TestResultPredicate;
}

export interface TestResultOptions {
  /** The contract file's name, as the configuration entry shows it. */
  contractName?: string;
  /** Where the run can be looked at, such as its page on the public log. */
  url?: string;
}

const GIT_COMMIT = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;

/** The hex part of a hash written as "sha256:<hex>" or as bare hex. */
function hex(hash: string): string {
  return hash.startsWith("sha256:") ? hash.slice("sha256:".length) : hash;
}

/**
 * Builds the statement from a receipt.
 *
 * - The subject is the git commit the run describes.
 * - `failedTests` are the rules a probe broke (`proven_fail`).
 * - `passedTests` are the rules the probes ran and did not break (`not_reproduced`).
 * - `warnedTests` are the rules that could not be tested (`not_tested`).
 * - A rule that does not apply to the app (`not_applicable`) and an advisory
 *   note are in none of the three: no test of them ran.
 * - `result` is FAILED when any rule failed, else WARNED when any could not
 *   be tested, else PASSED. PASSED with no passed tests is never written: a
 *   run that tested nothing is WARNED.
 *
 * Throws when the receipt has no git commit, because a statement about
 * nothing in particular is worse than none.
 */
export function buildTestResultStatement(receipt: Receipt, options: TestResultOptions = {}): TestResultStatement {
  const commit = receipt.subject.commit;
  if (!GIT_COMMIT.test(commit)) {
    throw new Error(
      "This receipt has no git commit, so there is nothing for the statement to be about. " +
        "Commit your work, run verify again, then export.",
    );
  }
  const ids = (outcome: string): string[] =>
    [...new Set(receipt.results.filter((result) => result.outcome === outcome).map((result) => result.rule))].sort();
  const failedTests = ids("proven_fail");
  const warnedTests = ids("not_tested");
  const passedTests = ids("not_reproduced");
  const result: TestResult =
    failedTests.length > 0 ? "FAILED" : warnedTests.length > 0 || passedTests.length === 0 ? "WARNED" : "PASSED";
  return {
    _type: INTOTO_STATEMENT_TYPE,
    subject: [{ name: receipt.subject.repo, digest: { gitCommit: commit } }],
    predicateType: TEST_RESULT_PREDICATE_TYPE,
    predicate: {
      result,
      configuration: [
        {
          name: options.contractName ?? "validationroom.yaml",
          digest: { sha256: hex(receipt.subject.contract_hash) },
        },
      ],
      ...(options.url === undefined ? {} : { url: options.url }),
      passedTests,
      warnedTests,
      failedTests,
    },
  };
}
