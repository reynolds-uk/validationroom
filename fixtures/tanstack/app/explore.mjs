// Temporary: prints what the dev server gives the browser for a server-function
// file, and what each function answers to an unsigned call.
import { spawn } from "node:child_process";
const base = "http://localhost:3210";
const dev = spawn("npx", ["vite", "dev", "--port", "3210"], { stdio: ["ignore", "pipe", "pipe"] });
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    try { await fetch(base + "/"); break; } catch {}
  }
  const page = await fetch(base + "/");
  console.log("PAGE", page.status);
  for (const path of ["/src/lib/notes.ts", "/src/lib/notes.ts?tss-serverfn-split"]) {
    const res = await fetch(base + path, { headers: { accept: "*/*", "sec-fetch-dest": "script" } });
    const text = await res.text();
    console.log("=== MODULE", path, res.status, res.headers.get("content-type"));
    console.log(text.slice(0, 6000));
    const ids = [...text.matchAll(/["'`]([A-Za-z0-9_\-+/=]{20,})["'`]/g)].map((m) => m[1]);
    console.log("CANDIDATE IDS", ids);
    for (const id of new Set(ids)) {
      try { console.log("DECODED", Buffer.from(id, "base64url").toString("utf-8").slice(0, 300)); } catch {}
      for (const method of ["GET", "POST"]) {
        for (const headers of [{}, { "x-tsr-serverfn": "true" }, { "x-tsr-serverfn": "true", authorization: "Bearer x" }]) {
          const r = await fetch(`${base}/_serverFn/${id}`, { method, headers, redirect: "manual" });
          console.log("CALL", method, JSON.stringify(headers), r.status, (await r.text()).slice(0, 200).replace(/\n/g, " "));
        }
      }
    }
  }
  const unknown = await fetch(`${base}/_serverFn/nope`, { headers: { "x-tsr-serverfn": "true" } });
  console.log("UNKNOWN", unknown.status, (await unknown.text()).slice(0, 200));
} finally {
  dev.kill("SIGTERM");
  console.log("=== VITE LOG\n" + log.slice(0, 3000));
}
process.exit(0);
