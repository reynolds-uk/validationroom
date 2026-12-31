import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultAddress, likelyAddresses, rememberAddress } from "./app-address.js";

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-address-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
const script = (dev: string) => JSON.stringify({ scripts: { dev } });

describe("where an app answers", () => {
  it("reads the port from the script, .env, Vite's settings or the framework, in that order", () => {
    const home = { XDG_CONFIG_HOME: folder() };
    const first = (files: Record<string, string>) => defaultAddress(folder(files), home);
    expect(first({ "package.json": script("next dev -p 4000"), ".env": "PORT=5000" })).toBe("http://localhost:4000");
    expect(first({ "package.json": script("vite --port=4100") })).toBe("http://localhost:4100");
    expect(first({ "package.json": script("node server.js"), ".env": "SECRET=x\nPORT=5000\n" })).toBe("http://localhost:5000");
    expect(first({ "vite.config.ts": "export default { server: { port: 8080 } }" })).toBe("http://localhost:8080");
    expect(first({ "vite.config.ts": "export default {}" })).toBe("http://localhost:5173");
    expect(first({ "package.json": script("npm run build && node dev.mjs"), "dev.mjs": "const port = Number(process.env.PORT ?? 4173);" })).toBe("http://localhost:4173");
    expect(first({ "package.json": script("nodemon server.js"), "server.js": "app.listen(4000, ready);" })).toBe("http://localhost:4000");
    expect(first({ "package.json": JSON.stringify({ dependencies: { astro: "5" } }) })).toBe("http://localhost:4321");
    expect(first({ "package.json": script("next dev") })).toBe("http://127.0.0.1:3000");
  });

  it("tries the address that worked last time first, and never keeps one that isn't local", () => {
    const home = { XDG_CONFIG_HOME: folder() };
    const app = folder({ "vite.config.ts": "" });
    rememberAddress(app, "https://example.com", home);
    expect(likelyAddresses(app, home)).toEqual(["http://localhost:5173", "http://127.0.0.1:3000", "http://localhost:3000"]);
    rememberAddress(app, "http://localhost:5174", home);
    expect(likelyAddresses(app, home)[0]).toBe("http://localhost:5174");
    expect(likelyAddresses(folder(), home)).toEqual(["http://127.0.0.1:3000", "http://localhost:3000"]);
  });
});
