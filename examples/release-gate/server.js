/* global process, URL */
// A small notes app with no framework, no database and no dependencies. It is
// the example for docs/vercel.md: a GitHub check that stops a release when a
// rule is broken. Set LEAVE_NOTES_OPEN=1 to plant the flaw and watch the
// check fail.

import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 3000);
const open = process.env.LEAVE_NOTES_OPEN === "1";

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const signedIn = (req.headers.cookie ?? "").includes("session=ok");

  if (req.method === "GET" && url.pathname === "/") {
    return send(res, 200, { name: "release-gate example" });
  }
  if (req.method === "GET" && url.pathname === "/api/health") {
    return send(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/api/notes") {
    // The check this example is about: notes are for a signed-in user.
    if (!signedIn && !open) {
      return send(res, 401, { error: "sign in first" });
    }
    return send(res, 200, [{ id: 1, text: "a made-up note" }]);
  }
  if (req.method === "POST" && url.pathname === "/api/notes") {
    if (!signedIn) {
      return send(res, 401, { error: "sign in first" });
    }
    return send(res, 201, {});
  }
  return send(res, 404, { error: "not found" });
});

server.listen(port, "127.0.0.1");
