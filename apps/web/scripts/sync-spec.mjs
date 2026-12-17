// Copies repository documents into the web app at build time: SPEC.md for the
// /spec page, and the guides that the docs section and /llms-full.txt show. The repository
// files stay the source of truth; the copies are generated and ignored by git.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoDir = resolve(appDir, "../..");

const copies = [
  ["SPEC.md", "content/spec.md"],
  ["docs/checks.md", "content/checks.md"],
  ["docs/mcp.md", "content/mcp.md"],
  ["docs/vercel.md", "content/vercel.md"],
  ["docs/receipt-format.md", "content/receipt-format.md"],
  ["action/README.md", "content/action.md"],
];

for (const [from, to] of copies) {
  const target = resolve(appDir, to);
  const text = await readFile(resolve(repoDir, from), "utf-8");
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text, "utf-8");
  console.log(`Copied ${from} to ${target}`);
}
