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
  /** The owner's own answers: what the app is for, who uses it, what must never happen. */
  purpose?: string;
  users?: string;
  never?: string[];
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

export interface DoctorOptions {
  appDir?: string;
}

export interface McpWorkspace {
  /** The absolute project folder an app_dir value means (the server's folder when omitted). */
  folder: (appDir: string | undefined) => string;
  init: InitDriver;
  verify: (options: VerifyOptions) => Promise<VerifyResult>;
  doctor: (options: DoctorOptions) => Promise<VerifyResult>;
  /** Starts a local copy of the app's database from its migrations. */
  start?: (options: DoctorOptions) => Promise<VerifyResult>;
}
