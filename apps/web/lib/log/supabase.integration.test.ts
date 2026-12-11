import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { verifyChain } from "./chain";
import { appendReceipt } from "./store";
import { createReadStore, createWriteStore, readLogEnv } from "./supabase";
import { makeBundle, makeReceipt, REPO_IDENTITY } from "./test-support";

// Runs against a local Supabase with the migration applied, with
// VR_INTEGRATION=1 and the URL and keys set. It appends real rows to the local
// log, which is append-only, so use a throwaway instance.

const env = readLogEnv();
const enabled =
  process.env["VR_INTEGRATION"] === "1" && env !== undefined && env.serviceRoleKey !== undefined;

describe.skipIf(!enabled)("the receipt log in local Supabase", () => {
  it("appends concurrently, keeps the chain and refuses changes", async () => {
    if (env === undefined || env.serviceRoleKey === undefined) {
      throw new Error("unreachable without the environment");
    }
    const write = createWriteStore(env);
    const read = createReadStore(env);
    const before = (await read.list()).length;
    const mark = Date.now().toString(36);

    const receipts = [
      makeReceipt({ id: `vr_${mark}A` }),
      makeReceipt({ id: `vr_${mark}B` }),
    ];
    // Both read the same head; the unique prev_hash makes one retry.
    await Promise.all(
      receipts.map((receipt) =>
        appendReceipt(write, receipt, { bundle: makeBundle(receipt), identity: REPO_IDENTITY }),
      ),
    );

    const entries = await read.list();
    expect(entries.length).toBe(before + 2);
    const check = verifyChain(entries);
    expect(check.ok).toBe(true);
    expect(check.head).toBe(entries.at(-1)?.entryHash);

    // An identical receipt returns its existing row rather than a second one.
    const [first] = receipts;
    const again = await appendReceipt(write, first!, {
      bundle: makeBundle(first!),
      identity: REPO_IDENTITY,
    });
    expect(again.created).toBe(false);
    expect((await read.list()).length).toBe(before + 2);

    // The head is recorded once, and asking again returns the same row.
    const head = await write.appendHead(check.head, check.count);
    expect(head.headHash).toBe(check.head);
    expect((await write.appendHead(check.head, check.count)).headHash).toBe(check.head);

    // The anon key can read the log but cannot insert into it.
    const anon = createClient(env.url, env.anonKey, { auth: { persistSession: false } });
    expect((await anon.from("receipts").select("id").limit(1)).error).toBeNull();
    const anonInsert = await anon.from("receipts").insert({
      id: "vr_anon",
      repo: "github.com/acme/expenses",
      commit: "0",
      receipt: {},
      bundle: {},
      identity: "someone",
      prev_hash: "anon",
      entry_hash: "anon",
      created_at: new Date().toISOString(),
    });
    expect(anonInsert.error).not.toBeNull();

    // Even the service role cannot rewrite history.
    const admin = createClient(env.url, env.serviceRoleKey, { auth: { persistSession: false } });
    const id = entries[0]!.id;
    const updated = await admin.from("receipts").update({ repo: "changed" }).eq("id", id);
    expect(updated.error).not.toBeNull();
    const deleted = await admin.from("receipts").delete().eq("id", id);
    expect(deleted.error).not.toBeNull();
  });
});
