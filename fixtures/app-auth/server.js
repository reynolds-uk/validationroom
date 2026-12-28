/* global process, URL, Buffer */
// A notes app with its own sign-in and no Supabase: accounts and a session
// cookie, kept in memory, on Node's own http module with no dependencies. It
// is the fixture for the auth: block and the ownership rule.
//
//   POST   /api/auth/sign-up   makes an account            { email, password }
//   POST   /api/auth/sign-in   sets the session cookie     { email, password }
//   POST   /api/notes          makes a note, signed in     { text }
//   GET    /api/notes/:id      reads one note
//   PATCH  /api/notes/:id      changes one note            { text }
//   DELETE /api/notes/:id      deletes one note
//
// Flaws to plant, one at a time, with an environment variable:
//   FORGET_OWNER_ON=read     any signed-in user can read any note
//   FORGET_OWNER_ON=change   any signed-in user can change any note
//   FORGET_OWNER_ON=delete   any signed-in user can delete any note
//   CONFIRM_EMAIL=1          sign-in refuses until the email is confirmed
//   SESSION_IN=token         sign-in answers with a token and sets no cookie
//   SEED_USERS=a@x:pw,b@x:pw accounts that exist already

import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 3310);
const forget = process.env.FORGET_OWNER_ON ?? "";
const confirmEmail = process.env.CONFIRM_EMAIL === "1";

const accounts = new Map(); // email -> password
const sessions = new Map(); // session id -> email
for (const pair of (process.env.SEED_USERS ?? "").split(",").filter(Boolean)) {
  const [email, password] = pair.split(":");
  accounts.set(email, password);
}
const notes = new Map(); // id -> { owner, text }
let nextId = 1;

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function userOf(req) {
  const match =
    process.env.SESSION_IN === "token"
      ? /^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? "")
      : /(?:^|;\s*)notes_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? "");
  return match === null ? undefined : sessions.get(match[1]);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  const method = req.method;

  if (method === "GET" && path === "/api/health") {
    return send(res, 200, { ok: true });
  }

  if (method === "POST" && path === "/api/auth/sign-up") {
    const body = await readJson(req);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      return send(res, 400, { error: "email and password are needed" });
    }
    accounts.set(body.email, body.password);
    return send(res, 201, { ok: true });
  }

  if (method === "POST" && path === "/api/auth/sign-in") {
    const body = await readJson(req);
    if (accounts.get(body.email) !== body.password || typeof body.password !== "string") {
      return send(res, 401, { error: "wrong email or password" });
    }
    if (confirmEmail && body.email.endsWith("@validationroom.test")) {
      return send(res, 403, { error: "Please verify your email address before signing in." });
    }
    const id = randomBytes(24).toString("base64url");
    sessions.set(id, body.email);
    if (process.env.SESSION_IN === "token") {
      return send(res, 200, { data: { session: { access_token: id } } });
    }
    return send(res, 200, { ok: true }, { "set-cookie": `notes_session=${id}; Path=/; HttpOnly; SameSite=Lax` });
  }

  if (method === "POST" && path === "/api/notes") {
    const user = userOf(req);
    if (user === undefined) {
      return send(res, 401, { error: "sign in first" });
    }
    const body = await readJson(req);
    const id = String(nextId++);
    notes.set(id, { owner: user, text: String(body.text ?? "") });
    return send(res, 201, { id, text: notes.get(id).text });
  }

  const one = path.match(/^\/api\/notes\/([^/]+)$/);
  if (one) {
    const user = userOf(req);
    if (user === undefined) {
      return send(res, 401, { error: "sign in first" });
    }
    const note = notes.get(one[1]);
    if (note === undefined) {
      return send(res, 404, { error: "no such note" });
    }
    const mine = note.owner === user;
    if (method === "GET") {
      if (!mine && forget !== "read") {
        return send(res, 404, { error: "no such note" });
      }
      return send(res, 200, { id: one[1], text: note.text });
    }
    if (method === "PATCH") {
      if (!mine && forget !== "change") {
        return send(res, 404, { error: "no such note" });
      }
      const body = await readJson(req);
      note.text = String(body.text ?? note.text);
      return send(res, 200, { id: one[1], text: mine ? note.text : "changed" });
    }
    if (method === "DELETE") {
      if (!mine && forget !== "delete") {
        return send(res, 404, { error: "no such note" });
      }
      notes.delete(one[1]);
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: "not found" });
});

server.listen(port, "127.0.0.1");
