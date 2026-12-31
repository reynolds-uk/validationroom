import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAP_FILE } from "./access-map.js";
import { answers } from "./app-process.js";
import { runMap } from "./map-command.js";
import type { Style } from "./style.js";

// `validationroom demo`: a small app of ours loses its sign-in check, and the
// map says so. Nothing is acted out. The app runs, its code is changed, and each
// answer comes from the same code as `validationroom map`. It works on a copy in
// a temporary folder and reads nothing of the person's own.

type Write = (line: string) => void;

export interface DemoOptions {
  write: Write;
  style: Style;
  /** Waits for the person before each change. False when they'd rather stop. Left out when nobody is at a terminal. */
  pause?: (question: string) => Promise<boolean>;
}

/** The lines an edit takes out, as they are in the app. */
const CHECK = [
  "    // The check this example is about: notes are for a signed-in user.",
  "    if (!signedIn && !open) {",
  '      return send(res, 401, { error: "sign in first" });',
  "    }",
];

function appFile(name: string): string {
  // Beside this file once built, and in the example when run from source.
  const built = fileURLToPath(new URL(`./demo/${name}`, import.meta.url));
  return existsSync(built) ? built : fileURLToPath(new URL(`../../../examples/release-gate/${name}`, import.meta.url));
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function runDemo(options: DemoOptions): Promise<number> {
  const { write, style, pause } = options;
  const folder = mkdtempSync(join(tmpdir(), "validationroom-demo-"));
  const code = join(folder, "server.js");
  let app: ChildProcess | undefined;

  const stopApp = async (): Promise<void> => {
    const old = app;
    if (old !== undefined && old.exitCode === null && old.signalCode === null) {
      const gone = new Promise((resolve) => old.once("exit", resolve));
      old.kill();
      await gone;
    }
  };
  const cleanUp = (): void => {
    app?.kill();
    // Windows can hold on to a folder for a moment after the app in it stops.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  process.once("exit", cleanUp);

  try {
    // One kind of line ending, whichever the copy came with.
    const right = readFileSync(appFile("server.js"), "utf-8").replaceAll("\r\n", "\n");
    writeFileSync(code, right);
    copyFileSync(appFile(MAP_FILE), join(folder, MAP_FILE));
    writeFileSync(join(folder, "package.json"), '{ "name": "notes", "private": true, "type": "module" }\n');
    const wrong = right.replace(`${CHECK.join("\n")}\n`, "");
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;

    /** Runs the app as its code now is. */
    const restart = async (): Promise<void> => {
      await stopApp();
      app = spawn(process.execPath, [code], { cwd: folder, env: { ...process.env, PORT: String(port), LEAVE_NOTES_OPEN: "" }, stdio: "ignore" });
      const until = Date.now() + 10_000;
      while (!(await answers(url, 1000))) {
        if (Date.now() > until || app.exitCode !== null) {
          throw new Error("The demo's app didn't start.");
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    const map = () =>
      runMap(["map", "--check", "--app-dir", folder, "--app-url", url], {
        env: {},
        write: (line) => write(line.length === 0 ? "" : `  ${line}`),
        style,
      });
    const step = (text: string): void => {
      write("");
      write(style.bold(text));
      write("");
    };
    /** False when the person would rather stop here. */
    const goOn = async (question: string): Promise<boolean> => {
      if (pause === undefined) {
        return true;
      }
      write("");
      return pause(question);
    };

    write("This is a small notes app with made-up data, in a temporary folder on your machine.");
    write("The notes are for people who have signed in. ValidationRoom asks for them as a stranger.");

    step("1. The app as it should be");
    await restart();
    const before = await map();

    if (!(await goOn("Press Enter to take the sign-in check out, as an AI's edit might."))) {
      return 0;
    }
    step("2. An edit takes four lines out of server.js");
    writeFileSync(code, wrong);
    CHECK.forEach((line) => write(style.red(`  - ${line.slice(4)}`)));
    write("");
    write("  Nothing looks different to somebody who has signed in.");
    write("");
    await restart();
    const during = await map();

    if (!(await goOn("Press Enter to put the check back."))) {
      return 0;
    }
    step("3. The check goes back");
    writeFileSync(code, right);
    await restart();
    const after = await map();

    if (wrong === right || before !== 0 || during !== 1 || after !== 0) {
      write("");
      write("That isn't what the demo should show. Please tell us: https://github.com/reynolds-uk/validationroom/issues");
      return 2;
    }
    step("Now try your own app");
    write("  Start it, then in its folder run:");
    write("");
    write(`    ${style.green("npx validationroom map")}`);
    write("");
    write("  You tick what is meant to be open. After that, you and your coding agent hear when");
    write("  something else opens up. It is free, runs on your machine and needs no account or AI key.");
    return 0;
  } finally {
    process.removeListener("exit", cleanUp);
    await stopApp();
    cleanUp();
  }
}
