import { describe, expect, it } from "vitest";
import {
  ownershipHint,
  guessFromMap,
  guessRoutes,
  patternRoutesNote,
  readPublicChoice,
  readUsersAnswer,
  withoutCoveredRouteRules,
  routeList,
  routesFrom,
} from "./routes-block.js";
import type { AppModel, Rule } from "@validationroom/core";

const FOUND = [
  "DELETE /api/notes/*",
  "GET /",
  "GET /api/notes",
  "GET /health",
  "POST /api/auth/login",
  "POST /api/notes",
];

describe("guessRoutes", () => {
  it("marks routes that change something, and routes under /api, as private", () => {
    const guess = guessRoutes(FOUND);
    expect(guess.private).toEqual(["DELETE /api/notes/*", "GET /api/notes", "POST /api/notes"]);
  });

  it("leaves sign-in and health routes public", () => {
    expect(guessRoutes(FOUND).public).toEqual(["GET /", "GET /health", "POST /api/auth/login"]);
  });
});

describe("readPublicChoice", () => {
  it("takes the guess on an empty answer", () => {
    expect(readPublicChoice("", FOUND, ["GET /"]).chosen).toEqual(["GET /"]);
  });
  it("reads numbers and route text, in the order of the list", () => {
    expect(readPublicChoice("4, 2", FOUND, []).chosen).toEqual(["GET /", "GET /health"]);
    expect(readPublicChoice("get /health", FOUND, []).chosen).toEqual(["GET /health"]);
  });
  it("reads all and none", () => {
    expect(readPublicChoice("all", FOUND, []).chosen).toEqual(FOUND);
    expect(readPublicChoice("none", FOUND, FOUND).chosen).toEqual([]);
  });
  it("says what it could not match", () => {
    expect(readPublicChoice("2, 99, nonsense", FOUND, [])).toEqual({
      chosen: ["GET /"],
      ignored: ["99", "nonsense"],
    });
  });
});

describe("routesFrom", () => {
  it("writes the block and one route_auth rule for the private routes", () => {
    const made = routesFrom(FOUND, ["GET /"]);
    expect(made.routes.public).toEqual(["GET /"]);
    expect(made.routes.private).toHaveLength(5);
    expect(made.rule).toMatchObject({ type: "route_auth", id: "routes-need-sign-in" });
  });
  it("writes no rule when every route is public", () => {
    expect(routesFrom(FOUND, FOUND).rule).toBeUndefined();
  });
});

describe("the scan", () => {
  const model = {
    tables: [],
    storage_buckets: [],
    auth: {},
    api_routes: [
      { path: "/b", methods: ["POST", "GET"], confidence: "pattern" },
      { path: "/a", methods: ["GET"] },
    ],
  } as unknown as AppModel;
  it("lists every method of every route, sorted", () => {
    expect(routeList(model)).toEqual(["GET /a", "GET /b", "POST /b"]);
  });
  it("says routes read by pattern may be incomplete", () => {
    expect(patternRoutesNote(model)).toContain("Found 2 routes by reading the code. There may be more.");
  });
});

describe("readUsersAnswer", () => {
  it("reads yes and no, and leaves anything else unsaid", () => {
    expect(readUsersAnswer("Yes")).toBe("many");
    expect(readUsersAnswer("more than one")).toBe("many");
    expect(readUsersAnswer("no")).toBe("one");
    expect(readUsersAnswer("just me")).toBe("one");
    expect(readUsersAnswer("")).toBeUndefined();
    expect(readUsersAnswer("not sure")).toBeUndefined();
  });
});

describe("what the AGNTI run showed", () => {
  it("guesses that a session route is public, as a sign-in route is", () => {
    const lists = guessRoutes(["GET /api/session", "POST /api/session", "GET /api/chat", "GET /api/health"]);
    expect(lists.public).toEqual(["GET /api/session", "POST /api/session", "GET /api/health"]);
    expect(lists.private).toEqual(["GET /api/chat"]);
  });

  it("counts routes found by pattern the way the list shows them", () => {
    const model = {
      tables: [],
      storage_buckets: [],
      auth: {},
      api_routes: [
        { path: "/api/chat", methods: ["GET", "POST"], file: "src/server.ts", confidence: "pattern" },
        { path: "/api/health", methods: ["GET"], file: "src/server.ts", confidence: "pattern" },
      ],
    } as unknown as AppModel;
    expect(patternRoutesNote(model)).toContain("Found 3 routes by reading the code.");
  });

  it("takes out a drafted rule whose routes the routes: block already covers", () => {
    const block = { public: ["GET /api/health"], private: ["GET /api/chat", "POST /api/chat"] };
    const rules: Rule[] = [
      { id: "chat-get", type: "route_auth", routes: ["get /api/chat"] },
      { id: "chat-post", type: "route_auth", routes: ["POST /api/chat"] },
      { id: "other", type: "route_auth", routes: ["GET /api/chat", "GET /api/not-in-the-block"] },
      { id: "routes-need-sign-in", type: "route_auth", routes: ["GET /api/chat", "POST /api/chat"] },
      { id: "mine", type: "route_auth", routes: ["GET /api/chat"] },
      { id: "keys", type: "client_secrets" },
    ];
    const kept = withoutCoveredRouteRules(rules, block, new Set(["routes-need-sign-in", "mine"]));
    expect(kept.map((rule) => rule.id)).toEqual(["other", "routes-need-sign-in", "mine", "keys"]);
  });
});

describe("ownershipHint", () => {
  it("points at a route that makes a record beside one that reads a single record", () => {
    const hint = ownershipHint(["GET /api/health", "POST /api/notes", "GET /api/notes/*", "POST /api/session"]);
    expect(hint).toContain("POST /api/notes with GET /api/notes/*");
    expect(hint).toContain("add an auth: block and an ownership rule");
  });

  it("says nothing when there is no such pair", () => {
    expect(ownershipHint(["POST /api/session", "GET /api/session", "GET /api/notes/*"])).toBeUndefined();
  });
});

describe("guessFromMap", () => {
  it("takes the owner's answers and what the app refused over the guess", () => {
    const found = ["GET /api/health", "GET /api/notes/*", "GET /api/plans", "POST /api/notes"];
    const known = { open: ["GET /api/plans"], closed: ["GET /api/health"] };
    expect(guessFromMap(["GET /api/health"], found, known)).toEqual(["GET /api/plans"]);
    expect(guessFromMap(["GET /api/health"], found, undefined)).toEqual(["GET /api/health"]);
  });
});

describe("webhooks in the routes block", () => {
  it("aren't listed as needing sign-in, and still get their own rule", () => {
    const lists = guessRoutes(["GET /api/webhooks/log", "POST /api/orders", "POST /api/webhooks/payments"]);
    expect(lists).toEqual({ public: ["POST /api/webhooks/payments"], private: ["GET /api/webhooks/log", "POST /api/orders"] });
  });
});
