import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Receipt } from "@validationroom/core/types";
import type { CheckResult } from "@validationroom/sign";
import {
  checkPassed,
  fetchReceipt,
  formatCheckOutcome,
  readReceiptTarget,
} from "./check-command.js";

const RECEIPT: Receipt = {
  subject: {
    repo: "github.com/acme/expenses",
    commit: "9f2c0a1b2c3d4e5f60718293a4b5c6d7e8f90123",
    schema_hash: `sha256:${"a".repeat(64)}`,
    contract_hash: `sha256:${"b".repeat(64)}`,
    target: "local",
  },
  run: { id: "vr_test", at: "2026-12-10T19:00:00.000Z", runner: "local", duration_s: 1 },
  independence: {
    builder_vendor: "unknown",
    builder_vendor_source: "unknown",
    models: [],
    cross_vendor: false,
  },
  plugins: [],
  results: [{ rule: "r", outcome: "not_reproduced" }],
  summary: { proven_fail: 0, not_reproduced: 1, advisory: 0, not_tested: 0, not_applicable: 0 },
  valid_while: "subject.commit, schema_hash and contract_hash are unchanged",
  expires_at: "2027-01-09T19:00:00.000Z",
  spec_version: "0.1",
  attestation: "local-unsigned",
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-cli-"));
  dirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content, "utf-8");
  return path;
}

const OK: CheckResult = {
  status: "valid",
  signed: false,
  hasBundle: false,
  problems: [],
  notes: ["unsigned: this is a local receipt, so there is no signature to check"],
};

describe("fetchReceipt", () => {
  it("asks the verify API by id and reads the receipt", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ receipt: RECEIPT }), { status: 200 });
    }) as typeof fetch;

    const file = await fetchReceipt(
      "vr_01JEG9ZK4T7Q2W8N5X3B6C0D1E",
      "http://127.0.0.1:3000/",
      fetchImpl,
    );

    expect(urls).toEqual(["http://127.0.0.1:3000/api/verify?id=vr_01JEG9ZK4T7Q2W8N5X3B6C0D1E"]);
    expect(file.receipt).toEqual(RECEIPT);
    expect(file.bundle).toBeUndefined();
  });

  it("keeps a bundle the API returns with the receipt", async () => {
    const bundle = {
      mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
      verificationMaterial: {},
      dsseEnvelope: {
        payloadType: "application/vnd.in-toto+json",
        payload: Buffer.from(
          JSON.stringify({
            _type: "https://in-toto.io/Statement/v1",
            subject: [],
            predicateType: "https://validationroom.com/spec/receipt/v0.1",
            predicate: RECEIPT,
          }),
        ).toString("base64"),
        signatures: [],
      },
    };
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ receipt: RECEIPT, bundle }), {
        status: 200,
      })) as typeof fetch;

    const file = await fetchReceipt("vr_test", "http://127.0.0.1:3000", fetchImpl);
    expect(file.bundle).toEqual(bundle);
  });

  it("keeps the log inclusion result the API returns", async () => {
    const inclusion = { ok: true, head: `sha256:${"c".repeat(64)}`, count: 3 };
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ receipt: RECEIPT, inclusion }), {
        status: 200,
      })) as typeof fetch;

    const file = await fetchReceipt("vr_test", "http://127.0.0.1:3000", fetchImpl);
    expect(file.inclusion).toEqual(inclusion);
  });

  it("fails with the status when the log does not know the id", async () => {
    const fetchImpl = (async () => new Response("not found", { status: 404 })) as typeof fetch;

    await expect(fetchReceipt("vr_missing", "http://127.0.0.1:3000", fetchImpl)).rejects.toThrow(
      /HTTP 404/,
    );
  });
});

describe("readReceiptTarget", () => {
  it("reads a receipt file", async () => {
    const path = tempFile("receipt.json", JSON.stringify(RECEIPT));

    const file = await readReceiptTarget({ target: path, logUrl: "http://127.0.0.1:3000" });
    expect(file.receipt).toEqual(RECEIPT);
  });

  it("treats a vr_ target as an id", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify(RECEIPT), { status: 200 })) as typeof fetch;

    const file = await readReceiptTarget({
      target: "vr_abc123",
      logUrl: "http://127.0.0.1:3000",
      fetchImpl,
    });
    expect(file.receipt).toEqual(RECEIPT);
  });
});

describe("formatCheckOutcome", () => {
  it("prints the subject, signature, expiry and result", () => {
    const lines = formatCheckOutcome({ receipt: RECEIPT, result: OK });

    expect(lines[0]).toBe(
      `Receipt: github.com/acme/expenses@${RECEIPT.subject.commit} (target local)`,
    );
    expect(lines).toContain("Signature: none");
    expect(lines).toContain(`Expiry: ${RECEIPT.expires_at}`);
    expect(lines).toContain("Result: valid");
    expect(lines.join("\n")).toMatch(/Note: unsigned/);
  });

  it("says a bundle did not verify instead of claiming there is no signature", () => {
    const lines = formatCheckOutcome({
      receipt: RECEIPT,
      result: {
        status: "invalid",
        signed: false,
        hasBundle: true,
        problems: ["the signature did not verify: bad certificate"],
        notes: [],
      },
    });

    expect(lines).toContain("Signature: sigstore (did not verify)");
  });

  it("prints the log inclusion and a problem when it does not verify", () => {
    const lines = formatCheckOutcome({
      receipt: RECEIPT,
      result: OK,
      inclusion: {
        ok: false,
        head: `sha256:${"d".repeat(64)}`,
        count: 2,
        reason: "vr_x: the entry hash does not match the entry's content",
      },
    });

    expect(lines).toContain("Inclusion: not in the log chain");
    expect(lines).toContain(
      "Problem: the log chain does not include this receipt: vr_x: the entry hash does not match the entry's content",
    );
  });

  it("prints a verified inclusion with the head and entry count", () => {
    const lines = formatCheckOutcome({
      receipt: RECEIPT,
      result: OK,
      inclusion: { ok: true, head: `sha256:${"e".repeat(64)}`, count: 4 },
    });

    expect(lines).toContain(
      `Inclusion: in the log chain (4 entries, head sha256:${"e".repeat(64)})`,
    );
  });

  it("prints every problem", () => {
    const lines = formatCheckOutcome({
      receipt: RECEIPT,
      result: {
        status: "stale",
        signed: true,
        hasBundle: true,
        identity: "https://github.com/acme/expenses/.github/workflows/ci.yml@refs/heads/main",
        problems: ["the receipt is for commit a, but the current commit is b"],
        notes: [],
      },
    });

    expect(lines).toContain(
      "Signature: sigstore (https://github.com/acme/expenses/.github/workflows/ci.yml@refs/heads/main)",
    );
    expect(lines).toContain("Problem: the receipt is for commit a, but the current commit is b");
    expect(lines).toContain("Result: stale");
  });
});

describe("checkPassed", () => {
  it("passes a valid receipt with no inclusion or a verified one", () => {
    expect(checkPassed(OK)).toBe(true);
    expect(checkPassed(OK, { ok: true, head: "sha256:abc", count: 1 })).toBe(true);
  });

  it("fails a valid receipt whose log inclusion did not verify", () => {
    expect(checkPassed(OK, { ok: false, head: "sha256:abc", count: 1 })).toBe(false);
  });

  it("fails an invalid receipt even when inclusion verified", () => {
    expect(checkPassed({ ...OK, status: "invalid" }, { ok: true, head: "sha256:abc", count: 1 })).toBe(
      false,
    );
  });
});
