import { describe, expect, it } from "vitest";
import type { TableModel } from "../types/app-model.js";
import { contractOwnerColumns, contractTables, withParentTables } from "./index.js";
import {
  otherShapes,
  SeedError,
  buildSeedRow,
  markerFor,
  orderTablesForSeeding,
  type SeedPersona,
} from "./values.js";

const persona: SeedPersona = {
  name: "vr_a",
  tag: "A",
  userId: "11111111-1111-1111-1111-111111111111",
};

const profiles: TableModel = {
  schema: "public",
  name: "profiles",
  rls_enabled: true,
  policies: [],
  columns: [
    {
      name: "id",
      data_type: "uuid",
      nullable: false,
      is_primary_key: true,
      foreign_key: { table: "auth.users", column: "id" },
    },
    { name: "display_name", data_type: "text", nullable: false },
    {
      name: "created_at",
      data_type: "timestamp with time zone",
      nullable: false,
      default: "now()",
    },
  ],
};

const expenses: TableModel = {
  schema: "public",
  name: "expenses",
  rls_enabled: true,
  policies: [],
  columns: [
    {
      name: "id",
      data_type: "uuid",
      nullable: false,
      default: "gen_random_uuid()",
      is_primary_key: true,
    },
    {
      name: "user_id",
      data_type: "uuid",
      nullable: false,
      foreign_key: { table: "public.profiles", column: "id" },
    },
    { name: "amount", data_type: "numeric(10,2)", nullable: false },
    { name: "description", data_type: "text", nullable: false },
  ],
};

describe("buildSeedRow", () => {
  it("points an auth.users foreign key at the persona", () => {
    expect(buildSeedRow(profiles, { runId: "vr_test", persona, seededIds: new Map() })).toEqual({
      id: persona.userId,
      display_name: "VR-vr_test-A",
    });
  });

  it("uses the row seeded for the same persona when a foreign key points at it", () => {
    const seededIds = new Map([["public.profiles", persona.userId]]);
    expect(buildSeedRow(expenses, { runId: "vr_test", persona, seededIds })).toEqual({
      user_id: persona.userId,
      amount: 1,
      description: "VR-vr_test-A",
    });
  });

  it("throws when a required foreign key has no seeded row", () => {
    expect(() =>
      buildSeedRow(expenses, { runId: "vr_test", persona, seededIds: new Map() }),
    ).toThrow(SeedError);
  });

  it("omits a nullable foreign key that has no seeded row", () => {
    const optional: TableModel = {
      ...expenses,
      columns: [
        {
          name: "user_id",
          data_type: "uuid",
          nullable: true,
          foreign_key: { table: "public.other", column: "id" },
        },
      ],
    };

    expect(buildSeedRow(optional, { runId: "vr_test", persona, seededIds: new Map() })).toEqual({});
  });

  it("throws on a required column type it cannot generate", () => {
    const exotic: TableModel = {
      schema: "public",
      name: "things",
      rls_enabled: true,
      policies: [],
      columns: [{ name: "shape", data_type: "geometry", nullable: false }],
    };

    expect(() => buildSeedRow(exotic, { runId: "vr_test", persona, seededIds: new Map() })).toThrow(
      /geometry/,
    );
  });
});

describe("markerFor", () => {
  it("builds a marker with the run id and persona tag", () => {
    expect(markerFor("vr_abc", persona)).toBe("VR-vr_abc-A");
  });
});

describe("orderTablesForSeeding", () => {
  it("puts referenced tables first", () => {
    expect(orderTablesForSeeding([expenses, profiles]).map((table) => table.name)).toEqual([
      "profiles",
      "expenses",
    ]);
  });

  it("throws on a foreign key cycle", () => {
    const a: TableModel = {
      schema: "public",
      name: "a",
      rls_enabled: true,
      policies: [],
      columns: [
        {
          name: "b_id",
          data_type: "uuid",
          nullable: false,
          foreign_key: { table: "public.b", column: "id" },
        },
      ],
    };
    const b: TableModel = {
      schema: "public",
      name: "b",
      rls_enabled: true,
      policies: [],
      columns: [
        {
          name: "a_id",
          data_type: "uuid",
          nullable: false,
          foreign_key: { table: "public.a", column: "id" },
        },
      ],
    };

    expect(() => orderTablesForSeeding([a, b])).toThrow(/cycle/);
  });

  it("seeds a table that points at itself, and breaks a cycle at a nullable key", () => {
    const people: TableModel = {
      schema: "public",
      name: "people",
      rls_enabled: true,
      policies: [],
      columns: [
        { name: "id", data_type: "uuid", nullable: false, is_primary_key: true },
        {
          name: "referred_by",
          data_type: "uuid",
          nullable: true,
          foreign_key: { table: "public.people", column: "id" },
        },
        {
          name: "team_id",
          data_type: "uuid",
          nullable: true,
          foreign_key: { table: "public.teams", column: "id" },
        },
      ],
    };
    const teams: TableModel = {
      schema: "public",
      name: "teams",
      rls_enabled: true,
      policies: [],
      columns: [
        { name: "id", data_type: "uuid", nullable: false, is_primary_key: true },
        {
          name: "owner_id",
          data_type: "uuid",
          nullable: false,
          foreign_key: { table: "public.people", column: "id" },
        },
      ],
    };
    expect(orderTablesForSeeding([people]).map((table) => table.name)).toEqual(["people"]);
    expect(orderTablesForSeeding([teams, people]).map((table) => table.name)).toEqual([
      "people",
      "teams",
    ]);
  });
});

describe("contractTables", () => {
  it("collects table rules once, sorted", () => {
    const tables = contractTables({
      version: "0.1",
      app: { name: "test" },
      rules: [
        {
          id: "a",
          type: "isolation",
          table: "public.expenses",
          owner: "user_id",
          operations: ["select"],
        },
        { id: "b", type: "private", tables: ["public.expenses", "public.profiles"] },
        { id: "c", type: "route_auth", routes: ["GET /api/expenses"] },
      ],
    });

    expect(tables).toEqual(["public.expenses", "public.profiles"]);
  });
});

describe("buildSeedRow for awkward columns", () => {
  // The shapes in Talent Risk's schema: enums, a non-empty uuid array and a
  // date that must fall on a Monday.
  const signals: TableModel = {
    schema: "public",
    name: "signals",
    rls_enabled: true,
    policies: [],
    columns: [
      {
        name: "id",
        data_type: "uuid",
        nullable: false,
        default: "gen_random_uuid()",
        is_primary_key: true,
      },
      {
        name: "function",
        data_type: "job_function",
        nullable: false,
        enum_values: ["engineering", "sales"],
      },
      { name: "evidence_ids", data_type: "uuid[]", nullable: false },
      { name: "tags", data_type: "text[]", nullable: false },
      { name: "week", data_type: "date", nullable: false },
    ],
  };

  it("uses the first enum label, one array element and the Monday of this week", () => {
    const row = buildSeedRow(signals, { runId: "run1", persona, seededIds: new Map() });

    expect(row["function"]).toBe("engineering");
    expect(row["evidence_ids"]).toHaveLength(1);
    expect(row["tags"]).toEqual([markerFor("run1", persona)]);
    expect(String(row["week"])).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${String(row["week"])}T00:00:00Z`).getUTCDay()).toBe(1);
  });
});

describe("startOfWeek", () => {
  it("returns the Monday of the week", async () => {
    const { startOfWeek } = await import("./values.js");
    expect(startOfWeek(new Date("2026-12-11T15:00:00Z"))).toBe("2026-12-07");
    expect(startOfWeek(new Date("2026-12-13T23:00:00Z"))).toBe("2026-12-07");
    expect(startOfWeek(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07");
  });
});

describe("buildSeedRow limits and retries", () => {
  const companies: TableModel = {
    schema: "public",
    name: "companies",
    rls_enabled: true,
    policies: [],
    columns: [
      { name: "id", data_type: "uuid", nullable: false, default: "gen_random_uuid()", is_primary_key: true },
      { name: "hq_country", data_type: "character(2)", nullable: false },
      { name: "code", data_type: "character varying(5)", nullable: false },
      { name: "number", data_type: "integer", nullable: false },
    ],
  };

  it("cuts text to the column's length limit", () => {
    const row = buildSeedRow(companies, { runId: "run1", persona, seededIds: new Map() });
    expect(row["hq_country"]).toBe("VR");
    expect(row["code"]).toBe("VR-ru");
    expect(row["number"]).toBe(1);
  });

  it("uses a random number on a retry after a uniqueness clash", () => {
    const row = buildSeedRow(companies, {
      runId: "run1",
      persona,
      seededIds: new Map(),
      vary: true,
    });
    expect(Number(row["number"])).toBeGreaterThanOrEqual(100_000);
  });
});

describe("withParentTables", () => {
  it("adds tables reached through foreign keys, nullable ones too", () => {
    const companies: TableModel = {
      schema: "public",
      name: "companies",
      rls_enabled: true,
      policies: [],
      columns: [{ name: "id", data_type: "uuid", nullable: false, is_primary_key: true }],
    };
    const follows: TableModel = {
      schema: "public",
      name: "follows",
      rls_enabled: true,
      policies: [],
      columns: [
        { name: "id", data_type: "uuid", nullable: false, is_primary_key: true },
        {
          name: "company_id",
          data_type: "uuid",
          nullable: true,
          foreign_key: { table: "public.companies", column: "id" },
        },
      ],
    };
    const model = new Map([
      ["public.companies", companies],
      ["public.follows", follows],
    ]);
    expect(withParentTables([follows], model).map((table) => table.name)).toEqual([
      "follows",
      "companies",
    ]);
  });
});

describe("owner columns named by the contract", () => {
  // The way many generated apps declare ownership: no foreign key to
  // auth.users, and a default of auth.uid() that is empty when seeding.
  const notes: TableModel = {
    schema: "public",
    name: "notes",
    rls_enabled: true,
    policies: [],
    columns: [
      { name: "id", data_type: "uuid", nullable: false, default: "gen_random_uuid()", is_primary_key: true },
      { name: "user_id", data_type: "uuid", nullable: false },
      { name: "created_by", data_type: "uuid", nullable: true, default: "auth.uid()" },
      { name: "body", data_type: "text", nullable: false },
    ],
  };

  it("get the persona's user id whatever their default or foreign key says", () => {
    const row = buildSeedRow(notes, {
      runId: "vr_test",
      persona,
      seededIds: new Map(),
      ownerColumns: new Set(["created_by"]),
    });
    expect(row["created_by"]).toBe(persona.userId);
    expect(row["user_id"]).not.toBe(persona.userId);
  });

  it("are read from isolation and protected_columns rules", () => {
    const owners = contractOwnerColumns({
      version: "0.1",
      app: { name: "notes" },
      rules: [
        { id: "a", type: "isolation", table: "public.notes", owner: "user_id", operations: ["select"] },
        { id: "b", type: "protected_columns", table: "public.profiles", owner: "id", columns: ["role"] },
        { id: "c", type: "private", tables: ["public.notes"] },
      ],
    });
    expect([...(owners.get("public.notes") ?? [])]).toEqual(["user_id"]);
    expect([...(owners.get("public.profiles") ?? [])]).toEqual(["id"]);
  });
});

describe("otherShapes", () => {
  const column = (name: string, data_type = "text") => ({ name, data_type, nullable: false });

  it("offers a slug, a phone number and more, and keeps to the length", () => {
    const slugs = otherShapes(column("slug"), "VR-vr_ab12-A");
    expect(slugs[0]).toBe("vr-vr-ab12-a");
    expect(slugs).toContain("https://example.test/vr-vr-ab12-a");
    expect(String(otherShapes(column("phone"), "VR-x-A")[0])).toMatch(/^\+447700900\d{3}$/);
    expect(otherShapes(column("currency", "character varying(3)"), "VR-vr_ab12-A")).toEqual(["GBP", "en"]);
    expect(otherShapes(column("rating", "integer"), "x")).toContain(5);
    expect(otherShapes(column("made", "timestamp with time zone"), "x")).toEqual([]);
  });
});
