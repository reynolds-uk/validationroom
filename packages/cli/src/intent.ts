import type { AppIntent } from "@validationroom/core";

/** The three questions init asks the owner before drafting rules. */
export const INTENT_QUESTIONS = {
  purpose: "What is the app for? One or two sentences, in your own words.",
  users: "Who uses it, and are there different kinds of user (staff and customers, say)?",
  never:
    "What must never happen? For example: one customer sees another's orders, a slot is " +
    "booked twice, a user makes themselves an admin. Separate several with semicolons.",
} as const;

const MAX_TEXT = 500;
const MAX_NEVER = 20;
const MAX_NEVER_TEXT = 300;

function tidy(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

/** Splits an answer on semicolons and new lines into separate things that must never happen. */
export function splitNever(answer: string): string[] {
  return answer
    .split(/[;\n]/)
    .map((item) => tidy(item, MAX_NEVER_TEXT))
    .filter((item) => item.length > 0)
    .slice(0, MAX_NEVER);
}

/** Builds an intent from answers, leaving out anything left blank. Undefined when all are blank. */
export function intentFrom(answers: {
  purpose?: string | undefined;
  users?: string | undefined;
  never?: string[] | undefined;
}): AppIntent | undefined {
  const purpose = tidy(answers.purpose ?? "", MAX_TEXT);
  const users = tidy(answers.users ?? "", MAX_TEXT);
  const never = (answers.never ?? []).flatMap(splitNever).slice(0, MAX_NEVER);
  const intent: AppIntent = {
    ...(purpose.length === 0 ? {} : { purpose }),
    ...(users.length === 0 ? {} : { users }),
    ...(never.length === 0 ? {} : { never }),
  };
  return Object.keys(intent).length === 0 ? undefined : intent;
}

/** Every value given for a flag that can be repeated, such as --never. */
export function readRepeated(argv: string[], name: string): string[] {
  const values: string[] = [];
  argv.forEach((arg, index) => {
    const next = argv[index + 1];
    if (arg === `--${name}` && next !== undefined && !next.startsWith("--")) {
      values.push(next);
    }
  });
  return values;
}

/** The intent given with --purpose, --users and --never, if any. */
export function intentFromArgs(argv: string[]): AppIntent | undefined {
  const last = (name: string): string | undefined => readRepeated(argv, name).at(-1);
  return intentFrom({
    purpose: last("purpose"),
    users: last("users"),
    never: readRepeated(argv, "never"),
  });
}

/** Asks the three questions in turn. A blank answer skips that question. */
export async function askIntent(
  prompt: (question: string) => Promise<string>,
): Promise<AppIntent | undefined> {
  const purpose = await prompt(INTENT_QUESTIONS.purpose);
  const users = await prompt(INTENT_QUESTIONS.users);
  const never = await prompt(INTENT_QUESTIONS.never);
  return intentFrom({ purpose, users, never: [never] });
}
