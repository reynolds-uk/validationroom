import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import type { AppModel } from "../types/app-model.js";
import type { Rule } from "../types/contract.js";
import { failedObservation, makeObservation } from "./observation.js";
import type { ProbeCase, ProbePlugin, RuleJudgement } from "./types.js";

// The client_secrets rule: no secret key is written into the app's code or
// reaches the browser. It reads the app's files on this machine and nothing
// else: the built browser bundle when the app has been built here, and the
// source files git tracks. It looks for keys by their shape (a Supabase key
// whose role is service_role, sb_secret_ keys, live Stripe keys, AI and cloud
// keys, private key blocks) and for environment variables with a browser
// prefix whose name says they are secret, since Next.js and Vite copy those
// into the bundle. A key's value is never recorded: findings carry the kind
// of key, the file and the line.
//
// A key written into any tracked file fails the rule, wherever it runs: it is
// in the repo for anyone who can read it. A browser variable named as a secret
// fails only in code that runs in the browser. Supabase's local demo keys
// (issuer supabase-demo) are public, so they don't count in the source; in a
// built bundle they do, since the same build would ship the real key.

export type SecretPlace = "browser bundle" | "browser code" | "server code" | "served script";

export interface SecretFinding {
  /** What was found, such as "Supabase service-role key" or "browser variable VITE_STRIPE_SECRET". */
  kind: string;
  /** Path relative to the app folder, with forward slashes. */
  file: string;
  line: number;
  place: SecretPlace;
  /** True when the key itself is written in the file, not only named. */
  written?: boolean;
}

export interface SecretScan {
  /** Files read from the built browser bundle. */
  bundleFiles: number;
  /** Source files read. */
  sourceFiles: number;
  /** Scripts fetched from the running app's front page, when it was running. */
  servedFiles?: number;
  /** Set when the running app's front page couldn't be fetched, and why. */
  servedNote?: string;
  findings: SecretFinding[];
}

/** The most scripts read from the running app, and the most bytes across them. */
export const MAX_SERVED_FILES = 40;
export const MAX_SERVED_BYTES = 5 * 1024 * 1024;

/**
 * True for a finding a stranger could use: a key written into a tracked file
 * wherever it runs, or one the browser is given. A variable only named in
 * server code is neither.
 */
export function isExposed(finding: SecretFinding): boolean {
  return finding.place !== "server code" || finding.written === true;
}

/** Same-origin script addresses in a page, in order, without duplicates. */
export function scriptSources(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const found: string[] = [];
  for (const match of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const url = new URL(match[1] ?? "", base);
      const path = `${url.pathname}${url.search}`;
      if (url.origin === base.origin && !found.includes(path)) {
        found.push(path);
      }
    } catch {
      // Not an address.
    }
  }
  return found;
}

/**
 * Reads the scripts the running app's front page loads, as an anonymous
 * visitor would get them. Only addresses on the app itself (the client given
 * can't call anything else), at most MAX_SERVED_FILES files and
 * MAX_SERVED_BYTES bytes. Values are not kept.
 */
export async function scanServedScripts(
  http: { baseUrl: string; request: (input: { path: string; headers?: Record<string, string> }) => Promise<{ status: number; body: string }> },
): Promise<{ files: number; findings: SecretFinding[]; note?: string }> {
  let page;
  try {
    page = await http.request({ path: "/", headers: { Accept: "text/html" } });
  } catch {
    return { files: 0, findings: [], note: "the app wasn't running, so its scripts weren't read" };
  }
  if (page.status >= 400) {
    return { files: 0, findings: [], note: `its front page answered HTTP ${page.status}, so its scripts weren't read` };
  }
  const findings: SecretFinding[] = [];
  let files = 0;
  let bytes = 0;
  for (const path of scriptSources(page.body, http.baseUrl).slice(0, MAX_SERVED_FILES)) {
    let script;
    try {
      script = await http.request({ path, headers: { Accept: "*/*" } });
    } catch {
      continue;
    }
    bytes += script.body.length;
    if (script.status >= 400 || bytes > MAX_SERVED_BYTES) {
      continue;
    }
    files += 1;
    for (const hit of [...secretsIn(script.body), ...secretBrowserVariables(script.body)]) {
      findings.push({ ...hit, file: path.split("?")[0] ?? path, place: "served script" });
    }
  }
  return { files, findings };
}

const SHAPES: { kind: string; pattern: RegExp }[] = [
  { kind: "Supabase secret key", pattern: /\bsb_secret_[A-Za-z0-9_-]{20,}/g },
  { kind: "Stripe live secret key", pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
  { kind: "Anthropic API key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { kind: "OpenAI API key", pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/g },
  { kind: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})/g },
  { kind: "private key", pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/g },
];

const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;

const BROWSER_VARIABLE =
  /(?:process\.env|import\.meta\.env)\.((?:NEXT_PUBLIC_|VITE_|PUBLIC_|EXPO_PUBLIC_|REACT_APP_)[A-Z0-9_]+)/g;
const SECRET_NAME = /SERVICE_ROLE|SECRET|PRIVATE_KEY|PASSWORD/;

const TEXT_FILE = /\.(?:[cm]?[jt]sx?|html?|css|json|vue|svelte|astro)$/;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 20_000;

/** Folders whose files a browser downloads, by framework. */
const BUNDLE_FOLDERS = [
  join(".next", "static"),
  join(".output", "public"),
  "dist",
  "build",
  "out",
];

const SKIP_FOLDERS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".output",
  ".validationroom",
  ".vercel",
  ".turbo",
  "coverage",
  "dist",
  "build",
  "out",
]);

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

/** The project folder: the given folder, or the one above an app/ or src/app/ folder. */
export function projectFolder(appDir: string): string {
  let dir = appDir;
  for (let up = 0; up < 2; up += 1) {
    if (existsSync(join(dir, "package.json"))) {
      return dir;
    }
    dir = dirname(dir);
  }
  return appDir;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function walk(dir: string, out: string[], skip: (name: string, parent: string) => boolean): void {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) {
      return;
    }
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip(entry.name, dir)) {
        walk(path, out, skip);
      }
    } else if (entry.isFile() && TEXT_FILE.test(entry.name) && !entry.name.endsWith(".map")) {
      out.push(path);
    }
  }
}

function readText(path: string): string | undefined {
  try {
    if (statSync(path).size > MAX_FILE_BYTES) {
      return undefined;
    }
    return readFileSync(path, "utf-8");
  } catch {
    return undefined;
  }
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) {
    line += 1;
  }
  return line;
}

function jwtRole(payload: string): string | undefined {
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as unknown;
    if (typeof decoded === "object" && decoded !== null) {
      const role = (decoded as Record<string, unknown>)["role"];
      return typeof role === "string" ? role : undefined;
    }
  } catch {
    // Not a JSON payload.
  }
  return undefined;
}

function jwtIssuer(payload: string): string | undefined {
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8")) as unknown;
    const iss = (decoded as Record<string, unknown> | null)?.["iss"];
    return typeof iss === "string" ? iss : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The secret keys in one file's text, as kind and line. Values are not kept.
 * With skipDemoKeys, Supabase's public local demo keys are left out.
 */
export function secretsIn(
  text: string,
  options: { skipDemoKeys?: boolean } = {},
): { kind: string; line: number }[] {
  const found: { kind: string; line: number }[] = [];
  for (const { kind, pattern } of SHAPES) {
    for (const match of text.matchAll(pattern)) {
      found.push({ kind, line: lineAt(text, match.index ?? 0) });
    }
  }
  for (const match of text.matchAll(JWT)) {
    const payload = match[1] ?? "";
    if (options.skipDemoKeys === true && jwtIssuer(payload) === "supabase-demo") {
      continue;
    }
    if (jwtRole(payload) === "service_role") {
      found.push({ kind: "Supabase service-role key", line: lineAt(text, match.index ?? 0) });
    }
  }
  return found;
}

/** Browser-prefixed environment variables whose names say they hold a secret. */
export function secretBrowserVariables(text: string): { kind: string; line: number }[] {
  const found: { kind: string; line: number }[] = [];
  for (const match of text.matchAll(BROWSER_VARIABLE)) {
    const name = match[1] ?? "";
    if (SECRET_NAME.test(name)) {
      found.push({ kind: `browser variable ${name}`, line: lineAt(text, match.index ?? 0) });
    }
  }
  return found;
}

/**
 * Whether a source file only runs on the server: API and server folders,
 * route handlers, middleware, *.server.* files, config, Supabase functions,
 * and files marked "use server", "server-only" or holding TanStack server
 * code. When unsure, a file counts as server code, so a finding there is
 * reported but never decides the rule.
 */
export function isServerFile(file: string, text: string): boolean {
  const path = toPosix(file);
  const name = path.slice(path.lastIndexOf("/") + 1);
  // Only files under the usual front-end folders can end up in the browser;
  // scripts and config at the top level, or in other folders, run in Node.
  if (!/^(?:src|app|pages|components|lib|hooks|utils|public|client)\//.test(path)) {
    return true;
  }
  if (/(?:^|\/)(?:api|server|functions|scripts)\//.test(path)) {
    return true;
  }
  if (/\.server\.[cm]?[jt]sx?$/.test(name) || /\.config\.[cm]?[jt]s$/.test(name)) {
    return true;
  }
  if (/^(?:route|middleware|instrumentation)\.[cm]?[jt]s$/.test(name)) {
    return true;
  }
  return (
    /^\s*["']use server["']/m.test(text) ||
    /import\s+["']server-only["']/.test(text) ||
    text.includes("createServerFn(") ||
    /\bserver\s*:\s*\{/.test(text)
  );
}

/**
 * The files git tracks in the folder, relative to it, or undefined when it
 * isn't a git checkout (then every file counts).
 */
export function trackedFiles(root: string): Set<string> | undefined {
  if (!existsSync(join(root, ".git"))) {
    return undefined;
  }
  try {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return new Set(out.split("\0").filter((name) => name.length > 0));
  } catch {
    return undefined;
  }
}

/** Reads the app's built browser bundle, if any, and the source files git tracks. */
export function scanClientSecrets(appDir: string): SecretScan {
  const root = projectFolder(appDir);
  const findings: SecretFinding[] = [];
  let bundleFiles = 0;
  let sourceFiles = 0;

  for (const folder of BUNDLE_FOLDERS) {
    const dir = join(root, folder);
    if (!isDirectory(dir)) {
      continue;
    }
    const files: string[] = [];
    // A server build sits beside the client one in some frameworks.
    walk(dir, files, (name) => name === "server" || name === "node_modules");
    for (const file of files) {
      const text = readText(file);
      if (text === undefined) {
        continue;
      }
      bundleFiles += 1;
      for (const hit of secretsIn(text)) {
        findings.push({ ...hit, file: toPosix(relative(root, file)), place: "browser bundle" });
      }
    }
  }

  const tracked = trackedFiles(root);
  const sources: string[] = [];
  // The top-level supabase/ folder holds migrations and edge functions, which
  // never reach the browser; src/integrations/supabase/ does.
  walk(
    root,
    sources,
    (name, parent) =>
      SKIP_FOLDERS.has(name) || name.startsWith(".") || (parent === root && name === "supabase"),
  );
  for (const file of sources) {
    const text = readText(file);
    if (text === undefined) {
      continue;
    }
    const rel = toPosix(relative(root, file));
    if (tracked !== undefined && !tracked.has(rel)) {
      continue;
    }
    sourceFiles += 1;
    const place: SecretPlace = isServerFile(rel, text) ? "server code" : "browser code";
    for (const hit of secretsIn(text, { skipDemoKeys: true })) {
      findings.push({ ...hit, file: rel, place, written: true });
    }
    for (const hit of secretBrowserVariables(text)) {
      findings.push({ ...hit, file: rel, place });
    }
  }

  findings.sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.kind.localeCompare(b.kind),
  );
  return { bundleFiles, sourceFiles, findings };
}

function isScan(value: unknown): value is SecretScan {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as Record<string, unknown>)["findings"])
  );
}

function describeFinding(finding: SecretFinding): string {
  const where =
    finding.place === "server code" ? "written into a server-side file" : finding.place;
  return `${finding.kind} in ${finding.file}, line ${finding.line} (${where})`;
}

export const clientSecretsPlugin: ProbePlugin = {
  id: "vr/client-secrets",
  version: "0.3.0",
  handles: ["client_secrets"],
  permissions: { targets: ["app-files", "app-http"], needsServiceRole: false },

  plan(rule: Rule, _model: AppModel): ProbeCase[] {
    if (rule.type !== "client_secrets") {
      return [];
    }
    return [
      {
        id: "client-secrets:app",
        rule: rule.id,
        persona: "anon",
        description: "Read the browser bundle and source for secret keys",
        params: {},
      },
    ];
  },

  async run(probeCase, context) {
    const request = "Read the app's browser bundle and source on this machine";
    if (context.files === undefined) {
      return failedObservation(probeCase, "read", request, "This run had no app folder to read.");
    }
    const scan = scanClientSecrets(context.files.appDir);
    // The scripts the running app serves, as a visitor gets them. The app being
    // off is not a failure: the files on disk were still read.
    let served: Awaited<ReturnType<typeof scanServedScripts>>;
    try {
      served = await scanServedScripts(context.http.as("anon"));
    } catch {
      served = { files: 0, findings: [] };
    }
    const full: SecretScan = {
      ...scan,
      servedFiles: served.files,
      ...(served.note === undefined ? {} : { servedNote: served.note }),
      findings: [...scan.findings, ...served.findings].sort(
        (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.kind.localeCompare(b.kind),
      ),
    };
    return makeObservation({ probeCase, operation: "read", request, status: 200, body: full });
  },

  judge(rule: Rule, observations): RuleJudgement {
    if (rule.type !== "client_secrets") {
      return { outcome: "not_tested", reason: "The plugin only judges client_secrets rules." };
    }
    const observation = observations[0];
    if (observation === undefined) {
      return { outcome: "not_tested", reason: "No probe cases ran." };
    }
    if (observation.error !== undefined || !isScan(observation.body)) {
      return { outcome: "not_tested", reason: observation.error ?? "No scan result." };
    }
    const scan = observation.body;
    if (scan.bundleFiles + scan.sourceFiles + (scan.servedFiles ?? 0) === 0) {
      return { outcome: "not_tested", reason: "No source files or browser bundle were found." };
    }

    // A key written into a tracked file fails wherever it is; a browser
    // variable named as a secret fails only where the browser gets it.
    const failing = scan.findings.filter(isExposed);
    const server = scan.findings.filter((finding) => !failing.includes(finding));
    const served = scan.servedFiles ?? 0;
    const servedText =
      served > 0
        ? ` Read ${served} ${served === 1 ? "script" : "scripts"} from the running app.`
        : scan.servedNote === undefined
          ? ""
          : ` The running app's scripts weren't read: ${scan.servedNote}.`;
    const read =
      (scan.bundleFiles > 0
        ? `Read ${scan.bundleFiles} built browser files and ${scan.sourceFiles} source files.`
        : `Read ${scan.sourceFiles} source files. The app hasn't been built here, so its browser bundle wasn't read.`) +
      servedText;
    const serverNote =
      server.length === 0
        ? ""
        : ` Named in code that runs on the server, where the browser doesn't get it: ${server
            .slice(0, 5)
            .map(describeFinding)
            .join("; ")}${server.length > 5 ? `, and ${server.length - 5} more` : ""}.`;

    if (failing.length > 0) {
      return {
        outcome: "proven_fail",
        detail:
          `${failing.length === 1 ? "A secret was found" : `${failing.length} secrets were found`}: ` +
          `${failing.slice(0, 10).map(describeFinding).join("; ")}` +
          `${failing.length > 10 ? `, and ${failing.length - 10} more` : ""}. ` +
          `The values aren't shown. A key written into the code is readable by anyone who can ` +
          `read the repo; rotate it in the provider's dashboard as well as removing it. ${read}${serverNote}`,
        evidence_case: observation.case,
      };
    }
    return { outcome: "not_reproduced", detail: `No secret key found. ${read}${serverNote}` };
  },
};
