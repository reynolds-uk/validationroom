import { describe, expect, it } from "vitest";
import { askTableWrites, readWriteWay, writeWay, type WriteDb } from "./table-writes.js";

// What the SQL does on a real database is tested in fixtures/table-writes.test.ts.
// Here a stand-in answers, to check what is made of each answer.

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const ROW = "10000000-0000-4000-8000-000000000001";
const token = `x.${Buffer.from(JSON.stringify({ email: "b@example.test", app_metadata: { team: "blue" } })).toString("base64url")}.y`;
const personas = [
  { name: "vr_a", userId: A, accessToken: token },
  { name: "vr_b", userId: B, accessToken: token },
];
const seed = { rows: [{ table: "public.notes", column: "id", value: ROW, persona: "vr_a" }], skipped: [{ table: "public.odd", reason: "a check refused it" }], personas };

const column = (name: string, type: string, more: Record<string, boolean> = {}): Record<string, unknown> => ({
  name, type, fixed: false, has_default: false, nullable: true,
  anon_add: true, authenticated_add: true, anon_change: true, authenticated_change: true, ...more,
});

type Act = "insert" | "update" | "delete";
type Say = (act: Act, role: string, sql: string, values: unknown[]) => number | string;

/** Answers each try with a number of rows, or stops it with an error code. */
function database(say: Say, options: { namedAfterAdding?: number; columns?: Record<string, unknown>[] } = {}): { open: () => Promise<WriteDb>; log: string[]; claims: string[] } {
  const log: string[] = [];
  const claims: string[] = [];
  let role = "none";
  let added = false;
  const open = async (): Promise<WriteDb> => ({
    async query(sql, values = []) {
      log.push(sql);
      const rows = (found: Record<string, unknown>[]) => ({ rows: found, rowCount: found.length });
      if (sql === "begin" || sql === "rollback") {
        role = "none";
        added = false;
      } else if (sql.includes("'role', 'none'")) {
        role = "none";
      } else if (sql.includes("request.jwt.claims")) {
        claims.push(String(values[0]));
        role = String(values[1]);
      } else if (sql.includes("pg_attribute")) {
        return rows(options.columns ?? [column("id", "uuid", { has_default: true, nullable: false }), column("user_id", "uuid"), column("body", "text")]);
      } else if (sql.includes("count(*)")) {
        return rows([{ n: String(added ? (options.namedAfterAdding ?? 1) : 0) }]);
      } else if (sql.includes("::text as c0")) {
        return rows([{ c0: ROW, c1: A, c2: "hello" }]);
      }
      const act = (["insert", "update", "delete"] as const).find((item) => sql.startsWith(`${item} `));
      if (act === undefined || (role === "none" && act === "delete")) {
        return rows([]);
      }
      const answer = say(act, role, sql, values);
      if (typeof answer === "string") {
        throw Object.assign(new Error("holds a value: hello"), { code: answer });
      }
      added = act === "insert" && answer > 0;
      return { rows: [], rowCount: answer };
    },
    async end() {
      log.push("end");
    },
  });
  return { open, log, claims };
}

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
async function ask(say: Say, options?: Parameters<typeof database>[1]): Promise<Record<string, string>> {
  const entries = await askTableWrites(LOCAL, seed, ["public.notes"], database(say, options).open);
  return Object.fromEntries(entries.map((entry) => [`${entry.who}: ${entry.way.split(" table ")[0] ?? ""}`, `${entry.state}, ${entry.detail}`]));
}

describe("the words for a change", () => {
  it("can be put together and taken apart, and nothing else is one", () => {
    expect(readWriteWay(writeWay("add to", "public.my table x"))).toEqual({ write: "add to", table: "public.my table x" });
    expect(readWriteWay("table public.notes")).toBeUndefined();
    expect(readWriteWay("GET /change table x")).toBeUndefined();
  });
});

describe("askTableWrites", () => {
  it("is open only when a row was touched", async () => {
    const all = await ask(() => 1);
    expect(all["a visitor: change"]).toBe("open, changed a test row");
    expect(all["a visitor: add to"]).toBe("open, added a row");
    expect(all["another user: add to"]).toBe("open, added a row in a test user's name");
    expect(all["another user: delete from"]).toBe("open, deleted a test row");
    const none = await ask(() => 0);
    expect(Object.values(none).every((said) => said.startsWith("closed"))).toBe(true);
  });

  it("is closed when refused, and unclear for any other error, without its words", async () => {
    expect(Object.values(await ask(() => "42501"))).toEqual(Array.from({ length: 6 }, () => "closed, refused"));
    const odd = await ask(() => "P0001");
    expect(new Set(Object.values(odd))).toEqual(new Set(["unclear, the database stopped it for another reason (error P0001)"]));
  });

  it("counts being held back by another row as having been let through", async () => {
    const held = await ask((act) => (act === "insert" ? "23505" : act === "delete" ? "23503" : 0));
    expect(held["a visitor: add to"]?.startsWith("open, was let through to add")).toBe(true);
    expect(held["a visitor: delete from"]?.startsWith("open, was let through to delete")).toBe(true);
    // On a change, neither says who may.
    expect((await ask(() => "23505"))["a visitor: change"]?.startsWith("unclear")).toBe(true);
  });

  it("finds a row that can be taken over, and a stranger's row with no name on it", async () => {
    const found = await ask((act, _role, sql, values) => (act === "update" ? (values[0] === B ? 1 : "42501") : act === "insert" && !sql.includes('"user_id"') ? 1 : "42501"));
    expect(found["another user: change"]).toBe("open, took a test user's row as their own");
    expect(found["a visitor: change"]).toBe("closed, refused");
    expect(found["a visitor: add to"]).toBe("open, added a row");
    expect(found["another user: add to"]).toBe("closed, refused");
  });

  it("doesn't mind somebody adding a row of their own", async () => {
    const own = await ask((act) => (act === "insert" ? 1 : 0), { namedAfterAdding: 0 });
    expect(own["another user: add to"]).toBe("closed, could only add a row of their own");
  });

  it("is refused when no column may be changed, and never writes to one the database fills in", async () => {
    const columns = [column("id", "uuid", { anon_change: false, authenticated_change: false }), column("n", "integer", { fixed: true }), column("m", "text", { anon_change: false, authenticated_change: false })];
    const db = database(() => 1, { columns });
    const entries = await askTableWrites(LOCAL, seed, ["public.notes"], db.open);
    expect(entries.filter((entry) => entry.way.startsWith("change")).map((entry) => entry.state)).toEqual(["closed", "closed"]);
    expect(db.log.some((sql) => sql.startsWith("update"))).toBe(false);
    expect(db.log.filter((sql) => sql.startsWith("insert")).some((sql) => sql.includes('"n"'))).toBe(false);
  });

  it("undoes every try, and asks with the session's own claims", async () => {
    const db = database((act) => (act === "insert" ? 1 : "42501"));
    await askTableWrites(LOCAL, seed, ["public.notes"], db.open);
    expect(db.log.filter((sql) => sql === "begin").length).toBe(db.log.filter((sql) => sql === "rollback").length);
    expect(db.log.some((sql) => /\bcommit\b/.test(sql))).toBe(false);
    expect(db.log.at(-1)).toBe("end");
    expect(JSON.parse(db.claims.at(-1) ?? "{}")).toEqual({ email: "b@example.test", app_metadata: { team: "blue" }, sub: B, role: "authenticated" });
  });

  it("says so when there is no test row to try it on", async () => {
    const entries = await askTableWrites(LOCAL, seed, ["public.odd", "public.never"], database(() => 1).open);
    expect(entries).toHaveLength(12);
    expect(entries.every((entry) => entry.state === "unclear")).toBe(true);
    expect(entries[0]?.detail).toBe("no test row could be made: a check refused it");
  });

  it("only ever talks to a database on this machine", async () => {
    let refused = false;
    await askTableWrites("postgresql://postgres@db.example.com/postgres", seed, [], database(() => 1).open).catch(() => (refused = true));
    expect(refused).toBe(true);
  });
});
