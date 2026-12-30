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

/**
 * Totals from the real-apps run of the 30th December 2026, on 0.24.1 (validationroom
 * start, init --no-ai, verify), failures counted across apps only.
 */
export const REAL_APPS = {
  /** Apps with their migrations in the repo. 24 were built with Lovable, and two are Next.js apps. */
  tried: 26,
  builtWithLovable: 24,
  /** Apps whose migrations didn't all replay as written, which start worked round. */
  workedRound: 14,
  ranEndToEnd: 23,
  /** Of the apps that ran, those with no table tied to a user in the local copy, which got only the standard rules. */
  noUserTable: 3,
  /** Apps where Supabase Auth couldn't create test users on the local copy. */
  testUsersRefused: 3,
  /** Of the apps that ran, those with a table whose local copy may differ from the live app. */
  mayDiffer: 10,
  rules: 403,
  held: 319,
  failed: 64,
  notTested: 20,
  /** Of the failures, apps with a secret key written into a committed file. */
  secretKeys: 1,
} as const;
