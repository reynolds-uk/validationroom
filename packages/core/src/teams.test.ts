import { describe, expect, it, vi } from "vitest";
import { contractTables } from "./seed/index.js";
import { createRowRepair } from "./seed/repair.js";
import { memberColumn, stepsTo, teamPath } from "./teams.js";
import type { AppModel, ColumnModel, TableModel } from "./types/app-model.js";
import type { TeamIsolationRule } from "./types/contract.js";

const column = (name: string, points?: string, more: Partial<ColumnModel> = {}): ColumnModel => ({
  name,
  data_type: "uuid",
  nullable: false,
  ...(points === undefined ? {} : { foreign_key: { table: points, column: "id" } }),
  ...more,
});
const key = (name = "id", points?: string): ColumnModel => column(name, points, { is_primary_key: true });
const table = (name: string, columns: ColumnModel[]): TableModel => ({ schema: "public", name, rls_enabled: true, policies: [], columns });

const MODEL: AppModel = {
  tables: [
    table("organizations", [key()]),
    table("organization_members", [
      key("organization_id", "public.organizations"),
      column("invited_by", "auth.users"),
      key("user_id", "auth.users"),
    ]),
    table("projects", [key(), column("organization_id", "public.organizations"), column("created_by", "public.profiles")]),
    table("tasks", [key(), column("project_id", "public.projects"), column("assigned_to", "public.profiles")]),
    table("profiles", [key("id", "auth.users"), column("home_org", "public.organizations")]),
    table("posts", [key(), column("author_id", "public.profiles")]),
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};
const rule = (over: Partial<TeamIsolationRule>): TeamIsolationRule => ({
  id: "r",
  type: "team_isolation",
  table: "public.projects",
  team: "organization_id",
  members: "public.organization_members",
  operations: ["select"],
  ...over,
});
const members = { table: "public.organization_members", user: "user_id", team: "organization_id" };
const named = (name: string): TableModel => MODEL.tables.find((item) => item.name === name) as TableModel;

describe("teamPath", () => {
  it("finds the teams from a column, through a parent, and from either end", () => {
    const found = { teams: "public.organizations", members };
    expect(teamPath(rule({}), MODEL)).toEqual(found);
    expect(teamPath(rule({ table: "public.tasks", team: "project_id" }), MODEL)).toEqual(found);
    expect(teamPath(rule({ table: "public.organizations", team: "id" }), MODEL)).toEqual(found);
    expect(teamPath(rule({ table: "public.organization_members" }), MODEL)).toEqual(found);
    expect(teamPath(rule({ members: "public.profiles" }), MODEL)).toEqual({
      teams: "public.organizations",
      members: { table: "public.profiles", user: "id", team: "home_org" },
    });
  });

  it("doesn't take a row for a team's because of who made it", () => {
    expect(stepsTo(MODEL, named("posts"), "author_id", "public.organizations")).toBeUndefined();
    expect(stepsTo(MODEL, named("tasks"), "assigned_to", "public.organizations")).toBeUndefined();
    expect(stepsTo(MODEL, named("tasks"), "project_id", "public.organizations")).toBe(2);
  });

  it("says what is wrong with a rule that doesn't fit the app", () => {
    const problem = (over: Partial<TeamIsolationRule>) => JSON.stringify(teamPath(rule(over), MODEL));
    expect(problem({ table: "public.gone" })).toContain("is not in the app model");
    expect(problem({ members: "public.gone" })).toContain("lists the members");
    expect(problem({ team: "nope" })).toContain('no \\"nope\\" column');
    expect(problem({ members: "public.organizations" })).toContain("no column that points at a user");
    expect(problem({ table: "public.posts", team: "author_id" })).toContain("No foreign keys lead from");
  });

  it("reads the member and not who invited them", () => {
    expect(memberColumn(named("organization_members"), MODEL)).toBe("user_id");
    expect(memberColumn(named("organizations"), MODEL)).toBeUndefined();
  });

  it("needs rows in the members table too", () => {
    expect(contractTables({ version: "0.1", app: { name: "x" }, rules: [rule({})] })).toEqual([
      "public.organization_members",
      "public.projects",
    ]);
  });
});

describe("createRowRepair", () => {
  const seed = {
    runId: "vr_x",
    personas: [
      { name: "vr_a", tag: "A", userId: "user-a", email: "", accessToken: "", claims: {} },
      { name: "vr_b", tag: "B", userId: "user-b", email: "", accessToken: "", claims: {} },
    ],
    rows: [
      { table: "public.projects", column: "id", value: "p-b", persona: "vr_b" },
      { table: "public.organization_members", column: "organization_id", value: "org-b", persona: "vr_b" },
    ],
  };
  const repairWith = (rows: Record<string, unknown>[]) => {
    const sent: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      sent.push(`${init?.method} ${decodeURIComponent(new URL(String(url)).pathname.split("/").pop() ?? "")}${decodeURIComponent(new URL(String(url)).search)}${init?.body === undefined ? "" : ` ${String(init.body)}`}`);
      return new Response(init?.method === "GET" ? JSON.stringify(rows) : null, { status: init?.method === "GET" ? 200 : 204 });
    }) as unknown as typeof fetch;
    const repair = createRowRepair({ supabaseUrl: "http://127.0.0.1:54321", serviceKey: "k", model: MODEL, seed, fetchImpl });
    return { repair, writes: () => sent.filter((line) => !line.startsWith("GET")) };
  };

  it("removes what a probe added, and never a seeded row or one that isn't the run's", async () => {
    const theirs = { organization_id: "org-b", user_id: "user-b" };
    const joined = { organization_id: "org-b", user_id: "user-a" };
    const { repair, writes } = repairWith([theirs, joined, { organization_id: "org-z", user_id: "someone" }]);
    expect(await repair.remove("organization_members", { organization_id: "org-b" })).toBe(1);
    expect(writes()).toEqual(["DELETE organization_members?organization_id=eq.org-b&user_id=eq.user-a"]);
    expect(await repair.remove("organization_members", {})).toBe(0);
  });

  it("puts a changed row back, makes a deleted one again, and refuses any other", async () => {
    const before = { id: "p-b", organization_id: "org-b", name: "old" };
    const changed = repairWith([{ ...before, name: "new" }]);
    await changed.repair.restore("projects", { id: "p-b" }, before);
    expect(changed.writes()).toEqual(['PATCH projects?id=eq.p-b {"name":"old"}']);
    const deleted = repairWith([]);
    await deleted.repair.restore("projects", { id: "p-b" }, before);
    expect(deleted.writes()).toEqual([`POST projects ${JSON.stringify(before)}`]);
    await expect(deleted.repair.restore("projects", { id: "p-z" }, { id: "p-z" })).rejects.toThrow("didn't make");
    await expect(deleted.repair.remove("nowhere", { id: "x" })).rejects.toThrow("isn't in the app model");
  });

  it("only ever talks to this machine", () => {
    expect(() => createRowRepair({ supabaseUrl: "https://x.supabase.co", serviceKey: "k", model: MODEL, seed })).toThrow();
  });
});
