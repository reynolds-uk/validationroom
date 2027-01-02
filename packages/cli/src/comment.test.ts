import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyFields, emptyMap } from "./access-map.js";
import { commentMark, newlyApproved, prComment, runComment } from "./comment.js";

const way = (name: string, before?: string, detail = "answered with 2 items: email, id") => ({
  way: name,
  who: "a visitor",
  detail,
  ...(before === undefined ? {} : { before }),
});
const RAN = { ran: true, closed: 3, open_on_purpose: 1 };

describe("prComment", () => {
  it("leads with what opened up, says how to agree to it, and fails", () => {
    const { text, exit } = prComment({ map: { ...RAN, opened: [way("GET /api/invoices", "closed")], open_unconfirmed: [way("GET /api/new")] } });
    expect(exit).toBe(1);
    expect(text.startsWith(`${commentMark()}\n### ValidationRoom: 2 ways in opened up`)).toBe(true);
    expect(text).toContain("- `GET /api/invoices` now answers a stranger with 2 items: email, id. It was closed before.");
    expect(text).toContain("- `GET /api/new` now answers a stranger");
    expect(text).toContain("commit `validationroom.map.json`");
    const one = prComment({ map: { ...RAN, opened: [way("GET /api/a", "closed")], fix: ["These answer a request with no session: GET /api/a.", "Then check."] } }).text;
    expect(one).toContain("### ValidationRoom: 1 way in opened up\n");
    expect(one).toContain("Close it. If it's meant to be open");
    // The words for an agent come with the map, whether or not there are any rules.
    expect(one).toContain("```text\nThese answer a request with no session: GET /api/a.\nThen check.\n```");
  });

  it("fails on what was open already and nobody agreed to, and never calls that nothing", () => {
    const notes = way("GET /api/notes", "open", "answered with 1 item: id, text");
    const { text, exit } = prComment({ map: { ...RAN, open_unconfirmed: [notes], fix: ["Make each one check for a signed-in user."] } });
    expect(exit).toBe(1);
    expect(text).toContain("### ValidationRoom: 1 way in already open that nobody has agreed to\n");
    expect(text).not.toContain("nothing opened up");
    expect(text).not.toContain("now answers");
    expect(text).toContain("- `GET /api/notes` answers a stranger with 1 item: id, text.");
    expect(text).toContain("```text\nMake each one check");
    const both = prComment({ map: { ...RAN, opened: [way("GET /api/a", "closed")], open_unconfirmed: [notes] } }).text;
    expect(both).toContain("### ValidationRoom: 1 way in opened up, 1 way in already open that nobody has agreed to\n");
    // Once the owner has agreed, it's only counted.
    expect(prComment({ map: { ...RAN, open_on_purpose: 2 } }).exit).toBe(0);
  });

  it("says what people can do to a table, and when that was never asked about before", () => {
    const change = (item: string, before?: string) => way(`${item} table public.products`, before, "changed a test row");
    const opened = prComment({ map: { ...RAN, opened: [change("change", "closed"), change("delete from", "closed")] } });
    expect(opened.text).toContain("- `table public.products`: a stranger can now change and delete rows. It was closed before.");
    const first = prComment({ map: { ...RAN, open_unconfirmed: [change("change", "not asked"), change("add to", "not asked")] } });
    expect(first.exit).toBe(1);
    expect(first.text).toContain("### ValidationRoom: 2 ways to change a table that nobody has agreed to\n");
    expect(first.text).toContain("- `table public.products`: a stranger can add and change rows.\n");
    expect(first.text).not.toContain("opened up");
    expect(first.text).not.toContain("Open since before");
  });

  it("keeps a comment for each app in a repository", () => {
    expect(prComment({ app: "apps/web", map: RAN }).text).toMatch(/^<!-- validationroom apps\/web -->\n### ValidationRoom, apps\/web: nothing opened up/);
    expect(commentMark("a --> b")).toBe("<!-- validationroom a--b -->");
  });

  it("says nothing opened up only when the map ran", () => {
    expect(prComment({ map: RAN }).text).toContain("### ValidationRoom: nothing opened up");
    const off = prComment({ map: { ran: false, reason: "Nothing answers at http://127.0.0.1:3000." } });
    expect(off.text).toContain("### ValidationRoom: nothing was tested");
    expect(off.text).toContain("**The access map couldn't be checked, so this check fails.** Nothing answers");
    expect(off.text).not.toContain("tested with requests");
    expect(off.exit).toBe(2);
    // Rules that held don't make up for a map that wasn't checked.
    const rules = prComment({ map: { ran: false }, receipt: { summary: { not_reproduced: 2 }, results: [] } });
    expect(rules.text).toContain("### ValidationRoom: no rule broke, the access map wasn't checked\n");
    expect(rules.exit).toBe(2);
    // No saved map is a job that only has rules, and those decide it.
    expect(prComment({ receipt: { summary: { not_reproduced: 2 }, results: [] } }).exit).toBe(0);
  });

  it("puts what couldn't be told in the title, and names what the map had an answer for", () => {
    const { text, exit } = prComment({
      map: {
        ...RAN,
        unclear: [
          { way: "GET /api/orders", who: "a visitor", detail: "answered 500", before: "closed" },
          { way: "GET /api/new", who: "a visitor", detail: "answered 404", before: "unclear" },
        ],
      },
    });
    expect(text).toContain("### ValidationRoom: no new way in found, 2 ways in unclear\n");
    expect(text).not.toContain("nothing opened up");
    expect(text).toContain("- `GET /api/orders`, closed on the map: answered 500");
    expect(text).toMatch(/<summary>Ways in that gave no clear answer<\/summary>\n\n- `GET \/api\/new`: answered 404/);
    expect(exit).toBe(0);
  });

  it("warns, without failing, when an open route gives more than was agreed", () => {
    const map = {
      ...RAN,
      gives_more: [{ way: "GET /api/people", who: "a visitor", added: ["email", "phone"] }],
      leave_out: ["GET /api/people is open to anyone and now also gives email, phone. Leave those out."],
    };
    const { text, exit } = prComment({ map });
    expect(exit).toBe(0);
    expect(text).toContain("### ValidationRoom: 1 open route gives more than before\n");
    expect(text).toContain("- `GET /api/people` now also gives a stranger email, phone.");
    expect(text).toContain("```text\nGET /api/people is open to anyone");
    const both = prComment({ map: { ...map, opened: [way("GET /api/a", "closed")] } });
    expect(both.exit).toBe(1);
    expect(both.text).toContain("### ValidationRoom: 1 way in opened up, 1 open route gives more than before\n");
  });

  it("shows the reviewer fields the pull request itself agrees to", () => {
    const fields = (names: string[]) => ({ ...emptyFields(), "a visitor": { "GET /b": names } });
    const { text } = prComment({ map: RAN, baseFields: fields(["id"]), headFields: fields(["email", "id"]) });
    expect(text).toContain("Marked as meant to be open in this pull request.");
    expect(text).toContain("- `GET /b`, which was open already, may now also give a stranger email");
    expect(prComment({ map: RAN, baseFields: emptyFields(), headFields: fields(["id"]) }).text).not.toContain("Marked as");
  });

  it("puts what the pull request itself approves in front of the reviewer", () => {
    const base = { ...emptyMap(), "a visitor": { "GET /a": "closed", "GET /b": "open on purpose", "GET /c": "closed" } as const };
    const head = { ...emptyMap(), "a visitor": { "GET /a": "open on purpose", "GET /b": "open on purpose", "GET /c": "open", "GET /d": "open on purpose" } as const };
    expect(newlyApproved(base, head).map((item) => [item.way, item.before])).toEqual([
      ["GET /a", "closed"],
      ["GET /c", "closed"],
      ["GET /d", "new"],
    ]);
    const { text, exit } = prComment({ map: RAN, baseMap: base, headMap: head });
    expect(text).toContain("Marked as meant to be open in this pull request.");
    expect(text).toContain("- `GET /a`, for a stranger (closed before)");
    expect(exit).toBe(0);
  });

  it("shows broken rules, their fix and what wasn't tested", () => {
    const { text } = prComment({
      receipt: {
        summary: { proven_fail: 1, not_reproduced: 2, not_tested: 1 },
        results: [
          { rule: "own-notes", outcome: "proven_fail", detail: "user_b read it with GET /api/notes/{id}." },
          { rule: "hooks", outcome: "not_tested", reason: "The app wasn't running." },
        ],
      },
      report: "# Report\n\n## Explanation\n\nSummary.\n\n### Fix: own-notes\n\nCheck the owner.\n",
    });
    expect(text).toContain("### ValidationRoom: 1 rule broke");
    expect(text).toContain("Rules: 1 broke, 2 held, 1 not tested.");
    expect(text).toContain("`hooks` The app wasn't running.");
  });

  it("can't be made to mention anyone, link anywhere or break out by what an app answers", () => {
    const { text } = prComment({ map: { ...RAN, opened: [way("GET /x`y", "closed", "answered with <img src=x>, @someone, [a](https://evil.example) | b")] } });
    expect(text).not.toContain("<img");
    expect(text).not.toContain("@someone");
    expect(text).not.toContain("](https://");
    expect(text).toContain("`GET /x'y`");
  });
});

describe("validationroom comment", () => {
  it("writes the comment from the files a job leaves, and exits 1 when something opened", () => {
    const dir = mkdtempSync(join(tmpdir(), "vr-comment-"));
    try {
      writeFileSync(join(dir, "map.json"), JSON.stringify({ ...RAN, opened: [way("GET /api/a", "closed")] }));
      const lines: string[] = [];
      expect(runComment(["comment", "--out", dir, "--map", join(dir, "map.json")], (line) => lines.push(line))).toBe(1);
      expect(readFileSync(join(dir, "comment.md"), "utf-8")).toContain("GET /api/a");
      expect(runComment(["comment", "--out", dir], () => undefined)).toBe(0);
      const mapped = ["comment", "--out", dir, "--map", join(dir, "map.json")];
      for (const broken of ["", "npm error", "{}", "null"]) {
        writeFileSync(join(dir, "map.json"), broken);
        expect(runComment(mapped, () => undefined)).toBe(2);
        expect(readFileSync(join(dir, "comment.md"), "utf-8")).toContain("Its answer couldn't be read.");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
