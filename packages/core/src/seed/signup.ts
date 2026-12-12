import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { assertLoopbackUrl } from "../loopback.js";

// When Supabase Auth can't create a test user, it answers "Database error
// creating new user" and the real reason stays in its own log. This finds the
// reason on the local copy: it inserts one synthetic user into auth.users
// inside a transaction, as the role Supabase Auth uses where it can, reads the
// error Postgres gives, and rolls back. Nothing is kept.

export interface SignUpTrigger {
  name: string;
  /** The trigger's function, such as `public.handle_new_user()`. */
  function: string;
}

export interface SignUpFailure {
  /** Postgres's message, such as `relation "public.profiles" does not exist`. */
  message: string;
  /** The SQLSTATE code, such as 42P01. */
  code?: string;
  /** Where it failed, such as `PL/pgSQL function public.handle_new_user() line 4 at SQL statement`. */
  where?: string;
  /** The enabled triggers on auth.users. */
  triggers: SignUpTrigger[];
}

/** The minimal query surface this needs, so tests can supply a fake. */
export interface SignUpDb {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

const TRIGGERS_SQL = `
select t.tgname as name, p.oid::regprocedure::text as function
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
where t.tgrelid = 'auth.users'::regclass
  and not t.tgisinternal
  and t.tgenabled <> 'D'
order by t.tgname`;

const INSERT_SQL = `
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '', now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
)`;

async function connect(dbUrl: string): Promise<SignUpDb> {
  const client = new Client({
    connectionString: dbUrl,
    application_name: "validationroom-signup-check",
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });
  await client.connect();
  return client;
}

function errorFields(error: unknown): { message: string; code?: string; where?: string } {
  const record = (typeof error === "object" && error !== null ? error : {}) as Record<
    string,
    unknown
  >;
  const message =
    typeof record["message"] === "string" ? record["message"] : String(error ?? "unknown error");
  return {
    message,
    ...(typeof record["code"] === "string" ? { code: record["code"] } : {}),
    ...(typeof record["where"] === "string" ? { where: record["where"] } : {}),
  };
}

/**
 * Tries one synthetic sign-up on the local database and returns why it fails,
 * or undefined when it succeeds or the check itself can't run.
 */
export async function diagnoseSignUp(
  dbUrl: string,
  open: (dbUrl: string) => Promise<SignUpDb> = connect,
): Promise<SignUpFailure | undefined> {
  assertLoopbackUrl(dbUrl, "database URL");
  let db: SignUpDb;
  try {
    db = await open(dbUrl);
  } catch {
    return undefined;
  }

  try {
    let triggers: SignUpTrigger[] = [];
    try {
      const listed = await db.query(TRIGGERS_SQL);
      triggers = listed.rows.map((row) => ({
        name: String(row["name"]),
        function: String(row["function"]),
      }));
    } catch {
      // No auth schema: not a Supabase database, so there is nothing to check.
      return undefined;
    }

    await db.query("begin");
    try {
      // Act as Supabase Auth does, so a trigger that needs SECURITY DEFINER
      // fails here as it does there. Older images may not have the role.
      await db.query("savepoint as_auth");
      try {
        await db.query("set local role supabase_auth_admin");
      } catch {
        await db.query("rollback to savepoint as_auth");
      }
      const id = randomUUID();
      await db.query(INSERT_SQL, [id, `vr_signup_check+${id.slice(0, 8)}@example.test`]);
      return undefined;
    } catch (error) {
      return { ...errorFields(error), triggers };
    } finally {
      try {
        await db.query("rollback");
      } catch {
        // A broken connection rolls back by itself.
      }
    }
  } finally {
    try {
      await db.end();
    } catch {
      // Already closed.
    }
  }
}

function functionIn(where: string | undefined): string | undefined {
  if (where === undefined) {
    return undefined;
  }
  const match = /function ([\w."]+)\(/.exec(where);
  return match?.[1];
}

function quoted(message: string, pattern: RegExp): string | undefined {
  return pattern.exec(message)?.[1];
}

/**
 * Plain sentences for a failed sign-up: what failed, where, and what to do.
 * Says only what the error shows.
 */
export function explainSignUpFailure(failure: SignUpFailure): string {
  const fn = functionIn(failure.where);
  const place = fn === undefined ? "" : ` in ${fn}`;
  const head = `Creating a user fails on the local copy: ${failure.message}${place}.`;
  const rebuild =
    "Then run `supabase stop --no-backup` and `npx validationroom start` to rebuild the local copy.";

  switch (failure.code) {
    case "42P01": {
      const name = quoted(failure.message, /relation "([^"]+)"/) ?? "that table";
      return (
        `${head} ${name} isn't created by any of the app's migrations, so it was probably made ` +
        "in the Supabase dashboard. Run `supabase db pull` with the live project linked to add it " +
        `as a migration. ${rebuild}`
      );
    }
    case "42703":
    case "42883": {
      const kind = failure.code === "42703" ? "column" : "function";
      return (
        `${head} That ${kind} isn't created by any of the app's migrations, so it was probably ` +
        "made in the Supabase dashboard. Run `supabase db pull` with the live project linked to " +
        `add it as a migration. ${rebuild}`
      );
    }
    case "23505": {
      if (failure.triggers.length > 1) {
        const names = failure.triggers.map((t) => `${t.name} (${t.function})`).join(", ");
        return (
          `${head} auth.users has ${failure.triggers.length} triggers, ${names}, and more than ` +
          "one of them makes the same row for a new user. The live project may have dropped one " +
          "in the dashboard; `supabase db pull` brings its triggers into a migration. " +
          rebuild
        );
      }
      return (
        `${head} The new user's row is made twice: by the sign-up trigger and by another ` +
        "trigger or default on that table. `supabase db pull` brings the live project's version " +
        `into a migration. ${rebuild}`
      );
    }
    case "42501":
      return (
        `${head} Supabase Auth isn't allowed to write there. The trigger's function usually ` +
        "needs `security definer`; check how it is declared in the live project."
      );
    default:
      return head;
  }
}
