import type { AskQuestion, LogLine, McpQuestion } from "./workspace.js";

/** The part of an init run the session drives: questions in, answers out. */
export type SessionDriver = (ask: AskQuestion, log: LogLine) => Promise<void>;

export type InitStep =
  | { status: "awaiting_answer"; question: McpQuestion; output: string[] }
  | { status: "done"; output: string[] }
  | { status: "failed"; error: string; output: string[] };

interface Pending {
  question: McpQuestion;
  resolve: (answer: string) => void;
}

interface Outcome {
  error?: string;
}

/**
 * One init run, suspended at each question. The driver awaits `ask`, which
 * parks until the agent answers. Nothing ever fills in an answer on its own:
 * every question needs an explicit vr_answer_question call.
 */
export class InitSession {
  private readonly driver: SessionDriver;
  private readonly output: string[] = [];
  private pending: Pending | undefined;
  private outcome: Outcome | undefined;
  private waiters: (() => void)[] = [];
  private drive: Promise<void> | undefined;

  constructor(driver: SessionDriver) {
    this.driver = driver;
  }

  get isFinished(): boolean {
    return this.outcome !== undefined;
  }

  /** Starts the run, or returns the question that is already waiting. */
  async start(): Promise<InitStep> {
    if (this.pending !== undefined) {
      return this.step();
    }
    if (this.outcome !== undefined) {
      return this.step();
    }
    this.drive ??= this.run();
    await this.waitForProgress();
    return this.step();
  }

  /** Resolves the pending question with the agent's answer. */
  async answer(questionId: string, answer: string): Promise<InitStep> {
    if (this.drive === undefined) {
      throw new Error("No question is waiting. Call vr_init first.");
    }
    if (this.outcome !== undefined) {
      throw new Error("Init has already finished. Call vr_init to start a new run.");
    }
    await this.waitForProgress();
    if (this.outcome !== undefined) {
      throw new Error("Init has already finished. Call vr_init to start a new run.");
    }
    const pending = this.pending;
    if (pending === undefined) {
      throw new Error("No question is waiting. Call vr_init first.");
    }
    if (pending.question.id !== questionId) {
      throw new Error(
        `Question "${questionId}" is not waiting. The pending question is "${pending.question.id}".`,
      );
    }
    this.pending = undefined;
    pending.resolve(answer);
    await this.waitForProgress();
    return this.step();
  }

  private async run(): Promise<void> {
    const ask: AskQuestion = async (question) =>
      new Promise<string>((resolve) => {
        this.pending = { question, resolve };
        this.notify();
      });
    try {
      await this.driver(ask, (line) => this.output.push(line));
      this.outcome = {};
    } catch (error) {
      this.outcome = { error: error instanceof Error ? error.message : String(error) };
    } finally {
      this.pending = undefined;
      this.notify();
    }
  }

  private async waitForProgress(): Promise<void> {
    while (this.pending === undefined && this.outcome === undefined) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  }

  private notify(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) {
      wake();
    }
  }

  private step(): InitStep {
    const output = [...this.output];
    if (this.pending !== undefined) {
      return { status: "awaiting_answer", question: this.pending.question, output };
    }
    const outcome = this.outcome ?? {};
    return outcome.error === undefined
      ? { status: "done", output }
      : { status: "failed", error: outcome.error, output };
  }
}
