import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { STRANGER_VIEW } from "./stranger-view";

const APP = fileURLToPath(new URL("../../../examples/release-gate/server.js", import.meta.url));

const running: ChildProcess[] = [];
afterEach(() => {
  running.splice(0).forEach((app) => app.kill());
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

/** What the example app answers a stranger, with its check in place or taken out. */
async function ask(open: boolean): Promise<{ status: number; body: string }> {
  const port = await freePort();
  running.push(
    spawn(process.execPath, [APP], { env: { ...process.env, PORT: String(port), LEAVE_NOTES_OPEN: open ? "1" : "" }, stdio: "ignore" }),
  );
  const [, path = ""] = STRANGER_VIEW.request.split(" ");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      return { status: response.status, body: await response.text() };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("The example app didn't start.");
}

describe("what the homepage says a stranger gets", () => {
  it("is what the example app really answers", async () => {
    expect(await ask(false)).toEqual(STRANGER_VIEW.before);
    expect(await ask(true)).toEqual(STRANGER_VIEW.after);
  }, 30_000);
});
