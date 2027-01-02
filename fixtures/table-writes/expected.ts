export const A = "00000000-0000-4000-8000-00000000000a";
export const B = "00000000-0000-4000-8000-00000000000b";

const row = (table: string, column: string, value: string) => ({ table: `public.${table}`, column, value, persona: "vr_a" });
const id = (last: string): string => `10000000-0000-4000-8000-00000000000${last}`;

/** The rows schema.sql makes, as the seed step would list them. */
export const ROWS = [
  row("vw_products", "id", id("1")),
  row("vw_products_closed", "id", id("1")),
  row("vw_notes", "id", id("2")),
  row("vw_takeover", "id", id("3")),
  row("vw_messages", "id", "1"),
  row("vw_orders", "id", id("4")),
  row("vw_stamped", "id", id("5")),
  row("vw_parents", "id", id("6")),
  row("vw_no_grant", "id", id("8")),
  row("vw_trigger", "id", id("9")),
  row("vw Odd", "id", id("b")),
];

/** What each caller can do: add, change, delete. "o" open, "-" closed, "?" couldn't tell. */
export const EXPECTED: Record<string, { "a visitor": string; "another user": string }> = {
  vw_products: { "a visitor": "ooo", "another user": "ooo" },
  vw_products_closed: { "a visitor": "---", "another user": "---" },
  vw_notes: { "a visitor": "---", "another user": "---" },
  vw_takeover: { "a visitor": "---", "another user": "-o-" },
  vw_messages: { "a visitor": "o--", "another user": "o--" },
  vw_orders: { "a visitor": "o--", "another user": "---" },
  vw_stamped: { "a visitor": "---", "another user": "---" },
  vw_parents: { "a visitor": "---", "another user": "ooo" },
  vw_no_grant: { "a visitor": "---", "another user": "---" },
  vw_trigger: { "a visitor": "???", "another user": "???" },
  "vw Odd": { "a visitor": "-o-", "another user": "-o-" },
};
