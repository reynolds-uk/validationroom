import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discoverServerFunctions } from "../packages/core/src/discover/server-functions.js";
import { yamlCheckPlugin } from "../packages/core/src/plugin/checks.js";
import type { ProbeContext } from "../packages/core/src/context.js";
import type { AppModel } from "../packages/core/src/types/app-model.js";
import type { Rule } from "../packages/core/src/types/contract.js";
import { repoRoot } from "./harness.js";

// A real TanStack Start app on its dev server, with three server functions:
// one that answers anyone, one that refuses a caller with no session, and one
// that reads its input first. The check has to find each one's address on the
// running app and tell the three apart. Runs with VR_FIXTURES=1.

const enabled = process.env["VR_FIXTURES"] === "1";
const appDir = join(repoRoot, "fixtures", "tanstack", "app");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

describe.skipIf(!enabled)("server functions in a TanStack Start app", () => {
  let child: ChildProcess;
  let url: string;
  let output = "";
  let model: AppModel;
  const answers: string[] = [];

  beforeAll(async () => {
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    child = spawn(join(appDir, "node_modules", ".bin", "vite"), ["dev", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], {
      cwd: appDir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    let up = false;
    for (let attempt = 0; attempt < 90 && !up; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      try {
        up = (await fetch(`${url}/src/lib/notes.ts`, { headers: { Accept: "*/*", "Sec-Fetch-Dest": "script" } })).status === 200;
      } catch {
        up = false;
      }
    }
    if (!up) {
      throw new Error(`The TanStack fixture app didn't start.\n${output.slice(-3000)}`);
    }
    model = {
      tables: [],
      storage_buckets: [],
      auth: {},
      api_routes: [],
      server_functions: discoverServerFunctions(appDir),
    } as unknown as AppModel;
  }, 150_000);

  afterAll(() => {
    child?.kill("SIGTERM");
  });

  function context(): ProbeContext {
    const http: ProbeContext["http"] = {
      baseUrl: `${url}/`,
      as: () => http,
      request: async (input) => {
        const response = await fetch(`${url}${input.path}`, {
          method: input.method,
          ...(input.headers === undefined ? {} : { headers: input.headers }),
          redirect: "manual",
        });
        const body = await response.text();
        if (input.path.startsWith("/_serverFn/")) {
          answers.push(`${input.method ?? "GET"} ${response.status} ${body.slice(0, 160).replace(/\s+/g, " ")}`);
        }
        return { status: response.status, headers: {}, body };
      },
    };
    return { personas: {}, anon: {}, http, seeded: [] } as unknown as ProbeContext;
  }

  async function outcome(request: string) {
    const rule = { id: "fn", type: "check", as: "anon", request, fail_if: { status: "2xx" } } as Rule;
    const [probeCase] = yamlCheckPlugin.plan(rule, model, []);
    if (probeCase === undefined) {
      throw new Error("no case");
    }
    const observation = await yamlCheckPlugin.run(probeCase, context());
    const judgement = yamlCheckPlugin.judge(rule, [observation]);
    return { judgement, observation, text: `${request}: HTTP ${String(observation.status)} ${observation.error ?? ""} -> ${judgement.outcome}` };
  }

  it("discovery finds the three functions", () => {
    expect((model.server_functions ?? []).map((fn) => `${fn.method} ${fn.name}`)).toEqual([
      "GET guardedNotes",
      "GET openNotes",
      "POST saveNote",
    ]);
  });

  it("tells an open function, a guarded one and one that reads its input first apart", async () => {
    const open = await outcome("GET serverfn:openNotes");
    const guarded = await outcome("GET serverfn:guardedNotes");
    const save = await outcome("POST serverfn:saveNote");
    const summary = [open.text, guarded.text, save.text, ...answers].join("\n");
    console.log(summary);
    expect(open.judgement.outcome, `${summary}\n${output.slice(-2000)}`).toBe("proven_fail");
    expect(guarded.judgement.outcome, summary).toBe("not_reproduced");
    expect(guarded.observation.status, summary).toBe(401);
    expect(save.judgement.outcome, summary).toBe("not_tested");
  }, 60_000);
});
