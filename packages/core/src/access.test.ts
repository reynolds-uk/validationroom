import { describe, expect, it } from "vitest";
import { accessRoutes, askRoutes, askTables, fieldPaths, readAnswer, type Answer } from "./access.js";
import type { ProbeContext, ScopedHttpClient } from "./context.js";
import type { AppModel } from "./types/app-model.js";

const answer = (status: number, body: unknown = "", location?: string): Answer => ({
  status,
  body: typeof body === "string" ? body : JSON.stringify(body),
  location,
});
const read = (path: string, given: Answer) => readAnswer(path, given);

describe("readAnswer", () => {
  it("is closed when the visitor is refused or sent elsewhere", () => {
    expect(read("/api/notes", answer(401)).state).toBe("closed");
    expect(read("/api/notes", answer(403)).state).toBe("closed");
    expect(read("/account", answer(302, "", "/login?next=/account"))).toEqual({ state: "closed", detail: "sent to /login" });
    expect(read("/account", answer(307, "", "https://auth.example.com/start")).state).toBe("closed");
  });

  it("is closed when a 200 says no in words", () => {
    expect(read("/api/notes", answer(200, { error: "Unauthorized" })).state).toBe("closed");
    expect(read("/api/notes", answer(200, { success: false, message: "Please log in", data: null })).state).toBe("closed");
  });

  it("doesn't take data that mentions signing in for a refusal", () => {
    expect(read("/api/posts", answer(200, [{ title: "Unauthorized access is forbidden" }])).state).toBe("open");
    expect(read("/api/post", answer(200, { error: null, title: "How to log in" })).state).toBe("open");
    expect(read("/api/me", answer(200, { message: "Unauthorized use is logged", users: [{ email: "a" }] })).state).toBe("open");
  });

  it("is open when data comes back, and says what by field name only", () => {
    const given = read("/api/users", answer(200, [{ id: 1, name: "Ada", email: "ada@example.test" }, { id: 2 }]));
    expect(given).toEqual({ state: "open", detail: "answered with 2 items: email, id, name" });
    expect(read("/api/users", answer(200, { data: [{ id: 1, phone: "07700 900000" }], page: 1 })).detail).toBe(
      "answered with 1 in data: phone, id",
    );
    expect(JSON.stringify(given)).not.toContain("Ada");
  });

  it("is open when an empty list comes back: nobody was refused", () => {
    expect(read("/api/notes", answer(200, "[]"))).toEqual({ state: "open", detail: "answered with an empty list" });
    expect(read("/api/notes", answer(204)).state).toBe("open");
  });

  it("keeps a page that opens apart from data, and doesn't believe a page from an API route", () => {
    const page = "<!doctype html><html><body><div id=root></div></body></html>";
    expect(read("/dashboard", answer(200, page)).state).toBe("page");
    expect(read("/api/notes", answer(200, page)).state).toBe("unclear");
  });

  it("knows a page behind comments, and isn't slowed by an answer made of them", () => {
    expect(read("/dashboard", answer(200, "\n<!-- a --><!-- b -->\n<!DOCTYPE html><p>")).state).toBe("page");
    const started = Date.now();
    read("/dashboard", answer(200, `<!--${"--><!--".repeat(100_000)}`));
    read("/dashboard", answer(302, "", `${"/".repeat(100_000)}x`));
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("doesn't call anything closed that it couldn't tell", () => {
    for (const status of [400, 404, 405, 409, 422, 429, 500, 503]) {
      expect(read("/api/notes", answer(status)).state, String(status)).toBe("unclear");
    }
    expect(read("/api/notes/*", answer(404)).detail).toContain("never asked who was calling");
  });
});

function client(answers: Record<string, Answer | Error>, asked: string[] = []): ScopedHttpClient {
  const made: ScopedHttpClient = {
    baseUrl: "http://127.0.0.1:3000/",
    as: () => made,
    request: async (input) => {
      asked.push(`${input.method ?? "GET"} ${input.path}`);
      const given = answers[input.path] ?? answer(404);
      if (given instanceof Error) {
        throw given;
      }
      return {
        status: given.status,
        body: given.body,
        headers: given.location === undefined ? {} : { location: given.location },
      };
    },
  };
  return made;
}

describe("askRoutes", () => {
  it("asks for each path once, with a made-up id for a variable part, and only with GET", async () => {
    const asked: string[] = [];
    const entries = await askRoutes(client({ "/api/notes/validationroom": answer(401) }, asked), ["/api/notes/*", "/"]);
    expect(asked.sort()).toEqual(["GET /", "GET /api/notes/validationroom"]);
    expect(entries.find((entry) => entry.way === "GET /api/notes/*")?.state).toBe("closed");
  });

  it("follows a redirect only to another spelling of the same address", async () => {
    const asked: string[] = [];
    const [entry] = await askRoutes(
      client({ "/docs": answer(308, "", "/docs/"), "/docs/": answer(200, [{ id: 1 }]) }, asked),
      ["/docs"],
    );
    expect(entry?.state).toBe("open");
    expect(asked).toEqual(["GET /docs", "GET /docs/"]);
  });

  it("says when there was no answer, and never calls that closed", async () => {
    const [entry] = await askRoutes(client({ "/api/slow": new Error("The operation was aborted due to timeout") }), ["/api/slow"]);
    expect(entry).toMatchObject({ state: "unclear", detail: "took too long" });
  });
});

describe("fieldPaths", () => {
  it("names every field, inside lists and other records too, once each and sorted", () => {
    expect(fieldPaths([{ id: 1, owner: { email: "a@example.test" } }, { id: 2, tags: ["x"], items: [{ sku: "1" }] }])).toEqual([
      "id",
      "items",
      "items.sku",
      "owner",
      "owner.email",
      "tags",
    ]);
    expect(fieldPaths({ data: [{ id: 1 }], page: 1 })).toEqual(["data", "data.id", "page"]);
    expect([fieldPaths([]), fieldPaths("text"), fieldPaths(null), fieldPaths(undefined)]).toEqual([[], [], [], []]);
  });

  it("never takes a key that is data for a field name", () => {
    const people = { ada: { email: "a" }, tom: { email: "b" }, eve: { email: "c" } };
    expect(fieldPaths(people)).toEqual(["*", "*.email"]);
    expect(fieldPaths({ "ada@example.test": 1, "2026-12-30": 2, order_10045: 3, id: 4 })).toEqual(["*", "id"]);
  });

  it("gives up on an answer with too many fields, and isn't lost in a deep one", () => {
    expect(fieldPaths(Object.fromEntries(Array.from({ length: 400 }, (_, index) => [`f${index}`, 1])))).toEqual([]);
    let deep: unknown = 1;
    for (let level = 0; level < 5000; level += 1) {
      deep = { a: deep };
    }
    expect(fieldPaths(deep).length).toBeLessThan(20);
  });

  it("comes with a route that answered, and not with one that refused", async () => {
    const entries = await askRoutes(
      client({ "/api/people": answer(200, [{ id: 1, name: "Ada" }]), "/api/notes": answer(401, { error: "no" }) }),
      ["/api/people", "/api/notes"],
    );
    expect(entries.map(({ way, fields }) => [way, fields])).toEqual([
      ["GET /api/notes", undefined],
      ["GET /api/people", ["id", "name"]],
    ]);
  });

  it("doesn't list the fields of an OpenAPI document, which change with every new route", async () => {
    const document = { openapi: "3.1.0", info: { title: "Notes" }, paths: { "/notes": { get: {} } } };
    const entries = await askRoutes(
      client({ "/openapi.json": answer(200, document), "/api/trips": answer(200, { paths: ["a"], id: 1 }) }),
      ["/openapi.json", "/api/trips"],
    );
    expect(entries.map(({ way, fields }) => [way, fields])).toEqual([
      ["GET /api/trips", ["id", "paths"]],
      ["GET /openapi.json", undefined],
    ]);
  });
});

describe("accessRoutes", () => {
  it("leaves out what would do something when asked for", () => {
    const model = {
      api_routes: [
        { path: "/api/notes", methods: ["GET", "POST"], file: "a" },
        { path: "/api/cron/tidy", methods: ["GET"], file: "b" },
        { path: "/api/notes/*", methods: ["DELETE", "OPTIONS"], file: "c" },
      ],
    } as unknown as AppModel;
    expect(accessRoutes(model, ["/", "/logout"])).toEqual({
      ask: ["/", "/api/notes"],
      leave: ["DELETE /api/notes/*", "GET /api/cron/tidy", "GET /logout", "POST /api/notes"],
    });
  });
});

describe("askTables", () => {
  const seed = {
    rows: [{ table: "public.notes", column: "text", value: "VR-run-A", persona: "vr_a" }],
    skipped: [{ table: "public.odd", reason: "a check refused it" }],
  };
  const context = (anon: unknown, other: unknown): ProbeContext =>
    ({
      anon: { rest: async () => ({ status: 200, body: anon }) },
      personas: { vr_b: { rest: async () => ({ status: 200, body: other }) } },
    }) as unknown as ProbeContext;

  it("is open to whoever is given a test user's row", async () => {
    const entries = await askTables(context([], [{ id: 1, text: "VR-run-A" }]), seed, ["public.notes"]);
    expect(entries.map(({ who, state }) => [who, state])).toEqual([
      ["a visitor", "closed"],
      ["another user", "open"],
    ]);
  });

  it("says so when no test row could be made, and never calls that closed", async () => {
    const entries = await askTables(context([], []), seed, ["public.odd"]);
    expect(entries.every((entry) => entry.state === "unclear")).toBe(true);
    expect(entries[0]?.detail).toContain("a check refused it");
  });
});
