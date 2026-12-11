/**
 * The workspace is what the MCP tools act on. The CLI provides the real one;
 * tests provide a fake. The MCP package itself has no dependency on the CLI.
 */

export interface McpQuestion {
  id: string;
  question: string;
  options: string[];
  default: string;
  kind: "keep" | "field";
  field?: string;
}

export type AskQuestion = (question: McpQuestion) => Promise<string>;
export type LogLine = (line: string) => void;

export interface InitOptions {
  appDir?: string;
  contract?: string;
  appName?: string;
}

/** Runs init. `ask` parks until the agent answers through vr_answer_question. */
export type InitDriver = (options: InitOptions, ask: AskQuestion, log: LogLine) => Promise<void>;

export interface VerifyOptions {
  contract?: string;
  appDir?: string;
  outDir?: string;
  appUrl?: string;
}

export interface VerifyResult {
  exitCode: number;
  output: string[];
}

export interface McpWorkspace {
  init: InitDriver;
  verify: (options: VerifyOptions) => Promise<VerifyResult>;
}
