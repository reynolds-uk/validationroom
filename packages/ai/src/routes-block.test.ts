import { describe, expect, it } from "vitest";
import {
  guessRoutes,
  patternRoutesNote,
  readPublicChoice,
  readUsersAnswer,
  routeList,
  routesFrom,
} from "./routes-block.js";
import type { AppModel } from "@validationroom/core";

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
    expect(patternRoutesNote(model)).toContain("Found 1 route by reading the code. There may be more.");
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
