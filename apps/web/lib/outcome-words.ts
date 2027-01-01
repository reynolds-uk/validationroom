/** A rule's outcome in plain words. /docs/outcomes has the names the files use. */
export const OUTCOME_WORDS: Record<string, string> = {
  proven_fail: "failed",
  not_reproduced: "held",
  advisory: "advisory",
  not_tested: "not tested",
  not_applicable: "not applicable",
};
