// The versioned method a run follows, and what a result does and doesn't show.
// Reports, receipt pages and passports all print this text, so the limits of
// the evidence travel with it. Change the id when the method changes.

export const METHODOLOGY_ID = "vr-core/0.2";

export interface MethodologyStatement {
  id: string;
  /** What a run under this method shows. */
  shows: string[];
  /** What it doesn't show. */
  doesNotShow: string[];
}

export const METHODOLOGY: MethodologyStatement = {
  id: METHODOLOGY_ID,
  shows: [
    "Which rules in the contract held, and which failed, when test users made real requests to a local copy of the app at the recorded commit.",
    "For a failure: the request that got through and what came back, with test data only.",
    "Which rules couldn't be tested, and why.",
    "When signed: which CI workflow produced the receipt, and that it hasn't changed since.",
  ],
  doesNotShow: [
    "That the app has no other problems. Only the rules in the contract were tested.",
    "Anything about the live site. The run used a local copy built from the repo, not the deployed app.",
    "That a later commit behaves the same. A receipt goes stale when the code, schema or contract changes, and expires after 30 days.",
    "Compliance with any law or standard.",
  ],
};

/** The statement as markdown, for reports. */
export function methodologyMarkdown(statement: MethodologyStatement = METHODOLOGY): string[] {
  return [
    `## What this shows (method ${statement.id})`,
    "",
    ...statement.shows.map((line) => `- ${line}`),
    "",
    "## What this doesn't show",
    "",
    ...statement.doesNotShow.map((line) => `- ${line}`),
    "",
  ];
}
