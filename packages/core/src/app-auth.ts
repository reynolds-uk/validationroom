import { randomBytes } from "node:crypto";
import { assertLoopbackUrl } from "./loopback.js";
import type { Contract } from "./types/contract.js";

// Two made-up test users, signed in through the app's own sign-in. For an app
// with no Supabase project, this is the only way to act as a signed-in user:
// there is no database to make users in. The contract's auth: block says which
// requests to send. Each user is given an address at validationroom.test and a
// random password. The password and the session cookie stay in memory: they
// are never written to disk, a log, a report or a receipt.
//
// When the app won't give a session to a request alone (it wants an email
// confirmed, a captcha solved, or a sign-in with another company), this stops
// and says so. It never tries to get round that.

export type AuthBlock = NonNullable<Contract["auth"]>;

/** The names of the two test users an ownership rule acts as. */
export const APP_USERS = ["user_a", "user_b"] as const;

export interface AppSession {
  name: string;
  /** The Cookie header value for this user. Kept in memory only. */
  cookie: string;
  /** The made-up address, so a report can say who was made. Not secret. */
  email: string;
}

export interface AppSignInResult {
  sessions: AppSession[];
  /** Why the users couldn't be signed in. The rules that need them are then not tested. */
  problem?: string;
}

export interface AppSignInOptions {
  auth: AuthBlock;
  appUrl: string;
  /** Makes each address unique to the run. */
  runId: string;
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

/** What a refusal to sign up or sign in most likely means, in words the owner can act on. */
function explain(step: string, request: string, status: number, body: string): string {
  const text = body.slice(0, 2000).toLowerCase();
  if (/captcha|turnstile|recaptcha|hcaptcha/.test(text)) {
    return `${request} asked for a captcha, which a test can't solve. Turn it off for local runs, then verify again.`;
  }
  if (/verif|confirm/.test(text) && /e-?mail/.test(text)) {
    return (
      `${request} wants the email address confirmed before it gives a session. ` +
      "Turn email confirmation off for local runs, then verify again."
    );
  }
  return `${request} answered HTTP ${status}, so the test user couldn't ${step}.`;
}

/**
 * Signs up and signs in the two test users. Returns the sessions, or a
 * problem in plain words. It never throws for something the app did.
 */
export async function signInAppUsers(options: AppSignInOptions): Promise<AppSignInResult> {
  assertLoopbackUrl(options.appUrl, "app URL");
  const fetchImpl = options.fetchImpl ?? fetch;
  const { auth } = options;

  const signIn = parseRequest(auth.sign_in, "sign_in");
  if (typeof signIn === "string") {
    return { sessions: [], problem: signIn };
  }
  const signUp = auth.sign_up === undefined ? undefined : parseRequest(auth.sign_up, "sign_up");
  if (typeof signUp === "string") {
    return { sessions: [], problem: signUp };
  }

  const emailField = auth.fields?.email ?? "email";
  const passwordField = auth.fields?.password ?? "password";
  const origin = new URL(options.appUrl).origin;
  const sessions: AppSession[] = [];

  for (const name of APP_USERS) {
    const tag = `${options.runId}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const email = `${tag}@validationroom.test`;
    // Long, mixed and random, to pass an app's own password rules.
    const password = `Vr-${randomBytes(18).toString("base64url")}-9a`;
    const body = JSON.stringify({ ...(auth.extra ?? {}), [emailField]: email, [passwordField]: password });
    let cookie = "";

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

    if (signUp !== undefined) {
      const response = await send(signUp);
      if (typeof response === "string") {
        return { sessions: [], problem: response };
      }
      const text = await response.text();
      if (response.status >= 400) {
        return { sessions: [], problem: explain("sign up", `${signUp.method} ${signUp.path}`, response.status, text) };
      }
      cookie = cookiesFrom(response);
    }

    const response = await send(signIn);
    if (typeof response === "string") {
      return { sessions: [], problem: response };
    }
    const text = await response.text();
    if (response.status >= 400) {
      return { sessions: [], problem: explain("sign in", `${signIn.method} ${signIn.path}`, response.status, text) };
    }
    cookie = mergeCookies(cookie, cookiesFrom(response));
    if (cookie.length === 0) {
      return {
        sessions: [],
        problem:
          `${signIn.method} ${signIn.path} answered HTTP ${response.status} but set no cookie, so there is no session to use. ` +
          "Only apps that keep the session in a cookie can be signed in to for now.",
      };
    }
    sessions.push({ name, cookie, email });
  }

  return { sessions };
}
