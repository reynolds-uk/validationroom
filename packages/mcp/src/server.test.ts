import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "./server.js";
import type { McpQuestion, McpWorkspace } from "./workspace.js";

interface Connected {
  client: Client;
  close: () => Promise<void>;
}

interface ToolText {
  text: string;
  isError: boolean;
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

async function connect(workspace: McpWorkspace, cwd?: string): Promise<Connected> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(workspace, cwd === undefined ? {} : { cwd });
  await server.connect(serverTransport);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientTransport);
  const close = async (): Promise<void> => {
    await client.close();
    await server.close();
  };
  cleanups.push(close);
  return { client, close };
}

function textOf(result: { content?: unknown; isError?: boolean }): ToolText {
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((item) => {
      if (typeof item !== "object" || item === null) {
        return "";
      }
      const record = item as Record<string, unknown>;
      return record["type"] === "text" ? String(record["text"] ?? "") : "";
    })
    .join("\n");
  return { text, isError: result.isError === true };
}

function fakeWorkspace(overrides: Partial<McpWorkspace> = {}): McpWorkspace {
  return {
    folder: (appDir) => appDir ?? "/projects/server-folder",
    init: async () => {},
    verify: async () => ({ exitCode: 0, output: [] }),
    doctor: async () => ({ exitCode: 0, output: [] }),
    ...overrides,
  };
}

const FIRST: McpQuestion = {
  id: "q_profiles_keep",
  question: "Keep the isolation rule on public.profiles?",
  options: ["yes", "no"],
  default: "no",
  kind: "keep",
};

const SECOND: McpQuestion = {
  id: "q_expenses_owner",
  question: "Which column links an expense to its owner?",
  options: ["user_id", "id"],
  default: "user_id",
  kind: "field",
  field: "owner",
};

/** A client whose person fills in forms: `fill` gets the form and returns the ticks, or undefined to close it. */
async function connectWithForms(
  workspace: McpWorkspace,
  fill: (titles: string[]) => Record<string, boolean> | undefined,
): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(workspace);
  await server.connect(serverTransport);
  const client = new Client({ name: "form-client", version: "0.0.0" }, { capabilities: { elicitation: {} } });
  client.setRequestHandler(ElicitRequestSchema, async (request) => {
    const params = request.params as { requestedSchema?: { properties?: Record<string, { title?: string }> } };
    const titles = Object.values(params.requestedSchema?.properties ?? {}).map((field) => field.title ?? "");
    const content = fill(titles);
    return content === undefined ? { action: "decline" as const } : { action: "accept" as const, content };
  });
  await client.connect(clientTransport);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

describe("asking the person, not the agent", () => {
  const mapping: Partial<McpWorkspace> = {
    map: async (_options, askPerson) => {
      const given = await askPerson?.("Which are meant to be open?", [
        { id: "health", title: "GET /api/health", default: false },
        { id: "notes", title: "GET /api/notes", detail: "answered with id", default: false },
      ]);
      return { exitCode: 1, output: [askPerson === undefined ? "no form" : JSON.stringify(given ?? "closed the form")] };
    },
  };

  it("puts the map's question to the person in a form, and gives the tool their ticks", async () => {
    const seen: string[][] = [];
    const client = await connectWithForms(fakeWorkspace(mapping), (titles) => {
      seen.push(titles);
      return { q1: true, q2: false };
    });
    const result = textOf(await client.callTool({ name: "vr_map", arguments: {} }));
    expect(seen).toEqual([["GET /api/health", "GET /api/notes"]]);
    expect(result).toEqual({ text: '{"health":true,"notes":false}', isError: false });
  });

  it("takes a closed form as no answer, and has no form when the client can't show one", async () => {
    const closed = await connectWithForms(fakeWorkspace(mapping), () => undefined);
    expect(textOf(await closed.callTool({ name: "vr_map", arguments: {} })).text).toContain("closed the form");
    const { client } = await connect(fakeWorkspace(mapping));
    expect(textOf(await client.callTool({ name: "vr_map", arguments: {} })).text).toBe("no form");
  });

  it("gives the agent what it needs to suggest rules, then puts them to the person", async () => {
    const got: unknown[][] = [];
    const { client } = await connect(
      fakeWorkspace({
        rulesBrief: async (options) => `the shape, for ${options.purpose ?? "nobody"}`,
        propose: async (_options, rules, ask, log) => {
          got.push(rules);
          log(`answered ${await ask(FIRST)}`);
        },
      }),
    );
    const brief = textOf(await client.callTool({ name: "vr_propose_rules", arguments: { purpose: "notes" } }));
    expect(brief.text).toBe("the shape, for notes");
    const asked = textOf(await client.callTool({ name: "vr_propose_rules", arguments: { rules: [{ id: "a", type: "private" }] } }));
    expect(asked.text).toContain(FIRST.question);
    expect(asked.text).toContain("Do not answer for them.");
    const done = textOf(await client.callTool({ name: "vr_answer_question", arguments: { question_id: FIRST.id, answer: "no" } }));
    expect(done.text).toContain("answered no");
    expect(got).toEqual([[{ id: "a", type: "private" }]]);
  });
});

describe("MCP server tools", () => {
  it("lists the tools every workspace has", async () => {
    const { client } = await connect(fakeWorkspace());
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
      "vr_answer_question",
      "vr_doctor",
      "vr_get_fix_prompts",
      "vr_get_report",
      "vr_init",
      "vr_verify",
    ]);
  });

  it("offers vr_start when the workspace can start a local copy, and reports a failure as an error", async () => {
    const seen: (string | undefined)[] = [];
    const { client } = await connect(
      fakeWorkspace({
        start: async (options) => {
          seen.push(options.appDir);
          return { exitCode: 1, output: ["Docker isn't running."] };
        },
      }),
    );
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toContain("vr_start");
    const result = textOf(
      await client.callTool({ name: "vr_start", arguments: { app_dir: "/projects/dashboard" } }),
    );
    expect(seen).toEqual(["/projects/dashboard"]);
    expect(result).toEqual({ text: "Docker isn't running.", isError: true });

    const { client: throwing } = await connect(
      fakeWorkspace({
        start: async () => {
          throw new Error("boom");
        },
      }),
    );
    const failed = textOf(await throwing.callTool({ name: "vr_start", arguments: {} }));
    expect(failed).toEqual({ text: "vr_start failed in /projects/server-folder: boom", isError: true });
  });

  it("says what it's for in the tools an agent calls first, and names the default folder", async () => {
    const { client } = await connect(fakeWorkspace());
    const tools = (await client.listTools()).tools;
    for (const name of ["vr_doctor", "vr_init", "vr_verify"]) {
      const tool = tools.find((candidate) => candidate.name === name);
      expect(tool?.description, name).toContain("any web app that runs on this machine");
      expect(tool?.description, name).toContain("An app with no Supabase is not a reason to stop");
      expect(JSON.stringify(tool?.inputSchema), name).toContain("/projects/server-folder");
    }
    expect(client.getInstructions()).toContain("Call vr_doctor first");
  });

  it("runs doctor for the folder it's given", async () => {
    const seen: (string | undefined)[] = [];
    const { client } = await connect(
      fakeWorkspace({
        doctor: async (options) => {
          seen.push(options.appDir);
          return { exitCode: 1, output: ["ValidationRoom doctor: /projects/dashboard", "App fail"] };
        },
      }),
    );
    const result = textOf(
      await client.callTool({ name: "vr_doctor", arguments: { app_dir: "/projects/dashboard" } }),
    );
    expect(seen).toEqual(["/projects/dashboard"]);
    expect(result.text).toContain("ValidationRoom doctor: /projects/dashboard");
  });

  it("runs init one question at a time and never answers for the agent", async () => {
    const answers: string[] = [];
    let runs = 0;
    const { client } = await connect(
      fakeWorkspace({
        init: async (_options, ask, log) => {
          runs += 1;
          log("discovered 2 tables");
          answers.push(await ask(FIRST));
          answers.push(await ask(SECOND));
          log("contract written");
        },
      }),
    );

    const first = textOf(await client.callTool({ name: "vr_init", arguments: {} }));
    expect(first.isError).toBe(false);
    expect(first.text).toContain("discovered 2 tables");
    expect(first.text).toContain("q_profiles_keep");
    expect(first.text).toContain("Keep the isolation rule on public.profiles?");
    expect(first.text).toContain("Options: yes / no");
    expect(first.text).toContain("Do not answer for them");
    expect(answers).toEqual([]);

    const again = textOf(await client.callTool({ name: "vr_init", arguments: {} }));
    expect(again.text).toContain("q_profiles_keep");
    expect(runs).toBe(1);

    const wrong = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: "q_nope", answer: "yes" },
      }),
    );
    expect(wrong.isError).toBe(true);
    expect(wrong.text).toContain('The pending question is "q_profiles_keep"');
    expect(answers).toEqual([]);

    const second = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: "q_profiles_keep", answer: "yes" },
      }),
    );
    expect(second.isError).toBe(false);
    expect(second.text).toContain("q_expenses_owner");
    expect(answers).toEqual(["yes"]);

    const done = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: "q_expenses_owner", answer: "user_id" },
      }),
    );
    expect(done.isError).toBe(false);
    expect(done.text).toContain("Init finished");
    expect(done.text).toContain("contract written");
    expect(answers).toEqual(["yes", "user_id"]);

    const after = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: "q_expenses_owner", answer: "id" },
      }),
    );
    expect(after.isError).toBe(true);
    expect(after.text).toContain("already finished");
  });

  it("starts a new init run after the last one finished", async () => {
    let runs = 0;
    const { client } = await connect(
      fakeWorkspace({
        init: async (_options, ask) => {
          runs += 1;
          await ask(FIRST);
        },
      }),
    );

    await client.callTool({ name: "vr_init", arguments: {} });
    await client.callTool({
      name: "vr_answer_question",
      arguments: { question_id: FIRST.id, answer: "yes" },
    });
    const restarted = textOf(await client.callTool({ name: "vr_init", arguments: {} }));
    expect(restarted.text).toContain(FIRST.id);
    expect(runs).toBe(2);
  });

  it("rejects an answer before init and an empty answer", async () => {
    const { client } = await connect(fakeWorkspace());

    const early = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: FIRST.id, answer: "yes" },
      }),
    );
    expect(early.isError).toBe(true);
    expect(early.text).toContain("Call vr_init first");

    await client.callTool({ name: "vr_init", arguments: {} });
    const empty = textOf(
      await client.callTool({
        name: "vr_answer_question",
        arguments: { question_id: FIRST.id, answer: "" },
      }),
    );
    expect(empty.isError).toBe(true);
  });

  it("reports a failed init as a tool error with the message", async () => {
    const { client } = await connect(
      fakeWorkspace({
        init: async () => {
          throw new Error("Set AI_GATEWAY_API_KEY before running init.");
        },
      }),
    );
    const result = textOf(await client.callTool({ name: "vr_init", arguments: {} }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain("AI_GATEWAY_API_KEY");
  });

  it("runs verify and returns the captured output and exit code", async () => {
    const seen: unknown[] = [];
    const { client } = await connect(
      fakeWorkspace({
        verify: async (options) => {
          seen.push(options);
          return {
            exitCode: 1,
            output: ["1 proven_fail, 3 not_reproduced", "Report: .validationroom/report.md"],
          };
        },
      }),
    );
    const result = textOf(
      await client.callTool({
        name: "vr_verify",
        arguments: { contract: "vr.yaml", out_dir: "out" },
      }),
    );
    expect(result.isError).toBe(false);
    expect(seen).toEqual([{ contract: "vr.yaml", outDir: "out" }]);
    expect(result.text).toContain("1 proven_fail, 3 not_reproduced");
    expect(result.text).toContain("Exit code: 1");
    expect(result.text).toContain("At least one rule is proven_fail");
  });

  it("returns a verify crash as a tool error", async () => {
    const { client } = await connect(
      fakeWorkspace({
        verify: async () => {
          throw new Error("Set SUPABASE_URL or pass --supabase-url.");
        },
      }),
    );
    const result = textOf(await client.callTool({ name: "vr_verify", arguments: {} }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain("SUPABASE_URL");
    expect(result.text).toContain("vr_verify failed in /projects/server-folder:");
  });

  it("reads the report and the fix prompts, and says plainly when there is no report", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vr-mcp-"));
    cleanups.push(async () => rm(dir, { recursive: true, force: true }));
    const report = [
      "# ValidationRoom report",
      "",
      "## Results",
      "",
      "| rule | outcome |",
      "| expenses-owner-only | proven_fail |",
      "",
      "## Explanation",
      "",
      "One rule failed because persona B could read A's rows.",
      "",
      "### Fix prompt: expenses-owner-only",
      "",
      "Scope the select policy on public.expenses to auth.uid() = user_id.",
      "",
      "### Fix prompt: profiles-private",
      "",
      "Drop the anon select policy on public.profiles.",
      "",
    ].join("\n");
    await writeFile(join(dir, "report.md"), report, "utf-8");

    const { client } = await connect(fakeWorkspace(), dir);

    const read = textOf(
      await client.callTool({ name: "vr_get_report", arguments: { out_dir: "." } }),
    );
    expect(read.isError).toBe(false);
    expect(read.text).toContain("| expenses-owner-only | proven_fail |");

    const prompts = textOf(
      await client.callTool({ name: "vr_get_fix_prompts", arguments: { out_dir: "." } }),
    );
    expect(prompts.isError).toBe(false);
    expect(prompts.text).toContain("One rule failed because persona B could read A's rows.");
    expect(prompts.text).toContain("### expenses-owner-only");
    expect(prompts.text).toContain(
      "Scope the select policy on public.expenses to auth.uid() = user_id.",
    );
    expect(prompts.text).toContain("### profiles-private");
    expect(prompts.text).toContain("Drop the anon select policy on public.profiles.");

    const missing = textOf(
      await client.callTool({ name: "vr_get_report", arguments: { out_dir: "nowhere" } }),
    );
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("Run vr_verify first");
  });

  it("says there are no fix prompts when the report has no explanation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vr-mcp-"));
    cleanups.push(async () => rm(dir, { recursive: true, force: true }));
    await writeFile(
      join(dir, "report.md"),
      "# Report\n\nAll rules were not_reproduced.\n",
      "utf-8",
    );

    const { client } = await connect(fakeWorkspace(), dir);
    const result = textOf(
      await client.callTool({ name: "vr_get_fix_prompts", arguments: { out_dir: "." } }),
    );
    expect(result.isError).toBe(false);
    expect(result.text).toContain("No fix prompts");
    expect(result.text).toContain("no rule was proven_fail");
  });
});
