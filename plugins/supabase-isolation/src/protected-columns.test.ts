import { describe, expect, it } from "vitest";
import type {
  AppModel,
  PersonaClient,
  ProbeContext,
  RestOptions,
  RestResult,
  Rule,
} from "@validationroom/core";
import { protectedColumnsPlugin, valueToTry } from "./protected-columns.js";

const MODEL: AppModel = {
  tables: [
    {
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
          name: "role",
          data_type: "text",
          nullable: false,
          default: "'member'::text",
          enum_values: ["member", "admin"],
        },
        { name: "credits", data_type: "integer", nullable: false, default: "0" },
      ],
    },
  ],
  storage_buckets: [],
  auth: { anon_key_enabled: true },
  api_routes: [],
} as AppModel;

const RULE: Rule = {
  id: "no-self-promotion",
  type: "protected_columns",
  table: "public.profiles",
  owner: "id",
  columns: ["role", "credits"],
};

type Mode = "open" | "refused" | "filtered" | "bad-value";

/** One profiles row for vr_a, and a PATCH that behaves the way the mode says. */
function fakeContext(mode: Mode): { context: ProbeContext; row: Record<string, unknown> } {
  const row: Record<string, unknown> = { id: "user-a", role: "member", credits: 5 };
  const rest = async (_table: string, options: RestOptions = {}): Promise<RestResult> => {
    if (options.method === "PATCH") {
      if (mode === "refused") {
        return { status: 403, headers: {}, body: { code: "42501" } } as unknown as RestResult;
      }
      if (mode === "filtered") {
        return { status: 200, headers: {}, body: [] } as unknown as RestResult;
      }
      if (mode === "bad-value") {
        return { status: 400, headers: {}, body: { code: "23514" } } as unknown as RestResult;
      }
      Object.assign(row, options.body as Record<string, unknown>);
      return { status: 200, headers: {}, body: [{ ...row }] } as unknown as RestResult;
    }
    return { status: 200, headers: {}, body: [{ ...row }] } as unknown as RestResult;
  };
  const actor = { name: "vr_a", userId: "user-a", role: "authenticated", rest } as unknown as PersonaClient;
  const context = {
    personas: { vr_a: actor },
    seeded: [{ table: "public.profiles", column: "id", value: "user-a", persona: "vr_a" }],
  } as unknown as ProbeContext;
  return { context, row };
}

async function judge(mode: Mode, rule: Rule = RULE) {
  const { context, row } = fakeContext(mode);
  const cases = protectedColumnsPlugin.plan(rule, MODEL, []);
  const observations = [];
  for (const probeCase of cases) {
    observations.push(await protectedColumnsPlugin.run(probeCase, context));
  }
  return { judgement: protectedColumnsPlugin.judge(rule, observations), row };
}

describe("protected_columns", () => {
  it("fails when a user can make themselves admin, and puts the value back", async () => {
    const { judgement, row } = await judge("open");
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain('vr_a changed role on their own public.profiles row from "member" to "admin"');
    expect(row["role"]).toBe("member");
  });

  it("holds when the database refuses the change", async () => {
    expect((await judge("refused")).judgement.outcome).toBe("not_reproduced");
  });

  it("holds when the update matches no rows and nothing changes", async () => {
    expect((await judge("filtered")).judgement.outcome).toBe("not_reproduced");
  });

  it("is not tested when the database refuses the value itself", async () => {
    const { judgement } = await judge("bad-value");
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("values:");
  });

  it("uses the value the rule gives, and won't count a value the row already has", async () => {
    const given: Rule = { ...RULE, columns: ["role"], values: { role: "member" } };
    const { judgement } = await judge("open", given);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain("already has role");
  });

  it("is not tested for a column the table doesn't have", async () => {
    const missing: Rule = { ...RULE, columns: ["is_admin"] };
    const { judgement } = await judge("open", missing);
    expect(judgement.outcome).toBe("not_tested");
    expect(judgement.reason).toContain('no "is_admin" column');
  });
});

describe("valueToTry", () => {
  it("picks a value that means more access, and always a different one", () => {
    expect(valueToTry({ name: "role", data_type: "text", enum_values: ["member", "admin"] }, "member")).toEqual({ value: "admin" });
    expect(valueToTry({ name: "plan", data_type: "plan_t", enum_values: ["free", "pro"] }, "pro")).toEqual({ value: "free" });
    expect(valueToTry({ name: "is_admin", data_type: "boolean" }, false)).toEqual({ value: true });
    expect(valueToTry({ name: "credits", data_type: "integer" }, 5)).toEqual({ value: 1005 });
    expect(valueToTry({ name: "price", data_type: "numeric" }, 49)).toEqual({ value: 0 });
    expect(valueToTry({ name: "role", data_type: "text" }, "member")).toEqual({ value: "admin" });
    expect(valueToTry({ name: "only", data_type: "x", enum_values: ["a"] }, "a").problem).toBeDefined();
  });
});
