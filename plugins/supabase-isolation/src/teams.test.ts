import { describe, expect, it, vi } from "vitest";
import type { AppModel, ColumnModel, PersonaClient, ProbeContext, RestOptions, RestResult, Rule, TableModel } from "@validationroom/core";
import { supabaseTeamsPlugin } from "./teams.js";

const column = (name: string, points?: string, more: Partial<ColumnModel> = {}): ColumnModel => ({
  name,
  data_type: "uuid",
  nullable: false,
  ...(points === undefined ? {} : { foreign_key: { table: points, column: "id" } }),
  ...more,
});
const key = (points?: string): ColumnModel => column("id", points, { is_primary_key: true, ...(points === undefined ? { default: "gen_random_uuid()" } : {}) });
const table = (name: string, columns: ColumnModel[]): TableModel => ({ schema: "public", name, rls_enabled: true, policies: [], columns });
const MODEL: AppModel = {
  tables: [
    table("teams", [key(), column("name", undefined, { data_type: "text" })]),
    table("members", [key(), column("team_id", "public.teams"), column("user_id", "auth.users"), column("role", undefined, { data_type: "text", default: "'member'" })]),
    table("notes", [key(), column("team_id", "public.teams"), column("author_id", "auth.users", { nullable: true }), column("body", undefined, { data_type: "text" })]),
    table("profiles", [key("auth.users"), column("team_id", "public.teams", { nullable: true }), column("name", undefined, { data_type: "text", nullable: true })]),
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
};
type TeamRule = Rule & { type: "team_isolation" };
const NOTES: TeamRule = {
  id: "notes-team-only",
  type: "team_isolation",
  table: "public.notes",
  team: "team_id",
  members: "public.members",
  operations: ["select", "insert", "update", "delete"],
};
const MEMBERS: TeamRule = { ...NOTES, id: "members-team-only", table: "public.members" };
const PROFILES: TeamRule = { ...MEMBERS, id: "profiles-team-only", table: "public.profiles", members: "public.profiles" };

type Row = Record<string, unknown>;
type Allowed = (who: string, method: string, row: Row, change: Row) => boolean;

/** A small database that lets each test user do what `allowed` says. */
function app(allowed: Allowed, answer?: (method: string) => RestResult | undefined) {
  const rows: Record<string, Row[]> = {
    teams: [{ id: "t-a", name: "A" }, { id: "t-b", name: "B" }],
    members: [{ id: "m-a", team_id: "t-a", user_id: "u-a", role: "member" }, { id: "m-b", team_id: "t-b", user_id: "u-b", role: "member" }],
    notes: [{ id: "n-a", team_id: "t-a", author_id: "u-a", body: "VR-A" }, { id: "n-b", team_id: "t-b", author_id: "u-b", body: "VR-B" }],
    profiles: [{ id: "u-a", team_id: "t-a", name: null }, { id: "u-b", team_id: "t-b", name: null }],
  };
  const sent: { who: string; table: string; options: RestOptions }[] = [];
  const rest = (who: string) => async (name: string, options: RestOptions = {}): Promise<RestResult> => {
    sent.push({ who, table: name, options });
    const method = options.method ?? "GET";
    const forced = who === "vr_a" ? answer?.(method) : undefined;
    if (forced !== undefined) {
      return forced;
    }
    const all = rows[name] ?? [];
    if (method === "POST") {
      const row = options.body as Row;
      if (!allowed(who, method, row, row)) {
        return { status: 403, body: { code: "42501" } };
      }
      all.push({ id: "new", ...row });
      return { status: 201, body: undefined };
    }
    const wanted = [...new URLSearchParams(options.query)].filter(([, value]) => value.startsWith("eq."));
    const hit = all.filter((row) => wanted.every(([name_, value]) => String(row[name_]) === value.slice(3)) && allowed(who, method, row, (options.body ?? {}) as Row));
    if (method === "PATCH") {
      hit.forEach((row) => Object.assign(row, options.body));
    } else if (method === "DELETE") {
      rows[name] = all.filter((row) => !hit.includes(row));
    }
    return method === "GET" ? { status: 200, body: hit.map((row) => ({ ...row })) } : { status: 204, body: undefined };
  };
  const person = (name: string, userId: string): PersonaClient => ({ name, userId, role: "authenticated", rest: rest(name), storage: {} as PersonaClient["storage"] });
  const repair = { remove: vi.fn(async () => 1), restore: vi.fn(async () => undefined) };
  const seeded = Object.entries(rows).flatMap(([name, list]) =>
    list.map((row, index) => ({ table: `public.${name}`, column: "id", value: String(row["id"]), persona: index === 0 ? "vr_a" : "vr_b" })),
  );
  const context = { personas: { vr_a: person("vr_a", "u-a"), vr_b: person("vr_b", "u-b") }, seeded, repair } as unknown as ProbeContext;
  return { context, sent, repair };
}

const teamOf: Record<string, string> = { vr_a: "t-a", vr_b: "t-b" };
const right: Allowed = (who, _method, row, change) => row["team_id"] === teamOf[who] && (change["team_id"] ?? row["team_id"]) === teamOf[who];

async function test(rule: TeamRule, context: ProbeContext) {
  const cases = supabaseTeamsPlugin.plan(rule, MODEL, []);
  const seen = [];
  for (const probeCase of cases) {
    seen.push(await supabaseTeamsPlugin.run(probeCase, context));
  }
  return { cases: cases.map((probeCase) => probeCase.id), judged: supabaseTeamsPlugin.judge(rule, seen), seen };
}

describe("team_isolation", () => {
  it("holds when each team only reaches its own rows", async () => {
    const { context, sent } = app(right);
    const { cases, judged } = await test(NOTES, context);
    expect(judged).toEqual({ outcome: "not_reproduced" });
    expect(cases).toEqual(["select", "insert", "update", "delete"].flatMap((step) => [`team:${step}:vr_a->vr_b`, `team:${step}:vr_b->vr_a`]));
    const added = sent.find((call) => call.who === "vr_a" && call.options.method === "POST");
    // The sender puts their own name on it and the other team's id, and doesn't ask for it back.
    expect(added?.options).toMatchObject({ body: { team_id: "t-b", author_id: "u-a", body: "VR-PROBE-ROW" }, prefer: "return=minimal" });
    expect((await test(MEMBERS, app(right).context)).judged.outcome).toBe("not_reproduced");
    expect((await test(PROFILES, app(right).context)).judged.outcome).toBe("not_reproduced");
  });

  it("catches each way through, and puts back what it did", async () => {
    const cases: [string, Allowed, string][] = [
      ["select", (who, method, row, change) => method === "GET" || right(who, method, row, change), "read another team's row"],
      ["insert", (who, method, row, change) => method === "POST" || right(who, method, row, change), "added a row to another team"],
      ["update", (who, method, row, change) => method === "PATCH" || right(who, method, row, change), "changed another team's row"],
      ["delete", (who, method, row, change) => method === "DELETE" || right(who, method, row, change), "deleted another team's row"],
    ];
    for (const [step, allowed, says] of cases) {
      const { context, repair } = app(allowed);
      const { judged } = await test({ ...NOTES, operations: [step] as TeamRule["operations"] }, context);
      expect(judged.outcome, step).toBe("proven_fail");
      expect(judged.detail, step).toContain(says);
      expect(repair.remove.mock.calls.length + repair.restore.mock.calls.length, step).toBe(step === "select" ? 0 : 2);
    }
  });

  it("catches someone letting themselves in, by joining or by moving", async () => {
    const joining: Allowed = (who, method, row, change) => (method === "POST" ? row["user_id"] === `u-${who.slice(-1)}` : right(who, method, row, change));
    const joined = await test(MEMBERS, app(joining).context);
    expect(joined.cases).toContain("team:move:vr_a->vr_b");
    expect(joined.judged.detail).toContain("vr_a added themselves to another team (POST /rest/v1/members, HTTP 201)");

    const own: Allowed = (who, method, row, change) => row["id"] === `u-${who.slice(-1)}` || right(who, method, row, change);
    const { context, repair } = app(own);
    const moved = await test(PROFILES, context);
    // Nobody can have a second profile, so there is no joining, only moving.
    expect(moved.cases.some((id) => id.startsWith("team:insert"))).toBe(false);
    expect(moved.judged.detail).toContain("moved themselves into another team");
    expect(repair.restore).toHaveBeenCalledWith("profiles", { id: "u-a", team_id: "t-b" }, { id: "u-a", team_id: "t-a", name: null });
  });

  it("says it couldn't tell, and not that it held", async () => {
    const shut = await test(NOTES, app(() => false).context);
    expect(shut.judged).toMatchObject({ outcome: "not_tested" });
    expect(shut.judged.reason).toContain("couldn't read their own team's row");
    const shape = await test({ ...NOTES, operations: ["insert"] }, app(right, (method) => (method === "POST" ? { status: 409, body: { code: "23505" } } : undefined)).context);
    expect(shape.judged.reason).toContain("couldn't be told either way");
    const missing = await test({ ...NOTES, members: "public.gone" }, app(right).context);
    expect(missing.judged.reason).toContain("is not in the app model");
    const teams = await test({ ...NOTES, table: "public.teams", team: "id", operations: ["insert"] }, app(right).context);
    expect(teams.judged.reason).toContain("nothing to test by adding one");
    expect(supabaseTeamsPlugin.judge(NOTES, [])).toMatchObject({ outcome: "not_tested" });
  });
});
