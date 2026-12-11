import { describe, expect, it } from "vitest";
import { InitSession } from "./init-session.js";
import type { McpQuestion } from "./workspace.js";

const QUESTION: McpQuestion = {
  id: "q_one",
  question: "Keep this rule?",
  options: ["yes", "no"],
  default: "no",
  kind: "keep",
};

describe("InitSession", () => {
  it("parks on a question until an answer arrives", async () => {
    const answered: string[] = [];
    const session = new InitSession(async (ask) => {
      answered.push(await ask(QUESTION));
    });

    const started = await session.start();
    expect(started.status).toBe("awaiting_answer");
    expect(answered).toEqual([]);

    const repeated = await session.start();
    expect(repeated.status).toBe("awaiting_answer");
    if (repeated.status === "awaiting_answer") {
      expect(repeated.question.id).toBe("q_one");
    }

    const done = await session.answer("q_one", "yes");
    expect(done.status).toBe("done");
    expect(answered).toEqual(["yes"]);
    expect(session.isFinished).toBe(true);
  });

  it("returns the next question after each answer", async () => {
    const second: McpQuestion = { ...QUESTION, id: "q_two", question: "Which column?" };
    const session = new InitSession(async (ask) => {
      await ask(QUESTION);
      await ask(second);
    });

    await session.start();
    const next = await session.answer("q_one", "yes");
    expect(next.status).toBe("awaiting_answer");
    if (next.status === "awaiting_answer") {
      expect(next.question.id).toBe("q_two");
    }

    const done = await session.answer("q_two", "user_id");
    expect(done.status).toBe("done");
  });

  it("refuses an answer for the wrong question", async () => {
    const session = new InitSession(async (ask) => {
      await ask(QUESTION);
    });
    await session.start();
    await expect(session.answer("q_other", "yes")).rejects.toThrow(/pending question is "q_one"/);
    await session.answer("q_one", "yes");
  });

  it("refuses an answer before the run starts or after it finishes", async () => {
    const session = new InitSession(async (ask) => {
      await ask(QUESTION);
    });
    await expect(session.answer("q_one", "yes")).rejects.toThrow(/Call vr_init first/);
    await session.start();
    await session.answer("q_one", "yes");
    await expect(session.answer("q_one", "no")).rejects.toThrow(/already finished/);
  });

  it("reports a driver crash as a failed step", async () => {
    const session = new InitSession(async () => {
      throw new Error("no model keys");
    });
    const step = await session.start();
    expect(step.status).toBe("failed");
    if (step.status === "failed") {
      expect(step.error).toBe("no model keys");
    }
  });

  it("counts a driver that asks nothing as done", async () => {
    const session = new InitSession(async (_ask, log) => {
      log("nothing to ask");
    });
    const step = await session.start();
    expect(step.status).toBe("done");
    if (step.status === "done") {
      expect(step.output).toEqual(["nothing to ask"]);
    }
  });
});
