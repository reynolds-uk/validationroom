import { readFileSync } from "node:fs";
import { isSigstoreBundle } from "@validationroom/sign";

export interface PublishOptions {
  /** A signed receipt: a Sigstore bundle. */
  receiptPath: string;
  logUrl: string;
  fetchImpl?: typeof fetch;
}

export interface PublishResult {
  id: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Posts a signed receipt to the public log. The log rejects anything without
 * a Sigstore signature, so an unsigned local receipt is refused here first.
 */
export async function publishReceipt(options: PublishOptions): Promise<PublishResult> {
  const source = readFileSync(options.receiptPath, "utf-8");
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("The receipt file is not valid JSON.");
  }
  if (!isSigstoreBundle(value)) {
    throw new Error("Only a signed receipt (a Sigstore bundle) can be published.");
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${options.logUrl.endsWith("/") ? options.logUrl.slice(0, -1) : options.logUrl}/api/log`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(value),
  });
  if (!response.ok) {
    throw new Error(`The log answered HTTP ${response.status}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const id = isRecord(body) && typeof body["id"] === "string" ? body["id"] : "unknown";
  return { id };
}
