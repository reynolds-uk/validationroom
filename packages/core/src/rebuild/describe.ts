import { stripComments } from "./split.js";

// A short, safe description of a statement for reports: what kind of statement
// it is and which table it touches. Never the statement's values, which in a
// real app's migration can be real people's data.

export interface StatementSummary {
  /** Such as "CREATE POLICY", "INSERT", "ALTER TABLE". */
  kind: string;
  /** The table it creates, changes or writes to, as schema.name, when there is one. */
  table?: string;
  /** True for statements that only add, change or remove rows. */
  data: boolean;
  /** True for transaction control (BEGIN, COMMIT and the like). */
  transaction: boolean;
}

const NAME = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*)(?:\s*\.\s*(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*))?`;

function cleanName(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parts = (raw.match(/"(?:[^"]|"")+"|[A-Za-z_][\w$]*/g) ?? []).map((part) =>
    part.startsWith('"') ? part.slice(1, -1).replace(/""/g, '"') : part.toLowerCase(),
  );
  if (parts.length === 0) {
    return undefined;
  }
  return parts.length === 1 ? `public.${parts[0]}` : parts.join(".");
}

const PATTERNS: { kind: string; pattern: RegExp; data?: boolean }[] = [
  {
    kind: "CREATE POLICY",
    pattern: new RegExp(String.raw`^create\s+policy\s+${NAME}\s+on\s+(${NAME})`, "i"),
  },
  {
    kind: "CREATE TRIGGER",
    pattern: new RegExp(
      String.raw`^create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+${NAME}[\s\S]*?\bon\s+(${NAME})`,
      "i",
    ),
  },
  {
    kind: "CREATE INDEX",
    pattern: new RegExp(
      String.raw`^create\s+(?:unique\s+)?index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:${NAME}\s+)?on\s+(?:only\s+)?(${NAME})`,
      "i",
    ),
  },
  {
    kind: "CREATE TABLE",
    pattern: new RegExp(
      String.raw`^create\s+(?:(?:global|local)\s+)?(?:(?:temporary|temp|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?(${NAME})`,
      "i",
    ),
  },
  {
    kind: "CREATE VIEW",
    pattern: new RegExp(
      String.raw`^create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:if\s+not\s+exists\s+)?(${NAME})`,
      "i",
    ),
  },
  {
    kind: "ALTER TABLE",
    pattern: new RegExp(String.raw`^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${NAME})`, "i"),
  },
  {
    kind: "DROP POLICY",
    pattern: new RegExp(String.raw`^drop\s+policy\s+(?:if\s+exists\s+)?${NAME}\s+on\s+(${NAME})`, "i"),
  },
  {
    kind: "DROP TABLE",
    pattern: new RegExp(String.raw`^drop\s+table\s+(?:if\s+exists\s+)?(${NAME})`, "i"),
  },
  {
    kind: "INSERT",
    pattern: new RegExp(String.raw`^insert\s+into\s+(${NAME})`, "i"),
    data: true,
  },
  {
    kind: "UPDATE",
    pattern: new RegExp(String.raw`^update\s+(?:only\s+)?(${NAME})`, "i"),
    data: true,
  },
  {
    kind: "DELETE",
    pattern: new RegExp(String.raw`^delete\s+from\s+(?:only\s+)?(${NAME})`, "i"),
    data: true,
  },
  { kind: "COPY", pattern: new RegExp(String.raw`^copy\s+(${NAME})`, "i"), data: true },
];

const TRANSACTION = /^(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction)\b/i;

/** What a statement is and which table it touches, without any of its values. */
export function describeStatement(sql: string): StatementSummary {
  const text = stripComments(sql).trim();
  if (TRANSACTION.test(text) && !/^begin\s+atomic\b/i.test(text)) {
    return { kind: text.split(/\s+/)[0]?.toUpperCase() ?? "BEGIN", data: false, transaction: true };
  }
  for (const { kind, pattern, data } of PATTERNS) {
    const match = pattern.exec(text);
    if (match !== null) {
      const table = cleanName(match[1]);
      return { kind, ...(table === undefined ? {} : { table }), data: data === true, transaction: false };
    }
  }
  // WITH ... INSERT/UPDATE/DELETE writes rows; a plain WITH ... SELECT reads.
  if (/^with\b/i.test(text) && /\b(insert\s+into|update|delete\s+from)\b/i.test(text)) {
    return { kind: "WITH", data: true, transaction: false };
  }
  const words = text
    .replace(/^(create|alter|drop)\s+or\s+replace\s+/i, "$1 ")
    .split(/\s+/)
    .map((word) => word.toUpperCase().replace(/[^A-Z]/g, ""));
  const kind =
    words[0] === "CREATE" || words[0] === "ALTER" || words[0] === "DROP"
      ? words.slice(0, 2).join(" ").trim()
      : (words[0] ?? "");
  return { kind: kind.length > 0 ? kind : "STATEMENT", data: false, transaction: false };
}
