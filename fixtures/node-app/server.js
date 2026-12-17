/* global process, URL */
// A small notes app on Node's own http module: no framework, no database and
// no dependencies. It is the fixture for apps that ValidationRoom can't read
// routes from a framework's files. The routes are written the way a small
// hand-made server writes them, so the route reader has something to find.
//
// What each route does on purpose:
//   GET /              open to everyone (a home page)
//   GET /login         open to everyone
//   GET /api/notes     answers anyone with the notes. This is the flaw.
//   POST /api/notes    adds a note, for a signed-in visitor only
//   GET /api/secret    answers 401 unless the request carries the code
//   GET /dashboard     a page that prints the notes to anyone. A second flaw.
//   GET /account       sends a visitor who isn't signed in to /login

import { createServer } from "node:http";

const NOTE = "fixture-private-note-7731";
const port = Number(process.env.PORT ?? 3300);

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { "content-type": type, ...headers });
  res.end(body);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const signedIn = (req.headers.cookie ?? "").includes("session=ok");
  const hasCode = req.headers.authorization === "Bearer fixture-code";

  if (req.method === "GET" && url.pathname === "/") {
    return send(res, 200, "text/html", "<!doctype html><h1>Notes</h1><a href='/login'>Sign in</a>");
  }
  if (req.method === "GET" && url.pathname === "/login") {
    return send(res, 200, "text/html", "<!doctype html><h1>Sign in</h1>");
  }
  if (req.method === "GET" && url.pathname === "/api/notes") {
    return send(res, 200, "application/json", JSON.stringify([{ id: 1, text: NOTE }]));
  }
  if (req.method === "POST" && url.pathname === "/api/notes") {
    if (!signedIn) {
      return send(res, 401, "application/json", JSON.stringify({ error: "sign in first" }));
    }
    return send(res, 201, "application/json", "{}");
  }
  if (req.method === "GET" && url.pathname === "/api/secret") {
    if (!hasCode) {
      return send(res, 401, "application/json", JSON.stringify({ error: "needs the code" }));
    }
    return send(res, 200, "application/json", JSON.stringify({ secret: NOTE }));
  }
  if (req.method === "GET" && url.pathname === "/dashboard") {
    return send(res, 200, "text/html", `<!doctype html><h1>Dashboard</h1><p>${NOTE}</p>`);
  }
  if (req.method === "GET" && url.pathname === "/account") {
    if (!signedIn) {
      return send(res, 302, "text/plain", "", { location: "/login" });
    }
    return send(res, 200, "text/html", `<!doctype html><p>${NOTE}</p>`);
  }
  return send(res, 404, "text/plain", "not found");
});

server.listen(port, "127.0.0.1");
