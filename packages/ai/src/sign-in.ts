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
const NEEDS_SIGN_IN = new Set(["isolation", "team_isolation", "role_access", "route_isolation", "protected_columns", "route_auth"]);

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

function list(names: string[], most = 5): string {
  return names.length <= most ? names.join(", ") : `${names.slice(0, most).join(", ")} and ${names.length - most} more`;
}

/**
 * What a scan of the app found, in plain sentences: said to the owner before
 * any rule is drafted, so they can put it right, and given to the models so
 * they don't have to guess how the app works. Nothing here comes from a model.
 */
export function describeApp(model: AppModel, root: string): string[] {
  const facts: string[] = [];
  const name = (table: { schema: string; name: string }) => `${table.schema}.${table.name}`;

  const open = model.tables.filter((table) => !table.rls_enabled);
  const closed = model.tables.filter((table) => table.rls_enabled && table.policies.length === 0);
  const ruled = model.tables.filter((table) => table.rls_enabled && table.policies.length > 0);
  if (model.tables.length === 0) {
    facts.push("No tables in the public schema.");
  } else {
    const parts: string[] = [];
    if (closed.length > 0) {
      parts.push(
        `${closed.length} ${closed.length === 1 ? "has" : "have"} row level security on and no policy, so only the server can read or write ${closed.length === 1 ? "it" : "them"} (${list(closed.map(name))})`,
      );
    }
    if (ruled.length > 0) {
      parts.push(`${ruled.length} ${ruled.length === 1 ? "has" : "have"} policies that decide who sees what (${list(ruled.map(name))})`);
    }
    if (open.length > 0) {
      parts.push(`${open.length} ${open.length === 1 ? "has" : "have"} row level security off, so anyone can read ${open.length === 1 ? "it" : "them"} (${list(open.map(name))})`);
    }
    facts.push(`${model.tables.length} ${model.tables.length === 1 ? "table" : "tables"}: ${parts.join("; ")}.`);
  }

  const served = (model.views ?? []).filter((view) => view.anon_can_select || view.authenticated_can_select);
  const ownerViews = served.filter((view) => !view.security_invoker);
  if (served.length > 0) {
    facts.push(
      `${served.length} ${served.length === 1 ? "view is" : "views are"} served by Supabase's API (${list(served.map(name))})` +
        (ownerViews.length === 0
          ? "."
          : `; ${ownerViews.length} of them ${ownerViews.length === 1 ? "runs" : "run"} with the owner's rights, which skips the tables' row rules.`),
    );
  }

  const callable = model.functions ?? [];
  if (callable.length > 0) {
    facts.push(`${callable.length} database ${callable.length === 1 ? "function" : "functions"} can be called through the API (${list(callable.map((fn) => fn.name))}).`);
  }

  if (model.storage_buckets.length > 0) {
    facts.push(
      `${model.storage_buckets.length} storage ${model.storage_buckets.length === 1 ? "bucket" : "buckets"}: ` +
        `${list(model.storage_buckets.map((bucket) => `${bucket.id} (${bucket.public ? "public" : "private"})`))}.`,
    );
  }

  const routes = model.api_routes.flatMap((route) => route.methods.map((method) => `${method} ${route.path}`));
  if (routes.length > 0) {
    facts.push(`${routes.length} API ${routes.length === 1 ? "route" : "routes"}: ${list(routes, 6)}.`);
  }

  const serverFns = model.server_functions ?? [];
  if (serverFns.length > 0) {
    facts.push(
      `${serverFns.length} server ${serverFns.length === 1 ? "function" : "functions"} (TanStack Start): ${list(serverFns.map((fn) => fn.name), 6)}. No rule is drafted for these; a check of your own can call one (docs/checks.md).`,
    );
  }

  facts.push(
    usesSupabaseSignIn(model, root)
      ? "People sign in with Supabase: the database or the code refers to the signed-in user."
      : "Nothing signs people in with Supabase: no column points at a user, no policy uses auth.uid(), and the code never calls Supabase sign-in. So visitors are anonymous, and anything behind a login uses some other way of signing in.",
  );
  return facts;
}
