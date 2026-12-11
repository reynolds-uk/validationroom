import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { publishReceipt } from "./publish-command.js";

const BUNDLE = {
  mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
  verificationMaterial: {},
  dsseEnvelope: {
    payloadType: "application/vnd.in-toto+json",
    payload: "e30=",
    signatures: [{ sig: "c2ln" }],
  },
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-publish-"));
  dirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, content, "utf-8");
  return path;
}

describe("publishReceipt", () => {
  it("posts the signed bundle to the log and returns the id", async () => {
    const path = tempFile("receipt.dsse.json", JSON.stringify(BUNDLE));
    const requests: { url: string; init: RequestInit | undefined }[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      return new Response(JSON.stringify({ id: "vr_abc" }), { status: 201 });
    }) as typeof fetch;

    const result = await publishReceipt({
      receiptPath: path,
      logUrl: "http://127.0.0.1:3000/",
      fetchImpl,
    });

    expect(result).toEqual({ id: "vr_abc" });
    expect(requests[0]?.url).toBe("http://127.0.0.1:3000/api/log");
    expect(requests[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(requests[0]?.init?.body))).toEqual(BUNDLE);
  });

  it("refuses an unsigned receipt before calling the log", async () => {
    const path = tempFile("receipt.json", JSON.stringify({ subject: {}, results: [] }));
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("", { status: 200 });
    }) as typeof fetch;

    await expect(
      publishReceipt({ receiptPath: path, logUrl: "http://127.0.0.1:3000", fetchImpl }),
    ).rejects.toThrow(/Only a signed receipt/);
    expect(called).toBe(false);
  });

  it("fails with the status when the log rejects the receipt", async () => {
    const path = tempFile("receipt.dsse.json", JSON.stringify(BUNDLE));
    const fetchImpl = (async () => new Response("forged", { status: 403 })) as typeof fetch;

    await expect(
      publishReceipt({ receiptPath: path, logUrl: "http://127.0.0.1:3000", fetchImpl }),
    ).rejects.toThrow(/HTTP 403/);
  });

  it("passes on the log's reason when it gives one", async () => {
    const path = tempFile("receipt.dsse.json", JSON.stringify(BUNDLE));
    const fetchImpl = (async () =>
      Response.json(
        { error: "The signing identity does not match the receipt's repo." },
        { status: 403 },
      )) as typeof fetch;

    await expect(
      publishReceipt({ receiptPath: path, logUrl: "http://127.0.0.1:3000", fetchImpl }),
    ).rejects.toThrow("HTTP 403: The signing identity does not match the receipt's repo.");
  });

  it("rejects a receipt file that is not JSON", async () => {
    const path = tempFile("receipt.dsse.json", "not json");

    await expect(
      publishReceipt({ receiptPath: path, logUrl: "http://127.0.0.1:3000" }),
    ).rejects.toThrow(/not valid JSON/);
  });
});
