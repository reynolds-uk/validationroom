// Copies the repository's SPEC.md into the web app so the /spec page can render it.
// The repository file stays the source of truth; the copy is generated and ignored by git.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(appDir, "../../SPEC.md");
const target = resolve(appDir, "content/spec.md");

const text = await readFile(source, "utf-8");
await mkdir(dirname(target), { recursive: true });
await writeFile(target, text, "utf-8");

console.log(`Copied SPEC.md to ${target}`);
