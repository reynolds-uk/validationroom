import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCredentials, maskKey, saveCredential, withCredentials } from "./credentials.js";
import { runShell, suggestCommand, type ShellCommands } from "./shell.js";
import { makeStyle } from "./style.js";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-shell-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function commands(): ShellCommands & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    doctor: vi.fn(async (argv: string[]) => {
      calls.push(argv.join(" "));
      return 0;
    }),
    init: vi.fn(async (argv: string[]) => {
      calls.push(argv.join(" "));
      return 0;
    }),
    verify: vi.fn(async (argv: string[]) => {
      calls.push(argv.join(" "));
      return 0;
    }),
    readContract: () => {
      throw new Error("not used");
    },
  };
}

async function session(
  lines: string[],
  env: Record<string, string> = {},
  terminal = false,
  extra: Partial<ShellCommands> = {},
) {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = "";
  output.on("data", (chunk: Buffer) => {
    text += chunk.toString();
  });
  const fake = Object.assign(commands(), extra);
  const done = runShell({
    env: { VR_CONFIG_DIR: tempDir(), ...env },
    commands: fake,
    style: makeStyle(false),
    input,
    output,
    terminal,
  });
  // One line at a time, as a person types: the shell must be waiting for each.
  for (const line of lines) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    input.write(`${line}\n`);
  }
  input.end();
  const code = await done;
  return { code, text, calls: fake.calls };
}

describe("runShell", () => {
  it("runs slash commands through the same code as the CLI, and exits", async () => {
    const { code, text, calls } = await session(["/doctor", "verify --require-complete", "/exit"]);
    expect(code).toBe(0);
    expect(calls).toEqual(["doctor", "verify --require-complete"]);
    expect(text).toContain("Bye.");
  });

  it("lists the commands with /help and handles unknown ones", async () => {
    const { text } = await session(["/help", "/frobnicate", "/exit"]);
    expect(text).toContain("/verify");
    expect(text).toContain("/connect");
    expect(text).toContain("Unknown command /frobnicate");
  });

  it("accepts commands typed with the program's name, and says when you're already in", async () => {
    const { text, calls } = await session([
      "validationroom doctor",
      "npx validationroom verify",
      "VR init",
      "shell",
      "validationroom shell",
      "npx validationroom",
      "/exit",
    ]);
    expect(calls).toEqual(["doctor", "verify", "init"]);
    expect(text.match(/You're already in ValidationRoom/g)).toHaveLength(3);
    expect(text).not.toContain("isn't a ValidationRoom command");
  });

  it("points out terminal commands typed into the session", async () => {
    const { text } = await session(["gh secret set X", "/exit"]);
    expect(text).toContain("type /exit first");
  });

  it("shows which models are connected without showing keys", async () => {
    const { text } = await session(["/models", "/exit"], {
      OPENROUTER_API_KEY: "sk-or-1234567890abcd",
    });
    expect(text).toContain("OpenRouter (free models)");
    expect(text).toContain("…abcd");
    expect(text).not.toContain("sk-or-1234567890abcd");
    expect(text).toContain("never decide a result");
  });

  it("saves a key with /connect", async () => {
    const dir = tempDir();
    const { text } = await session(["/connect", "4", "sk-or-secret-key-9999", "/exit"], {
      VR_CONFIG_DIR: dir,
    });
    expect(text).toContain("Saved the OpenRouter key (…9999)");
    expect(text).not.toContain("sk-or-secret-key-9999");
    expect(loadCredentials({ VR_CONFIG_DIR: dir })).toEqual({
      OPENROUTER_API_KEY: "sk-or-secret-key-9999",
    });
  });

  it("doesn't echo a pasted key on a terminal", async () => {
    const dir = tempDir();
    const { text } = await session(
      ["/connect", "1", "sk-ant-terminal-secret-4321", "/exit"],
      { VR_CONFIG_DIR: dir },
      true,
    );
    expect(text).toContain("Saved the Anthropic key (…4321)");
    expect(text).not.toContain("sk-ant-terminal-secret");
  });

  it("moves between app folders with /cd", async () => {
    const start = process.cwd();
    const folder = realpathSync(tempDir());
    try {
      const { text } = await session([`/cd ${folder}`, "/cd", "/cd /no/such/folder", "/exit"]);
      expect(text).toContain(`Now testing ${folder}`);
      expect(text).toContain(`Testing ${folder}`);
      expect(text).toContain("No folder at /no/such/folder.");
    } finally {
      process.chdir(start);
    }
  });

  it("shows the last run with /report, or says there isn't one", async () => {
    const start = process.cwd();
    const folder = realpathSync(tempDir());
    try {
      process.chdir(folder);
      const none = await session(["/report", "/exit"]);
      expect(none.text).toContain("No run here yet. Use /verify first.");

      mkdirSync(join(folder, ".validationroom"));
      writeFileSync(
        join(folder, ".validationroom", "receipt.json"),
        JSON.stringify({ results: [{ rule: "notes-owner-only", outcome: "proven_fail", detail: "vr_b read vr_a's note." }] }),
      );
      writeFileSync(join(folder, "validationroom.yaml"), "version: '0.1'\n");
      const shown = await session(["/report", "/exit"], {}, false, {
        readContract: () => ({
          version: "0.1",
          app: { name: "notes" },
          rules: [
            {
              id: "notes-owner-only",
              type: "isolation",
              table: "public.notes",
              owner: "user_id",
              operations: ["select"],
              plain: "People only see their own notes.",
            },
          ],
        }),
      });
      expect(shown.text).toContain("People only see their own notes");
      expect(shown.text).toContain("Full report: .validationroom/report.md");
    } finally {
      process.chdir(start);
    }
  });

  it("runs /init, /start, /passport and /repos through the commands it's given", async () => {
    const start = process.cwd();
    const folder = realpathSync(tempDir());
    const seen: string[] = [];
    try {
      const { text, calls } = await session(
        ["/init --no-ai", "/start", "/passport", "/repos me/app", "/exit"],
        {},
        false,
        {
          start: async (where, write) => {
            seen.push(`start ${where}`);
            write("All 2 migrations applied as written.");
            return true;
          },
          passport: (argv, _env, write) => {
            seen.push(argv.join(" "));
            write("Passport for notes");
            return 0;
          },
          repos: async (argv) => {
            seen.push(argv.join(" "));
            return folder;
          },
        },
      );
      expect(calls).toEqual(["init --no-ai"]);
      expect(seen).toEqual([`start ${start}`, "passport", "repos me/app"]);
      expect(text).toContain("All 2 migrations applied as written.");
      expect(text).toContain("Passport for notes");
      expect(text).toContain(`Now testing ${folder}`);
    } finally {
      process.chdir(start);
    }
  });

  it("says when a build has no passport or repo picker", async () => {
    const { text } = await session(["/passport", "/repos", "/exit"]);
    expect(text).toContain("The passport isn't available in this build.");
    expect(text).toContain("Repo picking isn't available in this build.");
  });

  it("prints a command's error and carries on", async () => {
    const { text, code } = await session(["/doctor", "/exit"], {}, false, {
      doctor: async () => {
        throw new Error("Docker isn't running.");
      },
    });
    expect(text).toContain("Docker isn't running.");
    expect(code).toBe(0);
  });

  it("says how many vendors check each other with /models", async () => {
    const none = await session(["/models", "/exit"]);
    expect(none.text).toContain("No AI model. The rules come from the app's own structure.");
    expect(none.text).toContain("/connect");
    const two = await session(["/models", "/exit"], {
      ANTHROPIC_API_KEY: "sk-ant-test-1111",
      OPENAI_API_KEY: "sk-test-2222",
    });
    expect(two.text).toContain("2 AI vendors, ");
    expect(two.text).toContain("Each checks the other's rules.");
  });

  it("changes nothing when /connect is cancelled or given no key", async () => {
    const dir = tempDir();
    const cancelled = await session(["/connect", "", "/exit"], { VR_CONFIG_DIR: dir });
    expect(cancelled.text).toContain("Nothing changed.");
    const empty = await session(["/connect", "1", "", "/exit"], { VR_CONFIG_DIR: dir });
    expect(empty.text).toContain("Nothing changed.");
    expect(loadCredentials({ VR_CONFIG_DIR: dir })).toEqual({});
  });

  it("refuses what is plainly not a key, and saves nothing", async () => {
    const dir = tempDir();
    const { text } = await session(["/connect", "4", "4", "/exit"], { VR_CONFIG_DIR: dir });
    expect(text).toContain("That doesn't look like a key, so nothing changed.");
    expect(loadCredentials({ VR_CONFIG_DIR: dir })).toEqual({});
  });

  it("counts every saved key after /connect, not only the new one", async () => {
    const dir = tempDir();
    saveCredential({ VR_CONFIG_DIR: dir }, "ANTHROPIC_API_KEY", "sk-ant-earlier-saved-key-1111");
    const { text } = await session(["/connect", "4", "sk-or-secret-key-9999", "/exit"], {
      VR_CONFIG_DIR: dir,
    });
    expect(text).toContain("Anthropic  · key saved");
    expect(text).not.toContain("One AI model, from OpenRouter");
    expect(text).toContain("Anthropic");
    expect(text).toContain("/disconnect removes it");
  });

  it("removes a saved key with /disconnect", async () => {
    const dir = tempDir();
    saveCredential({ VR_CONFIG_DIR: dir }, "ANTHROPIC_API_KEY", "sk-ant-earlier-saved-key-1111");
    saveCredential({ VR_CONFIG_DIR: dir }, "OPENROUTER_API_KEY", "sk-or-secret-key-9999");
    const cancelled = await session(["/disconnect", "", "/exit"], { VR_CONFIG_DIR: dir });
    expect(cancelled.text).toContain("OpenRouter (…9999)");
    expect(cancelled.text).not.toContain("sk-or-secret-key-9999");
    expect(cancelled.text).toContain("Nothing changed.");
    const removed = await session(["/disconnect", "2", "/exit"], { VR_CONFIG_DIR: dir });
    expect(removed.text).toContain("Removed the saved OpenRouter key.");
    expect(loadCredentials({ VR_CONFIG_DIR: dir })).toEqual({
      ANTHROPIC_API_KEY: "sk-ant-earlier-saved-key-1111",
    });
    const none = await session(["/disconnect", "/exit"], { VR_CONFIG_DIR: tempDir() });
    expect(none.text).toContain("No key is saved");
  });

  it("ends when input ends, as Ctrl-D does", async () => {
    const { code, text } = await session(["/doctor"]);
    expect(code).toBe(0);
    expect(text).toContain("Bye.");
  });
});

describe("credentials", () => {
  it("writes a file only the user can read, and fills only missing keys", () => {
    const dir = tempDir();
    const path = saveCredential({ VR_CONFIG_DIR: dir }, "ANTHROPIC_API_KEY", "saved-key");
    if (process.platform !== "win32") {
      expect(statSync(path).mode & 0o777).toBe(0o600);
    }
    const filled = withCredentials({ VR_CONFIG_DIR: dir });
    expect(filled.env["ANTHROPIC_API_KEY"]).toBe("saved-key");
    expect(filled.fromSaved).toEqual(["ANTHROPIC_API_KEY"]);
    const kept = withCredentials({ VR_CONFIG_DIR: dir, ANTHROPIC_API_KEY: "from-env" });
    expect(kept.env["ANTHROPIC_API_KEY"]).toBe("from-env");
  });

  it("masks keys", () => {
    expect(maskKey("short")).toBe("set");
    expect(maskKey("sk-ant-0123456789")).toBe("…6789");
  });
});

describe("suggestCommand", () => {
  it("always suggests /verify for the words people use for running the checks", () => {
    for (const word of ["/validate", "/test", "/check", "/run", "/VALIDATE"]) {
      expect(suggestCommand(word)).toBe("/verify");
    }
  });

  it("suggests the nearest command within three edits", () => {
    expect(suggestCommand("/verfy")).toBe("/verify");
    expect(suggestCommand("/dcotor")).toBe("/doctor");
    expect(suggestCommand("/pasport")).toBe("/passport");
  });

  it("suggests nothing for a word far from every command", () => {
    expect(suggestCommand("/frobnicate")).toBeUndefined();
  });
});

describe("runShell unknown commands", () => {
  it("offers the nearest command", async () => {
    const { text } = await session(["/verfy", "/validate", "/frobnicate", "/exit"]);
    expect(text).toContain("Unknown command /verfy. Did you mean /verify? Type /help for the list.");
    expect(text).toContain("Unknown command /validate. Did you mean /verify?");
    expect(text).toContain("Unknown command /frobnicate. Type /help for the list.");
  });
});
