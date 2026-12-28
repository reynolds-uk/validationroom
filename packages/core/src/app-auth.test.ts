import { describe, expect, it } from "vitest";
import { cookiesFrom, signInAppUsers, tokenFrom } from "./app-auth.js";

const AUTH = { sign_up: "POST /api/auth/sign-up", sign_in: "POST /api/auth/sign-in" };

interface Call {
  url: string;
  body: Record<string, unknown>;
  cookie: string | undefined;
}

function app(answer: (call: Call) => Response): { calls: Call[]; fetchImpl: typeof fetch } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: Call = {
      url: String(input),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      cookie: headers["Cookie"],
    };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function withCookie(status: number, cookies: string[], body = "{}"): Response {
  const headers = new Headers({ "content-type": "application/json" });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return new Response(body, { status, headers });
}

describe("signInAppUsers", () => {
  it("signs up and signs in two made-up users and keeps each one's cookie", async () => {
    let session = 0;
    const { calls, fetchImpl } = app((call) =>
      call.url.endsWith("/sign-up")
        ? withCookie(201, [])
        : withCookie(200, [`sid=s${(session += 1)}; Path=/; HttpOnly`, "theme=dark; Path=/"]),
    );
    const result = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "vr_ABC", fetchImpl });
    expect(result.problem).toBeUndefined();
    expect(result.sessions.map((item) => item.name)).toEqual(["user_a", "user_b"]);
    expect(result.sessions[0]?.cookie).toBe("sid=s1; theme=dark");
    expect(result.sessions[1]?.cookie).toBe("sid=s2; theme=dark");
    expect(result.sessions[0]?.email).toBe("vr-abc-user-a@validationroom.test");
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      "/api/auth/sign-up",
      "/api/auth/sign-in",
      "/api/auth/sign-up",
      "/api/auth/sign-in",
    ]);
    // Each user has its own address and a long random password, the same for sign-up and sign-in.
    expect(calls[0]?.body["email"]).not.toBe(calls[2]?.body["email"]);
    expect(calls[0]?.body["password"]).toBe(calls[1]?.body["password"]);
    expect(calls[0]?.body["password"]).not.toBe(calls[2]?.body["password"]);
    expect(String(calls[0]?.body["password"]).length).toBeGreaterThan(20);
  });

  it("uses the field names and extra fields the contract gives, and works with sign_in alone", async () => {
    const { calls, fetchImpl } = app(() => withCookie(200, ["sid=x; Path=/"]));
    const result = await signInAppUsers({
      auth: { sign_in: "POST /login", fields: { email: "username", password: "pass" }, extra: { name: "Test" } },
      appUrl: "http://localhost:3000",
      runId: "vr_1",
      fetchImpl,
    });
    expect(result.sessions).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(Object.keys(calls[0]?.body ?? {}).sort()).toEqual(["name", "pass", "username"]);
  });

  it("stops with a plain reason when the app wants the email confirmed, a captcha, or says no", async () => {
    const confirm = app((call) =>
      call.url.endsWith("/sign-up") ? withCookie(201, []) : withCookie(403, [], '{"error":"Please verify your email first"}'),
    );
    const first = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "r", fetchImpl: confirm.fetchImpl });
    expect(first.sessions).toEqual([]);
    expect(first.problem).toContain("wants the email address confirmed");

    const captcha = app(() => withCookie(400, [], '{"error":"captcha required"}'));
    const second = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "r", fetchImpl: captcha.fetchImpl });
    expect(second.problem).toContain("asked for a captcha, which a test can't solve");

    const refused = app(() => withCookie(500, [], "oops"));
    const third = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "r", fetchImpl: refused.fetchImpl });
    expect(third.problem).toBe("POST /api/auth/sign-up answered HTTP 500, so the test user couldn't sign up.");
  });

  it("says so when sign-in sets no cookie, when the app isn't running, and when a request is written wrongly", async () => {
    const none = app(() => withCookie(200, [], '{"token":"abc"}'));
    const first = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "r", fetchImpl: none.fetchImpl });
    expect(first.problem).toContain("gave no cookie and no token");

    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const second = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "r", fetchImpl: down });
    expect(second.problem).toContain("the app wasn't running");

    const third = await signInAppUsers({ auth: { sign_in: "/login" }, appUrl: "http://127.0.0.1:3000", runId: "r" });
    expect(third.problem).toBe('auth.sign_in is "/login". Write it as "POST /path".');
  });

  it("only signs in to an app on this machine", async () => {
    await expect(
      signInAppUsers({ auth: AUTH, appUrl: "https://example.com", runId: "r" }),
    ).rejects.toThrow("not loopback");
  });
});

describe("cookiesFrom", () => {
  it("keeps name=value, drops attributes and cleared cookies", () => {
    const response = withCookie(200, ["a=1; Path=/; HttpOnly", "gone=; Max-Age=0", "b=two; Secure"]);
    expect(cookiesFrom(response)).toBe("a=1; b=two");
  });
});

describe("sessions kept in a token", () => {
  const json = (body: unknown, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status: 200, headers });

  it("finds the token in the usual places, in the place named, or in a header", () => {
    const at = (body: unknown, place?: string) => tokenFrom(json(body), JSON.stringify(body), place);
    expect(at({ token: "abcdefgh1" })).toBe("abcdefgh1");
    expect(at({ data: { session: { access_token: "abcdefgh2" } } })).toBe("abcdefgh2");
    expect(at({ auth: { key: "abcdefgh3" } })).toBeUndefined();
    expect(at({ auth: { key: "abcdefgh3" }, token: "abcdefgh1" }, "auth.key")).toBe("abcdefgh3");
    expect(tokenFrom(json({}, { "set-auth-token": "abcdefgh4" }), "{}")).toBe("abcdefgh4");
    // Text that couldn't go in a header is not a token.
    expect(at({ token: "two words here" })).toBeUndefined();
    expect(at({ token: "short" })).toBeUndefined();
    expect(at({ token: "abcdefgh\nx: y" })).toBeUndefined();
  });

  it("signs in with a token when no cookie is set", async () => {
    let n = 0;
    const { fetchImpl } = app((call) => json(call.url.endsWith("/sign-in") ? { accessToken: `token-for-${(n += 1)}` } : {}));
    const result = await signInAppUsers({ auth: AUTH, appUrl: "http://127.0.0.1:3000", runId: "vr_T", fetchImpl });
    expect(result.sessions.map(({ cookie, token }) => ({ cookie, token }))).toEqual([
      { cookie: "", token: "token-for-1" },
      { cookie: "", token: "token-for-2" },
    ]);
  });
});

describe("test users the owner supplies", () => {
  const appUrl = "http://127.0.0.1:3000";

  it("signs in with the two accounts and never signs them up", async () => {
    const { calls, fetchImpl } = app((call) => withCookie(200, [`sid=${String(call.body["email"])}`]));
    const result = await signInAppUsers({
      auth: AUTH,
      appUrl,
      runId: "r",
      fetchImpl,
      supplied: [
        { email: "a@x.test", password: "pw-a" },
        { email: "b@x.test", password: "pw-b" },
      ],
    });
    expect(calls.map((call) => [new URL(call.url).pathname, call.body["password"]])).toEqual([
      ["/api/auth/sign-in", "pw-a"],
      ["/api/auth/sign-in", "pw-b"],
    ]);
    expect(result.sessions.map((session) => session.cookie)).toEqual(["sid=a@x.test", "sid=b@x.test"]);
  });

  it("uses two sessions as they are, with no auth block and no request", async () => {
    const { calls, fetchImpl } = app(() => withCookie(500, []));
    const result = await signInAppUsers({ appUrl, runId: "r", fetchImpl, supplied: [{ cookie: "sid=1" }, { token: "t2" }] });
    expect(calls).toEqual([]);
    expect(result.sessions).toEqual([
      { name: "user_a", cookie: "sid=1" },
      { name: "user_b", cookie: "", token: "t2" },
    ]);
  });

  it("refuses the same user twice, because one user can always reach their own data", async () => {
    const { calls, fetchImpl } = app(() => withCookie(200, ["sid=1"]));
    for (const supplied of [
      [{ cookie: "sid=1" }, { cookie: "sid=1" }],
      [{ email: "A@x.test", password: "p" }, { email: "a@x.test", password: "p" }],
    ] as const) {
      const result = await signInAppUsers({ auth: AUTH, appUrl, runId: "r", fetchImpl, supplied });
      expect(result.problem).toContain("are the same one");
      expect(result.sessions).toEqual([]);
    }
    expect(calls).toEqual([]);
  });

  it("says what is missing without repeating a password", async () => {
    const none = await signInAppUsers({ appUrl, runId: "r", supplied: [{ cookie: "sid=1" }, { email: "b@x.test", password: "hunter22" }] });
    expect(none.problem).toContain("doesn't say how to sign in");
    const { fetchImpl } = app(() => withCookie(401, []));
    const refused = await signInAppUsers({
      auth: AUTH, appUrl, runId: "r", fetchImpl,
      supplied: [{ email: "a@x.test", password: "hunter22" }, { email: "b@x.test", password: "hunter23" }],
    });
    expect(refused.problem).toContain("This was the account you supplied for user_a.");
    expect(refused.problem).not.toContain("hunter");
  });

  it("explains an app that refuses the address the request came from", async () => {
    const { fetchImpl } = app(() => withCookie(403, [], '{"message":"Invalid origin"}'));
    const result = await signInAppUsers({ auth: AUTH, appUrl, runId: "r", fetchImpl });
    expect(result.problem).toContain("refused a request from http://127.0.0.1:3000");
    expect(result.problem).toContain("--app-url");
  });
});
