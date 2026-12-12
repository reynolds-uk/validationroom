import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import { afterEach, describe, expect, it } from "vitest";
import { inspectTls } from "./tls.js";

// Every server here listens on this machine only.
const servers: Server[] = [];
const sockets = new Set<Socket>();

afterEach(async () => {
  for (const socket of sockets) {
    socket.destroy();
  }
  sockets.clear();
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

function listen(server: Server): Promise<number> {
  servers.push(server);
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
}

async function closedPort(): Promise<number> {
  const server = createServer();
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function hasOpenssl(): boolean {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("inspectTls on this machine", () => {
  it("reports an endpoint that refuses the connection as unreachable", async () => {
    const port = await closedPort();
    const facts = await inspectTls("127.0.0.1", { port, timeoutMs: 2000 });

    expect(facts).toMatchObject({
      host: "127.0.0.1",
      port,
      reachable: false,
      pqKeyExchange: null,
      legacyAccepted: null,
    });
    expect(facts.error).toBeTruthy();
  });

  it("reports an endpoint that doesn't speak TLS as unreachable", async () => {
    const port = await listen(
      createServer((socket) => {
        socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      }),
    );
    const facts = await inspectTls("127.0.0.1", { port, timeoutMs: 2000 });

    expect(facts.reachable).toBe(false);
    expect(facts.error).toBeTruthy();
  });

  it("gives up on an endpoint that never answers", async () => {
    const port = await listen(createServer(() => undefined));
    const facts = await inspectTls("127.0.0.1", { port, timeoutMs: 200 });

    expect(facts).toMatchObject({ reachable: false, error: "No answer within 0.2s." });
  });

  it.skipIf(!hasOpenssl())(
    "reports a certificate that doesn't verify, and inspects nothing else",
    async () => {
      // A throwaway self-signed certificate, made for this test and deleted after it.
      const dir = mkdtempSync(join(tmpdir(), "vr-tls-"));
      try {
        const keyPath = join(dir, "key.pem");
        const certPath = join(dir, "cert.pem");
        execFileSync(
          "openssl",
          [
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            keyPath,
            "-out",
            certPath,
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
          ],
          { stdio: "ignore" },
        );
        const port = await listen(
          createTlsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (socket) =>
            socket.end(),
          ),
        );

        const facts = await inspectTls("localhost", {
          port,
          address: "127.0.0.1",
          timeoutMs: 2000,
        });

        expect(facts.reachable).toBe(true);
        expect(facts.error).toMatch(/^The certificate doesn't verify: /);
        expect(facts.pqKeyExchange).toBeNull();
        expect(facts.legacyAccepted).toBeNull();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
