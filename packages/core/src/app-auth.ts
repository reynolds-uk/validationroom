import { randomBytes } from "node:crypto";
import { assertLoopbackUrl } from "./loopback.js";
import type { Contract } from "./types/contract.js";

// Two test users, signed in through the app's own sign-in. For an app with no
// Supabase project, this is the only way to act as a signed-in user: there is
// no database to make users in. The contract's auth: block says which requests
// to send. Each user is given an address at validationroom.test and a random
// password, unless the owner supplied two accounts, or two sessions, of their
// own through settings. Passwords, cookies and tokens stay in memory: they are
// never written to disk, a log, a report or a receipt.
//
// When the app won't give a session to a request alone (it wants an email
// confirmed, a captcha solved, or a sign-in with another company), this stops
// and says so. It never tries to get round that.

export type AuthBlock = NonNullable<Contract["auth"]>;

/** The names of the two test users an ownership rule acts as. */
export const APP_USERS = ["user_a", "user_b"] as const;

export interface AppSession {
  name: string;
  /** The Cookie header value for this user. Empty when the app gave only a token. Kept in memory only. */
  cookie: string;
  /** Sent as "Authorization: Bearer". Kept in memory only. */
  token?: string;
  /** The address used, when there was one. */
  email?: string;
}

/** One test account or session the owner supplied. Either an address and a password, or a cookie or token. */
export interface SuppliedUser {
  email?: string;
  password?: string;
  cookie?: string;
  token?: string;
}

export interface AppSignInResult {
  sessions: AppSession[];
  /** Why the users couldn't be signed in. The rules that need them are then not tested. */
  problem?: string;
}

export interface AppSignInOptions {
  /** Left out only when both users' sessions are supplied. */
  auth?: AuthBlock;
  appUrl: string;
  /** Makes each address unique to the run. */
  runId: string;
  /** The owner's own two test users, in the order user_a, user_b. */
  supplied?: readonly [SuppliedUser, SuppliedUser];
  fetchImpl?: typeof fetch;
}

interface ParsedRequest {
  method: string;
  path: string;
}

function parseRequest(text: string, name: string): ParsedRequest | string {
  const match = /^(POST|PUT)\s+(\/\S*)$/.exec(text.trim());
  if (match?.[1] === undefined || match[2] === undefined) {
    return `auth.${name} is "${text}". Write it as "POST /path".`;
  }
  return { method: match[1], path: match[2] };
}

/** "name=value" pairs from the Set-Cookie headers, joined for a Cookie header. */
export function cookiesFrom(response: Response): string {
  const headers =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : (response.headers.get("set-cookie") ?? "").split(/,(?=\s*[^;,=\s]+=)/);
  const pairs = new Map<string, string>();
  for (const header of headers) {
    const first = header.split(";")[0]?.trim() ?? "";
    const equals = first.indexOf("=");
    if (equals > 0) {
      const value = first.slice(equals + 1);
      // An empty value is the app clearing a cookie, not setting one.
      if (value.length > 0 && value !== '""') {
        pairs.set(first.slice(0, equals), value);
      }
    }
  }
  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

function mergeCookies(first: string, second: string): string {
  const pairs = new Map<string, string>();
  for (const part of `${first}; ${second}`.split(";")) {
    const text = part.trim();
    const equals = text.indexOf("=");
    if (equals > 0) {
      pairs.set(text.slice(0, equals), text.slice(equals + 1));
    }
  }
  return [...pairs.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

/** Where apps usually put the session token in a sign-in response, likeliest first. */
const TOKEN_PLACES = [
  "token",
  "access_token",
  "accessToken",
  "jwt",
  "session.access_token",
  "session.accessToken",
  "session.token",
  "data.token",
  "data.access_token",
  "data.accessToken",
  "data.session.access_token",
  "tokens.access",
  "tokens.access_token",
  "tokens.accessToken",
  "user.token",
];

/** One header's worth of printable text with no spaces: anything else isn't a token. */
const TOKEN = /^[\x21-\x7e]{8,8192}$/;

function valueAt(body: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, part) => (value !== null && typeof value === "object" ? (value as Record<string, unknown>)[part] : undefined),
      body,
    );
}

/** The session token in a sign-in response, from the place named or the usual ones. */
export function tokenFrom(response: Response, text: string, place?: string): string | undefined {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const usable = (value: unknown): value is string => typeof value === "string" && TOKEN.test(value);
  if (place !== undefined) {
    const named = valueAt(body, place);
    return usable(named) ? named : undefined;
  }
  const header = response.headers.get("set-auth-token") ?? undefined;
  return [header, ...TOKEN_PLACES.map((path) => valueAt(body, path))].find(usable);
}

/** What a refusal to sign up or sign in most likely means, in words the owner can act on. */
function explain(step: string, request: string, status: number, body: string, origin: string): string {
  const text = body.slice(0, 2000).toLowerCase();
  if (/captcha|turnstile|recaptcha|hcaptcha/.test(text)) {
    return `${request} asked for a captcha, which a test can't solve. Turn it off for local runs, then verify again.`;
  }
  if (/verif|confirm/.test(text) && /e-?mail/.test(text)) {
    return (
      `${request} wants the email address confirmed before it gives a session. ` +
      "Turn email confirmation off for local runs, or supply two test accounts that are already confirmed, then verify again."
    );
  }
  if (/\borigin\b|csrf/.test(text)) {
    return (
      `${request} refused a request from ${origin}. If the app expects another local address, such as localhost in place of 127.0.0.1, ` +
      "give that one with --app-url. If it needs a CSRF token, supply two sessions instead."
    );
  }
  return `${request} answered HTTP ${status}, so the test user couldn't ${step}.`;
}

const SUPPLY = "https://validationroom.com/docs/own-sign-in says how to supply two accounts or two sessions.";

/** Whether these two are usable as two different people. */
function suppliedProblem(users: readonly [SuppliedUser, SuppliedUser]): string | undefined {
  const [first, second] = users;
  const same = (["email", "cookie", "token"] as const).some(
    (key) => first[key] !== undefined && first[key]?.toLowerCase() === second[key]?.toLowerCase(),
  );
  return same
    ? "The two test users supplied are the same one, so nothing could be learnt about one user reaching another's data. Supply two different accounts."
    : undefined;
}

const hasSession = (user: SuppliedUser | undefined): boolean =>
  user?.cookie !== undefined || user?.token !== undefined;

/**
 * Signs in the two test users, making them first unless they were supplied.
 * Returns the sessions, or a problem in plain words. It never throws for
 * something the app did.
 */
export async function signInAppUsers(options: AppSignInOptions): Promise<AppSignInResult> {
  assertLoopbackUrl(options.appUrl, "app URL");
  const fetchImpl = options.fetchImpl ?? fetch;
  const { auth, supplied } = options;
  const failed = (problem: string): AppSignInResult => ({ sessions: [], problem });

  const unusable = supplied === undefined ? undefined : suppliedProblem(supplied);
  if (unusable !== undefined) {
    return failed(unusable);
  }

  const needsRequest = !(hasSession(supplied?.[0]) && hasSession(supplied?.[1]));
  if (needsRequest && auth?.sign_in === undefined) {
    return failed(
      "The contract doesn't say how to sign in. Add sign_in to its auth: block, or supply two sessions. " + SUPPLY,
    );
  }
  const signIn = auth?.sign_in === undefined ? undefined : parseRequest(auth.sign_in, "sign_in");
  if (typeof signIn === "string") {
    return failed(signIn);
  }
  const signUp = auth?.sign_up === undefined ? undefined : parseRequest(auth.sign_up, "sign_up");
  if (typeof signUp === "string") {
    return failed(signUp);
  }

  const emailField = auth?.fields?.email ?? "email";
  const passwordField = auth?.fields?.password ?? "password";
  const origin = new URL(options.appUrl).origin;
  const sessions: AppSession[] = [];

  for (const [index, name] of APP_USERS.entries()) {
    const given = supplied?.[index];
    if (given !== undefined && hasSession(given)) {
      sessions.push({
        name,
        cookie: given.cookie ?? "",
        ...(given.token === undefined ? {} : { token: given.token }),
      });
      continue;
    }
    if (signIn === undefined) {
      return failed(`No session was supplied for ${name}. ${SUPPLY}`);
    }
    const tag = `${options.runId}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const email = given?.email ?? `${tag}@validationroom.test`;
    // Long, mixed and random, to pass an app's own password rules.
    const password = given?.password ?? `Vr-${randomBytes(18).toString("base64url")}-9a`;
    const body = JSON.stringify({ ...(auth?.extra ?? {}), [emailField]: email, [passwordField]: password });
    let cookie = "";
    let token: string | undefined;

    const send = async (request: ParsedRequest): Promise<Response | string> => {
      try {
        return await fetchImpl(new URL(request.path, origin).toString(), {
          method: request.method,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Origin: origin,
            ...(cookie.length === 0 ? {} : { Cookie: cookie }),
          },
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        return `the app wasn't running, so the test users couldn't sign in. Start it, then verify again`;
      }
    };

    // A supplied account exists already, so it isn't signed up.
    if (signUp !== undefined && given === undefined) {
      const response = await send(signUp);
      if (typeof response === "string") {
        return failed(response);
      }
      const text = await response.text();
      if (response.status >= 400) {
        return failed(explain("sign up", `${signUp.method} ${signUp.path}`, response.status, text, origin));
      }
      cookie = cookiesFrom(response);
      token = tokenFrom(response, text, auth?.token);
    }

    const response = await send(signIn);
    if (typeof response === "string") {
      return failed(response);
    }
    const text = await response.text();
    if (response.status >= 400) {
      const reason = explain("sign in", `${signIn.method} ${signIn.path}`, response.status, text, origin);
      return failed(given === undefined ? reason : `${reason} This was the account you supplied for ${name}.`);
    }
    cookie = mergeCookies(cookie, cookiesFrom(response));
    token = tokenFrom(response, text, auth?.token) ?? token;
    if (cookie.length === 0 && token === undefined) {
      return failed(
        `${signIn.method} ${signIn.path} answered HTTP ${response.status} but gave no cookie and no token that could be found, ` +
          "so there is no session to use. If the answer holds a token, say where with token in the auth: block, such as token: data.token. " +
          `Otherwise supply two sessions. ${SUPPLY}`,
      );
    }
    sessions.push({ name, cookie, ...(token === undefined ? {} : { token }), email });
  }

  return { sessions };
}
