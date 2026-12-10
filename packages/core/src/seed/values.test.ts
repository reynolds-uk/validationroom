import { describe, expect, it } from "vitest";
import type { TableModel } from "../types/app-model.js";
import { contractTables } from "./index.js";
import {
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
