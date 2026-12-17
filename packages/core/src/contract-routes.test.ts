import { describe, expect, it } from "vitest";
import { applyRouteLists, OWNER_PRIVATE_RULE_ID, routeKey } from "./contract-routes.js";
import type { Contract } from "./types/contract.js";

function contract(extra: Partial<Contract>): Contract {
  return {
    version: "0.1",
    app: { name: "x" },
    rules: [{ id: "auth", type: "route_auth", routes: ["GET /api/notes", "POST /login"] }],
    ...extra,
  } as Contract;
}

describe("applyRouteLists", () => {
  it("returns the contract as it is when there is no routes block", () => {
    const given = contract({});
    expect(applyRouteLists(given)).toBe(given);
  });

  it("takes a public route out of a route_auth rule", () => {
    const out = applyRouteLists(contract({ routes: { public: ["POST /login"] } }));
    expect(out.rules[0]).toMatchObject({ routes: ["GET /api/notes"] });
  });

  it("matches routes however the id is written", () => {
    expect(routeKey("get /api/notes/:id")).toBe(routeKey("GET /api/notes/[id]"));
    expect(routeKey("GET /api/notes/*")).toBe("GET /api/notes/*");
  });

  it("leaves a rule with no routes when every route is public", () => {
    const out = applyRouteLists(
      contract({ routes: { public: ["GET /api/notes", "POST /login"] } }),
    );
    expect(out.rules[0]).toMatchObject({ routes: [] });
  });

  it("adds a rule for a private route that no rule names, and only that one", () => {
    const out = applyRouteLists(
      contract({ routes: { private: ["GET /api/notes", "DELETE /api/notes/:id"] } }),
    );
    const added = out.rules.find((rule) => rule.id === OWNER_PRIVATE_RULE_ID);
    expect(added).toMatchObject({ type: "route_auth", routes: ["DELETE /api/notes/:id"] });
  });

  it("does not add a rule for a route listed as both", () => {
    const out = applyRouteLists(
      contract({ routes: { public: ["GET /x"], private: ["GET /x"] } }),
    );
    expect(out.rules.find((rule) => rule.id === OWNER_PRIVATE_RULE_ID)).toBeUndefined();
  });
});
