/* global process, URL, Buffer */
// A shop's server with two ways to be wrong, for fixtures/webhook-app.test.ts:
//   ACCEPT_ANY_WEBHOOK=1   takes a payment event without checking who sent it
//   LEAK_KEY=1             sends its secret key to the browser in a script
// With neither set, every rule should hold. The key is made up by the test.

import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 3301);
const secret = process.env.WEBHOOK_SECRET ?? "";

function signedByTheSender(body, header) {
  const wanted = Buffer.from(createHmac("sha256", secret).update(body).digest("hex"));
  const given = Buffer.from(/v1=([0-9a-f]+)/.exec(String(header ?? ""))?.[1] ?? "");
  return secret !== "" && given.length === wanted.length && timingSafeEqual(given, wanted);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end('<!doctype html><h1>Shop</h1><script src="/app.js"></script>');
  }
  if (req.method === "GET" && url.pathname === "/app.js") {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(process.env.LEAK_KEY ? `const key = "${process.env.MADE_UP_KEY}";` : "const shop = true;");
  }
  if (req.method === "POST" && url.pathname === "/api/webhooks/payments") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
    }
    const trusted = process.env.ACCEPT_ANY_WEBHOOK || signedByTheSender(body, req.headers["stripe-signature"]);
    res.writeHead(trusted ? 200 : 400, { "content-type": "application/json" });
    return res.end(JSON.stringify(trusted ? { received: true } : { error: "bad signature" }));
  }
  res.writeHead(404);
  res.end();
});

server.listen(port, "127.0.0.1");
