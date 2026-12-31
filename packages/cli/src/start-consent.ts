import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { appCommand } from "./app-process.js";
import type { Env } from "./local-env.js";

// Whether ValidationRoom may start an app by itself for a check, when nobody is
// there to ask. The answer is kept in the person's own config folder and never
// in the project, so a repository can't say yes for them. It covers the start
// script as it was when they agreed: if that changes, they are asked again.

function consentFile(env: Env): string {
  const base = env["XDG_CONFIG_HOME"] || join(env["HOME"] || homedir(), ".config");
  return join(base, "validationroom", "may-start.json");
}

function readConsent(env: Env): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(consentFile(env), "utf-8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : {};
  } catch {
    return {};
  }
}

/** The start command and the script behind it, as one text to compare. */
function startScript(folder: string): string | undefined {
  const how = appCommand(folder);
  if (how === undefined) {
    return undefined;
  }
  try {
    const { scripts } = JSON.parse(readFileSync(join(folder, "package.json"), "utf-8")) as { scripts?: Record<string, unknown> };
    // npm runs these round the script by itself.
    const name = how.args.at(-1) ?? "";
    return [how.text, ...[`pre${name}`, name, `post${name}`].map((script) => String(scripts?.[script] ?? ""))].join("\n");
  } catch {
    return undefined;
  }
}

/** "yes", "no", or "changed" when they agreed to a start script that has since been edited. */
export function mayStart(folder: string, env: Env): "yes" | "no" | "changed" {
  const agreed = readConsent(env)[folder];
  return agreed === undefined ? "no" : agreed === startScript(folder) ? "yes" : "changed";
}

/** Records the answer, or takes it back. */
export function allowStart(folder: string, allowed: boolean, env: Env): void {
  const { [folder]: before, ...others } = readConsent(env);
  const script = allowed ? startScript(folder) : undefined;
  if (before === script) {
    return;
  }
  const path = consentFile(env);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(script === undefined ? others : { ...others, [folder]: script }, null, 2)}\n`, "utf-8");
}
