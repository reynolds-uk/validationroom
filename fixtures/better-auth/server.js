/* global process, URL, Buffer, Headers */
// A task list that signs people in with Better Auth, the real library, with
// its accounts kept in memory. It is the fixture for drafting and testing an
// ownership rule on an app that uses it.
//
//   /api/auth/*               Better Auth's own routes, email and password
//   POST   /api/tasks         makes a task, signed in   { title, priority, done? }
//   GET    /api/tasks/:id     reads one task
//   PATCH  /api/tasks/:id     changes one task
//   DELETE /api/tasks/:id     deletes one task
//
// Plant a flaw with FORGET_OWNER_ON=read, change or delete: any signed-in user
// can then do that to any task.

import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { toNodeHandler } from "better-auth/node";

const port = Number(process.env.PORT ?? 3320);
const forget = process.env.FORGET_OWNER_ON ?? "";

const auth = betterAuth({
  baseURL: `http://127.0.0.1:${port}`,
  secret: randomBytes(32).toString("hex"),
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  emailAndPassword: { enabled: true },
  telemetry: { enabled: false },
});
const authRoutes = toNodeHandler(auth);

const tasks = new Map(); // id -> { owner, title, priority, done }

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
  } catch {
    return {};
  }
}

async function userOf(req) {
  const session = await auth.api.getSession({ headers: new Headers({ cookie: req.headers.cookie ?? "" }) });
  return session?.user.id;
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const method = req.method;

  if (method === "GET" && path === "/api/health") {
    return send(res, 200, { ok: true });
  }
  if (path.startsWith("/api/auth/")) {
    return authRoutes(req, res);
  }

  if (method === "POST" && path === "/api/tasks") {
    const user = await userOf(req);
    if (user === undefined) {
      return send(res, 401, { error: "sign in first" });
    }
    const { title, priority, done = false } = await readJson(req);
    if (typeof title !== "string" || title.length === 0) {
      return send(res, 400, { error: "title is needed" });
    }
    const id = randomBytes(8).toString("hex");
    tasks.set(id, { owner: user, title, priority, done });
    return send(res, 201, { task: { id, title, priority, done } });
  }

  const one = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (one) {
    const user = await userOf(req);
    if (user === undefined) {
      return send(res, 401, { error: "sign in first" });
    }
    const task = tasks.get(one[1]);
    const mine = task?.owner === user;
    const step = { GET: "read", PATCH: "change", DELETE: "delete" }[method ?? ""];
    if (task === undefined || (!mine && forget !== step)) {
      return send(res, 404, { error: "no such task" });
    }
    if (method === "GET") {
      return send(res, 200, { task: { id: one[1], title: task.title, priority: task.priority, done: task.done } });
    }
    if (method === "PATCH") {
      const body = await readJson(req);
      task.title = String(body.title ?? task.title);
      return send(res, 200, { ok: true });
    }
    if (method === "DELETE") {
      tasks.delete(one[1]);
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { error: "not found" });
});

server.listen(port, "127.0.0.1");
