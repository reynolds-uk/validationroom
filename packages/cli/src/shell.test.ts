import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadCredentials, maskKey, saveCredential, withCredentials } from "./credentials.js";
import { runShell, type ShellCommands } from "./shell.js";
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
) {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = "";
  output.on("data", (chunk: Buffer) => {
    text += chunk.toString();
  });
  const fake = commands();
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
    expect(text).toContain("Saved OPENROUTER_API_KEY (…9999)");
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
    expect(text).toContain("Saved ANTHROPIC_API_KEY (…4321)");
    expect(text).not.toContain("sk-ant-terminal-secret");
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
