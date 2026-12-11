import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { InitSession, type InitStep } from "./init-session.js";
import { parseExplanation } from "./report.js";
import type { InitOptions, McpWorkspace, VerifyOptions } from "./workspace.js";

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
  const server = new McpServer({
    name: options.name ?? "validationroom",
    version: options.version ?? "0.1.0",
  });
  let session: InitSession | undefined;

  server.registerTool(
    "vr_init",
    {
      title: "Draft a ValidationRoom contract",
      description:
        "Discovers the app and drafts rules with the configured models. Returns one plain-English question at a time; answer it with vr_answer_question. It never answers a question itself.",
      inputSchema: {
        app_dir: z
          .string()
          .optional()
          .describe(
            "The Next app/ directory or the project folder that contains it. Defaults to the server's folder.",
          ),
        contract: z
          .string()
          .optional()
          .describe("Contract file to write. Defaults to validationroom.yaml."),
        app_name: z.string().optional().describe("App name in the contract."),
      },
    },
    async ({ app_dir, contract, app_name }) => {
      const initOptions: InitOptions = {
        ...(app_dir === undefined ? {} : { appDir: app_dir }),
        ...(contract === undefined ? {} : { contract }),
        ...(app_name === undefined ? {} : { appName: app_name }),
      };
      if (session === undefined || session.isFinished) {
        session = new InitSession((ask, log) => workspace.init(initOptions, ask, log));
      }
      try {
        return renderStep(await session.start());
      } catch (error) {
        return text(`vr_init failed: ${errorMessage(error)}`, true);
      }
    },
  );

  server.registerTool(
    "vr_answer_question",
    {
      title: "Answer an init question",
      description:
        "Answers the pending question from vr_init with the user's answer. Never answer on the user's behalf: ask them first.",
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
        "Runs the deterministic probes against the local app and writes the report and receipt. Needs the local Supabase and app settings in the environment.",
      inputSchema: {
        contract: z.string().optional().describe("Contract file. Defaults to validationroom.yaml."),
        app_dir: z
          .string()
          .optional()
          .describe("The Next app/ directory or the project folder that contains it."),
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
            "At least one rule is proven_fail. Read the report, fix the app, then verify again.",
          );
        } else {
          lines.push("Verify did not finish. Check the settings in the output.");
        }
        return text(lines.join("\n"));
      } catch (error) {
        return text(`vr_verify failed: ${errorMessage(error)}`, true);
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
        "Returns the summary and one fix prompt per proven_fail rule from the last report. Empty when the run had no explanation.",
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
          "No fix prompts: the report has no Explanation section. Set model keys and run vr_verify again.",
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
