/**
 * The sample apps behind /accuracy. Each has a planted flaw and a fixed copy,
 * and CI runs the whole pipeline on all twelve against a real local Supabase
 * on every change. accuracy.test.ts checks this list against the fixtures'
 * expected.json files, so the page can't drift from what CI proves.
 */
export interface SampleApp {
  variant: string;
  flaw: string;
  /** Rules that must fail on the flawed copy and hold on the fixed one. */
  caughtBy: string[];
  /** Every rule in the contract, flawed and fixed. */
  rules: number;
}

export const SAMPLE_APPS: SampleApp[] = [
  {
    variant: "isolation-broken",
    flaw: "The expenses read policy lets any signed-in user read everyone's expenses.",
    caughtBy: ["expenses-owner-only", "expense-journey-owner-only"],
    rules: 5,
  },
  {
    variant: "anon-read",
    flaw: "Visitors who aren't signed in can read every profile.",
    caughtBy: ["profiles-private"],
    rules: 4,
  },
  {
    variant: "storage-open",
    flaw: "The receipts storage bucket is public, so anyone can download the files.",
    caughtBy: ["receipts-bucket"],
    rules: 4,
  },
  {
    variant: "route-unauth",
    flaw: "An API route answers requests that have no session.",
    caughtBy: ["api-requires-login"],
    rules: 4,
  },
  {
    variant: "route-idor",
    flaw: "An API route checks the caller is signed in, then reads with the service key and returns anyone's expense by id.",
    caughtBy: ["expense-route-owner-only"],
    rules: 5,
  },
  {
    variant: "self-promotion",
    flaw: "Users can update their own profile row, including its role, so they can make themselves admin.",
    caughtBy: ["no-self-promotion"],
    rules: 5,
  },
];

/** Totals from the real-apps run, failures counted across apps only. */
export const REAL_APPS = {
  tried: 25,
  ranEndToEnd: 8,
  noUserTable: 3,
  couldNotRebuild: 14,
  rules: 150,
  held: 109,
  failed: 18,
  notTested: 23,
} as const;
