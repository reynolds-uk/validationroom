import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ProbeContext } from "../context.js";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import {
  clientSecretsPlugin,
  isServerFile,
  projectFolder,
  scanClientSecrets,
  secretBrowserVariables,
  secretsIn,
} from "./checks-client-secrets.js";
import { restrictContext } from "./permissions.js";

// Fake keys are assembled at run time, so the repo's own secret scanning
// never sees a key-shaped string in this file.
function jwt(role: string): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  return [
    part({ alg: "HS256", typ: "JWT" }),
    part({ iss: "supabase-demo", role, exp: 1983812996 }),
    "c2lnbmF0dXJlLW5vdC1yZWFs",
  ].join(".");
}
const SERVICE_KEY = jwt("service_role");
const ANON_KEY = jwt("anon");
const STRIPE = ["sk", "live", "x".repeat(24)].join("_");
const SB_SECRET = ["sb", "secret", "y".repeat(30)].join("_");
const ANTHROPIC = ["sk", "ant", "api03", "z".repeat(30)].join("-");
const AWS = "AKIA" + "Q".repeat(16);
const PEM = "-----BEGIN " + "PRIVATE KEY-----";

const scratch = mkdtempSync(join(tmpdir(), "vr-secrets-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function app(name: string, files: Record<string, string>): string {
  const dir = join(scratch, name);
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

describe("secretsIn", () => {
  it("finds each kind of key by its shape and gives the line, never the value", () => {
    const text = [
      `const a = "${SERVICE_KEY}";`,
      `const b = "${ANON_KEY}";`,
      `const c = "${STRIPE}";`,
      `const d = "${SB_SECRET}";`,
      `const e = "${ANTHROPIC}";`,
      `const f = "${AWS}";`,
      PEM,
    ].join("\n");
    const found = secretsIn(text);
    expect(found).toEqual(
      expect.arrayContaining([
        { kind: "Supabase service-role key", line: 1 },
        { kind: "Stripe live secret key", line: 3 },
        { kind: "Supabase secret key", line: 4 },
        { kind: "Anthropic API key", line: 5 },
        { kind: "AWS access key", line: 6 },
        { kind: "private key", line: 7 },
      ]),
    );
    // The anon key is meant to be public.
    expect(found).toHaveLength(6);
    expect(JSON.stringify(found)).not.toContain(STRIPE);
  });

  it("ignores test keys and JWTs that don't decode", () => {
    expect(secretsIn(`"${["sk", "test", "x".repeat(24)].join("_")}"`)).toEqual([]);
    expect(secretsIn("eyJhbGciOiJI.eyJub3Rqc29u.c2lnbmF0dXJl")).toEqual([]);
  });
});

describe("secretBrowserVariables", () => {
  it("finds browser-prefixed variables whose names say they are secret", () => {
    const text = [
      "const url = import.meta.env.VITE_SUPABASE_URL;",
      "const key = import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY;",
      "const s = process.env.NEXT_PUBLIC_STRIPE_SECRET;",
      "const ok = process.env.SUPABASE_SERVICE_ROLE_KEY;",
    ].join("\n");
    expect(secretBrowserVariables(text)).toEqual([
      { kind: "browser variable VITE_SUPABASE_SERVICE_ROLE_KEY", line: 2 },
      { kind: "browser variable NEXT_PUBLIC_STRIPE_SECRET", line: 3 },
    ]);
  });
});

describe("isServerFile", () => {
  it("counts server folders, route handlers, config and marked files as server code", () => {
    expect(isServerFile("app/api/users/route.ts", "")).toBe(true);
    expect(isServerFile("src/server/db.ts", "")).toBe(true);
    expect(isServerFile("src/lib/auth.server.ts", "")).toBe(true);
    expect(isServerFile("next.config.mjs", "")).toBe(true);
    expect(isServerFile("middleware.ts", "")).toBe(true);
    expect(isServerFile("src/lib/actions.ts", '"use server";\nexport async function x() {}')).toBe(
      true,
    );
    expect(isServerFile("src/lib/db.ts", 'import "server-only";')).toBe(true);
    expect(isServerFile("src/lib/fns.ts", "export const f = createServerFn().handler(x)")).toBe(true);
    expect(
      isServerFile("src/routes/api/x.ts", "createFileRoute('/x')({ server: { handlers: {} } })"),
    ).toBe(true);
  });

  it("counts components and client modules as browser code", () => {
    expect(isServerFile("src/components/Pay.tsx", "export function Pay() {}")).toBe(false);
    expect(isServerFile("src/integrations/supabase/client.ts", "createClient(url, key)")).toBe(
      false,
    );
  });
});

describe("scanClientSecrets", () => {
  it("reports a key in the built bundle, one in browser code and one in server code", () => {
    const dir = app("leaky", {
      "package.json": "{}",
      "src/integrations/supabase/client.ts": `export const key = "${SERVICE_KEY}";\n`,
      "src/server/stripe.ts": `\nconst stripe = "${STRIPE}";\n`,
      "dist/assets/index-abc.js": `var a="${SERVICE_KEY}";`,
      "dist/server/entry.js": `var b="${STRIPE}";`,
      "node_modules/pkg/index.js": `var c="${STRIPE}";`,
      "supabase/functions/pay/index.ts": `const d = "${STRIPE}";`,
      ".env.local": `SUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY}`,
    });
    const scan = scanClientSecrets(dir);
    expect(scan.bundleFiles).toBe(1);
    expect(scan.sourceFiles).toBe(3);
    expect(scan.findings).toEqual([
      {
        kind: "Supabase service-role key",
        file: "dist/assets/index-abc.js",
        line: 1,
        place: "browser bundle",
      },
      { kind: "Supabase service-role key", file: "src/integrations/supabase/client.ts", line: 1, place: "browser code" },
      { kind: "Stripe live secret key", file: "src/server/stripe.ts", line: 2, place: "server code" },
    ]);
  });

  it("starts from the project folder when given its app/ folder", () => {
    const dir = app("next-app", { "package.json": "{}", "app/page.tsx": "export default 1" });
    expect(projectFolder(join(dir, "app"))).toBe(dir);
    expect(projectFolder(join(scratch, "nowhere", "deep"))).toBe(join(scratch, "nowhere", "deep"));
    expect(scanClientSecrets(join(dir, "app")).sourceFiles).toBe(2);
  });
});

describe("clientSecretsPlugin", () => {
  const rule: Rule = { id: "no-secret-keys", type: "client_secrets" };
  const model = { tables: [], storage_buckets: [], auth: {}, api_routes: [] } as unknown as AppModel;

  async function check(appDir: string | undefined) {
    const [probeCase] = clientSecretsPlugin.plan(rule, model);
    if (probeCase === undefined) throw new Error("no case");
    const context = (appDir === undefined ? {} : { files: { appDir } }) as unknown as ProbeContext;
    const observation = await clientSecretsPlugin.run(probeCase, context);
    return clientSecretsPlugin.judge(rule, [observation]);
  }

  it("fails when a secret reaches the browser, without the value", async () => {
    const dir = app("plugin-leaky", {
      "package.json": "{}",
      "src/App.tsx": "const k = import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY;",
      "src/server/admin.ts": `const k = "${SERVICE_KEY}";`,
    });
    const judgement = await check(dir);
    expect(judgement.outcome).toBe("proven_fail");
    expect(judgement.detail).toContain(
      "A secret reaches the browser: browser variable VITE_SUPABASE_SERVICE_ROLE_KEY in src/App.tsx, line 1 (browser code).",
    );
    expect(judgement.detail).toContain("The app hasn't been built here");
    expect(judgement.detail).toContain("Also in the repo, but in code that runs on the server");
    expect(judgement.detail).not.toContain(SERVICE_KEY);
  });

  it("holds when nothing is found, and says what it read", async () => {
    const dir = app("plugin-clean", {
      "package.json": "{}",
      "src/App.tsx": `const anon = "${ANON_KEY}";`,
      ".next/static/chunks/main.js": "var x=1;",
    });
    const judgement = await check(dir);
    expect(judgement).toMatchObject({
      outcome: "not_reproduced",
      detail: "No secret key found. Read 1 built browser files and 2 source files.",
    });
  });

  it("can't test without an app folder or files", async () => {
    expect((await check(undefined)).outcome).toBe("not_tested");
    const empty = app("plugin-empty", { "README.md": "" });
    expect(await check(empty)).toMatchObject({
      outcome: "not_tested",
      reason: "No source files or browser bundle were found.",
    });
  });

  it("only plans and judges client_secrets rules", () => {
    const tls: Rule = { id: "tls", type: "tls" };
    expect(clientSecretsPlugin.plan(tls, model)).toEqual([]);
    expect(clientSecretsPlugin.judge(tls, []).outcome).toBe("not_tested");
    expect(clientSecretsPlugin.judge(rule, []).outcome).toBe("not_tested");
  });

  it("gets the app folder only when it declares app-files", () => {
    const context = {
      personas: {},
      anon: { name: "anon", userId: "", role: "anon", rest: async () => ({}), storage: {} },
      http: { baseUrl: "http://127.0.0.1:3000", as: () => ({}), request: async () => ({}) },
      files: { appDir: "/app" },
    } as unknown as ProbeContext;
    expect(
      restrictContext(context, { targets: ["app-files"], needsServiceRole: false }, "vr/x").files,
    ).toEqual({ appDir: "/app" });
    expect(
      restrictContext(context, { targets: ["app-http"], needsServiceRole: false }, "vr/x").files,
    ).toBeUndefined();
  });
});
