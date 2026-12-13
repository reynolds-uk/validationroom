import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AppModel, Rule } from "@validationroom/core";

// Models draft rules about signed-in users whenever the owner's description
// mentions members or accounts. Some apps have neither: readers are anonymous
// and one editor signs in some other way. Those rules then fail for no reason,
// or test nothing. So before keeping them, look for any sign that the app
// signs people in with Supabase.

const OWNER_NAMES = new Set(["user_id", "owner_id", "profile_id", "created_by", "author_id", "account_id"]);
const AUTH_IN_POLICY = /\bauth\s*\.\s*(uid|jwt|role|email)\s*\(/i;
const AUTH_IN_CODE =
  /\.auth\s*\.\s*(getUser|getSession|getClaims|signUp|signIn\w*|verifyOtp|exchangeCodeForSession|onAuthStateChange)\b/;
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", ".output", "dist", "build", "out", "coverage", ".validationroom", ".vercel"]);
const CODE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
const MAX_FILES = 4000;
const MAX_BYTES = 400_000;

function databaseSignsIn(model: AppModel): boolean {
  const policies = [
    ...model.tables.flatMap((table) => table.policies),
    ...model.storage_buckets.flatMap((bucket) => bucket.policies ?? []),
  ];
  return (
    model.tables.some((table) =>
      table.columns.some(
        (column) => column.foreign_key?.table === "auth.users" || OWNER_NAMES.has(column.name),
      ),
    ) ||
    policies.some((policy) => AUTH_IN_POLICY.test(`${policy.using ?? ""} ${policy.with_check ?? ""}`))
  );
}

function codeSignsIn(root: string): boolean {
  let seen = 0;
  const pending = [root];
  while (pending.length > 0 && seen < MAX_FILES) {
    const dir = pending.pop() ?? root;
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const path = join(dir, name);
      let stats;
      try {
        stats = statSync(path);
      } catch {
        continue;
      }
      if (stats.isDirectory()) {
        if (!SKIP_DIRS.has(name)) {
          pending.push(path);
        }
      } else if (CODE_FILE.test(name) && stats.size <= MAX_BYTES) {
        seen += 1;
        try {
          if (AUTH_IN_CODE.test(readFileSync(path, "utf-8"))) {
            return true;
          }
        } catch {
          // An unreadable file is no evidence either way.
        }
      }
    }
  }
  return false;
}

/** Whether anything in the database or the code signs people in with Supabase. */
export function usesSupabaseSignIn(model: AppModel, root: string): boolean {
  return databaseSignsIn(model) || codeSignsIn(root);
}

/** Rule types that only mean something when people sign in with Supabase. */
const NEEDS_SIGN_IN = new Set(["isolation", "role_access", "route_isolation", "protected_columns", "route_auth"]);

export function needsSignIn(rule: Rule): boolean {
  return NEEDS_SIGN_IN.has(rule.type);
}

export function leftOutNote(rules: Rule[]): string {
  const names = rules.map((rule) => rule.plain ?? rule.id);
  const shown = [...new Set(names)].slice(0, 4).join("; ");
  return (
    `Nothing in this app signs people in with Supabase: no column points at a user, no policy uses ` +
    `auth.uid(), and the code never calls Supabase sign-in. So ${rules.length} drafted ` +
    `${rules.length === 1 ? "rule" : "rules"} about signed-in users ${rules.length === 1 ? "was" : "were"} left out ` +
    `(${shown}${names.length > 4 ? "; and more" : ""}). If people do sign in, say how in --users and run init again, ` +
    "or write the rules in validationroom.yaml yourself."
  );
}
