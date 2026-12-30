import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { InitSession, type InitStep } from "./init-session.js";
import { parseExplanation } from "./report.js";
import type { AskPerson, InitOptions, McpWorkspace, VerifyOptions } from "./workspace.js";

export interface ServerOptions {
  /** Base folder for relative report paths. Defaults to the process folder. */
  cwd?: string;
  name?: string;
  version?: string;
}

interface TextResult {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

function text(text: string, isError = false): TextResult {
  return isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] };
}

/** What every tool description and the server's instructions say about scope. */
export const SCOPE =
  "For any JavaScript or TypeScript web app that runs on this machine, tested while it runs locally. An app that uses Supabase also gets " +
  "its database tested, against a local Supabase in Docker. An app with no Supabase is not a reason to stop: " +
  "the database tests are skipped and the app's own routes are tested.";

const INSTRUCTIONS =
  `ValidationRoom checks that an app's users can only see and change their own data. ${SCOPE} ` +
  "Start with vr_map: it asks the running app who can reach what and needs no rules, AI key or account. " +
  "Call it again after changing routes, sign-in, migrations or access rules: it says what opened up. " +
  "What is meant to be open is the user's decision, so never edit validationroom.map.json for them. " +
  "To test what a signed-in user can do to someone else's data, the app needs rules. Call vr_doctor to see what is missing. " +
  "If local Supabase isn't running, vr_start starts it and builds the database from the app's migrations. " +
  "Ask the user what the app is for, who uses it and what must never happen. Then call vr_propose_rules with no rules " +
  "to see what it needs, and again with the rules you suggest; the user agrees each one. vr_init does the same with the " +
  "user's own AI key, or from the database schema alone. vr_verify runs the rules, and vr_get_fix_prompts says what to change. " +
  "Pass app_dir when the app isn't in the server's own folder; every result names the folder it used.";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function renderStep(step: InitStep): TextResult {
  const lines = [...step.output];
  if (step.status === "awaiting_answer") {
    const question = step.question;
    lines.push(
      "",
      "Init is waiting for an answer.",
      "",
      `Question ${question.id}: ${question.question}`,
    );
    if (question.options.length > 0) {
      lines.push(`Options: ${question.options.join(" / ")}`);
    }
    lines.push(`Default: ${question.default}`);
    if (question.field !== undefined) {
      lines.push(`Field: ${question.field}`);
    }
    lines.push(
      "",
      `Ask the user, then call vr_answer_question with question_id "${question.id}" and their answer. Do not answer for them.`,
    );
    return text(lines.join("\n"));
  }
  if (step.status === "failed") {
    lines.push("", `Init failed: ${step.error}`);
    return text(lines.join("\n"), true);
  }
  lines.push("", "Init finished. The contract has been written.");
  return text(lines.join("\n"));
}

/**
 * Builds the MCP server. The workspace does the work; this file only defines
 * the tools, their inputs and the init question session.
 */
export function createServer(workspace: McpWorkspace, options: ServerOptions = {}): McpServer {
  const cwd = options.cwd ?? process.cwd();
  const server = new McpServer(
    {
      name: options.name ?? "validationroom",
      version: options.version ?? "0.1.0",
    },
    { instructions: INSTRUCTIONS },
  );
  let session: InitSession | undefined;

  /** A form shown to the person by their client. The agent never sees it before they answer. */
  const personForm = (): AskPerson | undefined => {
    if (server.server.getClientCapabilities()?.elicitation === undefined) {
      return undefined;
    }
    return async (message, questions) => {
      const answer = await server.server.elicitInput(
        {
          message,
          requestedSchema: {
            type: "object",
            properties: Object.fromEntries(
              questions.map((question, index) => [
                `q${index + 1}`,
                {
                  type: "boolean" as const,
                  title: question.title,
                  ...(question.detail === undefined ? {} : { description: question.detail }),
                  default: question.default,
                },
              ]),
            ),
          },
        },
        // A person is reading, so the usual one minute isn't enough.
        { timeout: 15 * 60_000 },
      );
      if (answer.action !== "accept") {
        return undefined;
      }
      return Object.fromEntries(
        questions.map((question, index) => [question.id, answer.content?.[`q${index + 1}`] === true]),
      );
    };
  };
  const appDirInput = z
    .string()
    .optional()
    .describe(
      `The app's project folder, or its Next.js app/ folder, as an absolute path. Defaults to the folder the MCP server was started in, which is ${workspace.folder(undefined)}.`,
    );

  const map = workspace.map;
  if (map !== undefined) {
    server.registerTool(
      "vr_map",
      {
        title: "See who can reach what in this app",
        description:
          "Asks the running app for every GET route and page it finds, as a stranger, and on a Supabase app asks the local database for a test user's rows as a visitor and as another user. Shows what answered, what opened up since last time and how to close it. Sends only GET requests to the app, and only on this machine. Needs no rules, AI key or account. The app must be running. Use it after changing routes, sign-in, migrations or access rules, or when the user asks what a stranger can see. The user says what is meant to be open: in a form if their client shows one, otherwise in their terminal. Never edit validationroom.map.json for them.",
        inputSchema: {
          app_dir: appDirInput,
          app_url: z
            .string()
            .optional()
            .describe("Where the app answers, such as http://localhost:5173. Usually found without it."),
        },
      },
      async ({ app_dir, app_url }) => {
        try {
          const result = await map(
            {
              ...(app_dir === undefined ? {} : { appDir: app_dir }),
              ...(app_url === undefined ? {} : { appUrl: app_url }),
            },
            personForm(),
          );
          return text(result.output.join("\n"), result.exitCode === 2);
        } catch (error) {
          return text(`vr_map failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`, true);
        }
      },
    );
  }

  server.registerTool(
    "vr_doctor",
    {
      title: "Check whether ValidationRoom can run here",
      description:
        `Checks the project and this machine: what kind of app it is, whether it's running, the access map, the rules file and AI keys, and for a Supabase app Docker, the Supabase CLI and local Supabase. Says what to do next. ${SCOPE}`,
      inputSchema: { app_dir: appDirInput },
    },
    async ({ app_dir }) => {
      try {
        const result = await workspace.doctor(app_dir === undefined ? {} : { appDir: app_dir });
        return text(result.output.join("\n"));
      } catch (error) {
        return text(
          `vr_doctor failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`,
          true,
        );
      }
    },
  );

  const start = workspace.start;
  if (start !== undefined) {
    server.registerTool(
      "vr_start",
      {
        title: "Start a local copy of the app's database",
        description:
          `Starts local Supabase for the app and builds its database from the app's migrations, working round migrations that don't replay on a fresh database (rows for users that only exist in the live project, things created twice, tables made in the dashboard). Use it when vr_doctor says local Supabase isn't running. It changes none of the app's files and never contacts the live project. Says which tables, if any, may differ from the live app. Takes a minute or two the first time. ${SCOPE}`,
        inputSchema: { app_dir: appDirInput },
      },
      async ({ app_dir }) => {
        try {
          const result = await start(app_dir === undefined ? {} : { appDir: app_dir });
          return text(result.output.join("\n"), result.exitCode !== 0);
        } catch (error) {
          return text(`vr_start failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`, true);
        }
      },
    );
  }

  server.registerTool(
    "vr_init",
    {
      title: "Draft a ValidationRoom contract",
      description:
        `Discovers the app and drafts rules with the configured models. Before calling it, ask the user what the app is for, who uses it, and what must never happen, and pass their answers in their own words; leave out any they don't give. Returns one plain-English question at a time; answer it with vr_answer_question. It never answers a question itself. Works without an AI key, from the schema alone. ${SCOPE}`,
      inputSchema: {
        app_dir: appDirInput,
        contract: z
          .string()
          .optional()
          .describe("Contract file to write. Defaults to validationroom.yaml."),
        app_name: z.string().optional().describe("App name in the contract."),
        purpose: z
          .string()
          .max(500)
          .optional()
          .describe("What the app is for, in the user's own words."),
        users: z
          .string()
          .max(500)
          .optional()
          .describe("Who uses the app and the kinds of user it has, in the user's words."),
        never: z
          .array(z.string().min(1).max(300))
          .max(20)
          .optional()
          .describe("Things the user says must never happen, one per item."),
      },
    },
    async ({ app_dir, contract, app_name, purpose, users, never }) => {
      const initOptions: InitOptions = {
        ...(app_dir === undefined ? {} : { appDir: app_dir }),
        ...(contract === undefined ? {} : { contract }),
        ...(app_name === undefined ? {} : { appName: app_name }),
        ...(purpose === undefined ? {} : { purpose }),
        ...(users === undefined ? {} : { users }),
        ...(never === undefined ? {} : { never }),
      };
      if (session === undefined || session.isFinished) {
        session = new InitSession((ask, log) => workspace.init(initOptions, ask, log));
      }
      try {
        return renderStep(await session.start());
      } catch (error) {
        return text(`vr_init failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`, true);
      }
    },
  );

  const { propose, rulesBrief } = workspace;
  if (propose !== undefined && rulesBrief !== undefined) {
    server.registerTool(
      "vr_propose_rules",
      {
        title: "Suggest rules for this app",
        description:
          `Drafts the rules file from rules you suggest, so no AI key is needed. Call it first with no rules: it returns what a rule may say and what was found in the app. Then read the app's code and call it again with the rules you suggest. Rules that name a table, column or storage bucket the app doesn't have are left out, with the reason. The user agrees each of the others, in a form if their client shows one, otherwise through questions you must put to them. Rules only say what should be true: requests to the running app decide whether it is. ${SCOPE}`,
        inputSchema: {
          app_dir: appDirInput,
          rules: z
            .array(z.record(z.string(), z.unknown()))
            .max(40)
            .optional()
            .describe("The rules you suggest, in the shape the first call returns. Leave out to get that shape."),
          auth: z
            .object({
              sign_up: z.string().optional(),
              sign_in: z.string().optional(),
              token: z.string().optional(),
              fields: z.object({ email: z.string().optional(), password: z.string().optional() }).optional(),
              extra: z.record(z.string(), z.unknown()).optional(),
            })
            .optional()
            .describe(
              'Only for an app with its own sign-in and no Supabase, with ownership rules: how to make and sign in a test user. sign_up and sign_in are "POST /path", token is where the session token is in the answer when it isn\'t a cookie, fields names the email and password fields when they differ, extra holds other fields sign-up needs. Never put a real person\'s details in it.',
            ),
          purpose: z.string().max(500).optional().describe("What the app is for, in the user's own words."),
          users: z.string().max(500).optional().describe("Who uses the app, in the user's words."),
          never: z
            .array(z.string().min(1).max(300))
            .max(20)
            .optional()
            .describe("Things the user says must never happen, one per item."),
        },
      },
      async ({ app_dir, rules, auth, purpose, users, never }) => {
        const options: InitOptions = {
          ...(app_dir === undefined ? {} : { appDir: app_dir }),
          ...(purpose === undefined ? {} : { purpose }),
          ...(users === undefined ? {} : { users }),
          ...(never === undefined ? {} : { never }),
        };
        try {
          if (rules === undefined || rules.length === 0) {
            return text(await rulesBrief(options));
          }
          const form = personForm();
          session = new InitSession((ask, log) => propose(options, rules, ask, log, form, auth));
          return renderStep(await session.start());
        } catch (error) {
          return text(`vr_propose_rules failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`, true);
        }
      },
    );
  }

  server.registerTool(
    "vr_answer_question",
    {
      title: "Answer an init question",
      description:
        "Answers the pending question from vr_init or vr_propose_rules with the user's answer. Never answer on the user's behalf: ask them first.",
      inputSchema: {
        question_id: z.string().min(1).describe("The id of the waiting question."),
        answer: z.string().min(1).describe("The user's answer, in their own words."),
      },
    },
    async ({ question_id, answer }) => {
      if (session === undefined) {
        return text("No init is running. Call vr_init first.", true);
      }
      try {
        return renderStep(await session.answer(question_id, answer));
      } catch (error) {
        return text(`vr_answer_question failed: ${errorMessage(error)}`, true);
      }
    },
  );

  server.registerTool(
    "vr_verify",
    {
      title: "Run a ValidationRoom verify",
      description:
        `Runs the deterministic probes against the local app and writes the report and receipt. Needs a contract, from vr_propose_rules or vr_init, and the app running locally. A Supabase app also needs local Supabase running. ${SCOPE}`,
      inputSchema: {
        contract: z.string().optional().describe("Contract file. Defaults to validationroom.yaml."),
        app_dir: appDirInput,
        out_dir: z
          .string()
          .optional()
          .describe("Where the report and receipt go. Defaults to .validationroom."),
        app_url: z
          .string()
          .optional()
          .describe("Local app URL. Defaults to APP_URL or http://127.0.0.1:3000."),
      },
    },
    async ({ contract, app_dir, out_dir, app_url }) => {
      const verifyOptions: VerifyOptions = {
        ...(contract === undefined ? {} : { contract }),
        ...(app_dir === undefined ? {} : { appDir: app_dir }),
        ...(out_dir === undefined ? {} : { outDir: out_dir }),
        ...(app_url === undefined ? {} : { appUrl: app_url }),
      };
      try {
        const result = await workspace.verify(verifyOptions);
        const lines = [...result.output, "", `Exit code: ${result.exitCode}.`];
        if (result.exitCode === 0) {
          lines.push("No rule is proven_fail.");
        } else if (result.exitCode === 1) {
          lines.push(
            "At least one rule is proven_fail. Call vr_get_fix_prompts, fix the app, then verify again.",
          );
        } else {
          lines.push("Verify did not finish. Check the settings in the output.");
        }
        return text(lines.join("\n"));
      } catch (error) {
        return text(
          `vr_verify failed in ${workspace.folder(app_dir)}: ${errorMessage(error)}`,
          true,
        );
      }
    },
  );

  const reportPath = (outDir: string | undefined): string => {
    const folder = outDir === undefined ? join(cwd, ".validationroom") : resolve(cwd, outDir);
    return join(folder, "report.md");
  };

  const readReport = async (outDir: string | undefined): Promise<string> => {
    const path = reportPath(outDir);
    try {
      return await readFile(path, "utf-8");
    } catch {
      throw new Error(`No report at ${path}. Run vr_verify first.`);
    }
  };

  server.registerTool(
    "vr_get_report",
    {
      title: "Read the last report",
      description:
        "Returns the Markdown report from the last verify: outcomes, evidence and the explanation.",
      inputSchema: {
        out_dir: z
          .string()
          .optional()
          .describe("Folder the report was written to. Defaults to .validationroom."),
      },
    },
    async ({ out_dir }) => {
      try {
        return text(await readReport(out_dir));
      } catch (error) {
        return text(errorMessage(error), true);
      }
    },
  );

  server.registerTool(
    "vr_get_fix_prompts",
    {
      title: "Read the fix prompts",
      description:
        "Returns one fix prompt for each rule that broke in the last run, with the request that got through and what to change. Needs no AI key.",
      inputSchema: {
        out_dir: z
          .string()
          .optional()
          .describe("Folder the report was written to. Defaults to .validationroom."),
      },
    },
    async ({ out_dir }) => {
      let report: string;
      try {
        report = await readReport(out_dir);
      } catch (error) {
        return text(errorMessage(error), true);
      }
      const explanation = parseExplanation(report);
      if (explanation === undefined) {
        return text(
          "No fix prompts: no rule was proven_fail in the last run.",
        );
      }
      const lines: string[] = [];
      if (explanation.summary.length > 0) {
        lines.push(explanation.summary, "");
      }
      for (const fix of explanation.fixes) {
        lines.push(`### ${fix.rule}`, "", fix.prompt, "");
      }
      if (lines.length === 0) {
        return text("No fix prompts: no rule was proven_fail in the last run.");
      }
      return text(lines.join("\n").trimEnd());
    },
  );

  return server;
}

/** Runs the server on stdin and stdout until the client closes the pipe. */
export async function serveStdio(server: McpServer): Promise<void> {
  await server.connect(new StdioServerTransport());
}
