import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { codeOnly, routeKey, type AppModel, type Contract, type OwnershipRule } from "@validationroom/core";

// Drafts what an ownership rule needs from the app's own code: how to sign in,
// and what to send to make a record. All of it is a guess read by pattern, and
// a wrong guess can't pass: the run's first step is one user making a record
// and reading it back, and when that fails the rule is not tested and says why.
// The owner is always asked before a rule is added. No source is executed.

export type AuthBlock = NonNullable<Contract["auth"]>;

const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage", "public", "static", "vendor"]);
const CODE = /\.(?:[cm]?[jt]sx?)$/;
const MOST_FILES = 3000;

const escapeForRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function read(path: string): string {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return "";
  }
}

/** True when any source file holds the pattern. */
function anySource(dir: string, pattern: RegExp): boolean {
  const folders = [dir];
  let looked = 0;
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith(".")) {
          folders.push(path);
        }
      } else if (CODE.test(entry.name)) {
        looked += 1;
        if (looked > MOST_FILES) {
          return false;
        }
        if (pattern.test(codeOnly(read(path)))) {
          return true;
        }
      }
    }
  }
  return false;
}

/** A route's file as text. Discovery names it from the project folder or from its routes folder. */
function routeSource(dir: string, file: string | undefined): string {
  const places = file === undefined ? [] : [file, join("app", file), join("src", "app", file)];
  const found = places.map((place) => join(dir, place)).find((path) => existsSync(path));
  return found === undefined ? "" : read(found);
}

function dependencies(dir: string): Set<string> {
  try {
    const pkg = JSON.parse(read(join(dir, "package.json"))) as Record<string, object | undefined>;
    return new Set(Object.keys({ ...pkg["dependencies"], ...pkg["devDependencies"] }));
  } catch {
    return new Set();
  }
}

const EXTRA_NAME = { name: "ValidationRoom Test" };

/**
 * How to sign in to this app, when the code makes it plain: Better Auth with
 * email and password, or a pair of routes named for signing up and signing in.
 */
export function draftAuth(model: AppModel, dir: string): AuthBlock | undefined {
  if (dependencies(dir).has("better-auth") && anySource(dir, /emailAndPassword\s*:/)) {
    return {
      sign_up: "POST /api/auth/sign-up/email",
      sign_in: "POST /api/auth/sign-in/email",
      extra: EXTRA_NAME,
    };
  }
  const posts = model.api_routes
    .filter((route) => route.methods.includes("POST") && !route.path.includes("*"))
    .map((route) => route.path);
  const named = (pattern: RegExp): string | undefined => {
    const hits = posts.filter((path) => pattern.test(path.split("/").at(-1) ?? ""));
    return hits.length === 1 ? hits[0] : undefined;
  };
  const signUp = named(/^(?:sign-?up|register|create-account)$/i);
  const signIn = named(/^(?:sign-?in|log-?in)$/i);
  if (signUp === undefined || signIn === undefined) {
    return undefined;
  }
  const route = model.api_routes.find((item) => item.path === signUp);
  const fields = bodyFields(routeSource(dir, route?.file), "POST", signUp);
  const find = (pattern: RegExp): string | undefined => fields.find(({ name }) => pattern.test(name))?.name;
  const email = find(/^(?:e-?mail(?:_?address)?|username|user_?name|login)$/i) ?? "email";
  const password = find(/^(?:password|pass|pwd)$/i) ?? "password";
  const extra = Object.fromEntries(
    fields
      .filter(({ name, optional }) => name !== email && name !== password && !optional)
      .map(({ name, kind }) => [name, sample(name, kind, "ValidationRoom Test", /confirm|repeat|again/i.test(name))])
      .filter((entry): entry is [string, unknown] => entry[1] !== undefined),
  );
  return {
    sign_up: `POST ${signUp}`,
    sign_in: `POST ${signIn}`,
    ...(email === "email" && password === "password" ? {} : { fields: { email, password } }),
    ...(Object.keys(extra).length === 0 ? {} : { extra }),
  };
}

interface Field {
  name: string;
  kind: "text" | "number" | "boolean" | "list" | "other" | "unknown";
  optional: boolean;
  /** The first allowed value of an enum. */
  value?: string;
}

/** The part of a file that handles one method on one path. */
function handlerOf(code: string, method: string, path: string): string {
  const own = new RegExp(
    String.raw`export\s+(?:async\s+function\s+${method}\b|function\s+${method}\b|const\s+${method}\s*[=:])`,
  ).exec(code);
  if (own !== null) {
    const rest = code.slice(own.index + own[0].length);
    const next = /\nexport\s/.exec(rest);
    return rest.slice(0, next?.index ?? rest.length);
  }
  // A server file with many routes: from this route's own line to the next route.
  const names = escapeForRegExp(path);
  const hits = [...code.matchAll(new RegExp(String.raw`["'\x60]${names}["'\x60]`, "g"))];
  const verb = new RegExp(String.raw`\.${method.toLowerCase()}\s*\(\s*$|["']${method}["']`);
  for (const hit of hits) {
    const lineStart = code.lastIndexOf("\n", hit.index) + 1;
    const lineEnd = code.indexOf("\n", hit.index);
    const line = code.slice(lineStart, lineEnd === -1 ? code.length : lineEnd);
    if (verb.test(code.slice(lineStart, hit.index)) || verb.test(line)) {
      const rest = code.slice(hit.index + hit[0].length);
      const next = /\n\s*(?:[\w$]+\.(?:get|post|put|patch|delete|all)\s*\(\s*["'\x60]\/|(?:else\s+)?if\s*\([^\n]*(?:pathname|url|path)\s*(?:===?|\.match))/.exec(rest);
      return rest.slice(0, Math.min(next?.index ?? rest.length, 4000));
    }
  }
  return "";
}

function kindOf(zod: string): Field["kind"] {
  const first = /^\s*(?:z|v|t|Type)\s*\.\s*(?:coerce\s*\.\s*)?(\w+)/.exec(zod)?.[1]?.toLowerCase() ?? "";
  if (["string", "email", "url", "uuid", "iso", "enum", "picklist", "literal"].includes(first)) {
    return "text";
  }
  if (["number", "int", "bigint", "integer"].includes(first)) {
    return "number";
  }
  return first === "boolean" ? "boolean" : first === "array" ? "list" : "other";
}

/** The text between the bracket at `open` and its partner. */
function inside(code: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if ("({[".includes(code[i] as string)) {
      depth += 1;
    } else if (")}]".includes(code[i] as string)) {
      depth -= 1;
      if (depth === 0) {
        return code.slice(open + 1, i);
      }
    }
  }
  return "";
}

/** Splits on commas that aren't inside brackets or quotes. */
function parts(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string;
    if (quote.length > 0) {
      if (char === "\\") {
        i += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if ("({[".includes(char)) {
      depth += 1;
    } else if (")}]".includes(char)) {
      depth -= 1;
    } else if (char === "," && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** The JSON fields one route reads from its request body, as far as the code shows them. */
export function bodyFields(source: string, method: string, path: string): Field[] {
  const code = codeOnly(source);
  const handler = handlerOf(code, method, path);
  if (handler.length === 0) {
    return [];
  }
  const found = new Map<string, Field>();
  // A schema says the most: which fields, what kind, and which can be left out.
  const schemaIn = (text: string, object: RegExp): void => {
    const hit = object.exec(text);
    if (hit === null) {
      return;
    }
    const body = inside(text, hit.index + hit[0].length - 1);
    for (const part of parts(body)) {
      const field = /^["']?([A-Za-z_$][\w$]*)["']?\s*:\s*([\s\S]+)$/.exec(part);
      if (field?.[1] !== undefined && field[2] !== undefined) {
        const value = /\.(?:enum|picklist|literal)\s*\(\s*\[?\s*["']([^"']+)["']/.exec(field[2])?.[1];
        found.set(field[1], {
          name: field[1],
          kind: kindOf(field[2]),
          optional: /\.(?:optional|nullish|default|catch)\s*\(|^\s*v\.optional\(/.test(field[2]),
          ...(value === undefined ? {} : { value }),
        });
      }
    }
  };
  const used = /([A-Za-z_$][\w$]*)\s*\.\s*(?:safeParse|parse|safeParseAsync|parseAsync)\s*\(/.exec(handler)?.[1];
  if (used !== undefined && used !== "JSON" && used !== "z") {
    schemaIn(code, new RegExp(String.raw`\b${escapeForRegExp(used)}\s*=\s*\w+\s*\.\s*(?:strictObject|object)\s*\(\s*\{`));
  } else {
    schemaIn(handler, /\bz\s*\.\s*(?:strictObject|object)\s*\(\s*\{/);
  }
  if (found.size > 0) {
    return [...found.values()];
  }
  const add = (name: string, optional: boolean): void => {
    if (!found.has(name)) {
      found.set(name, { name, kind: "unknown", optional });
    }
  };
  // const { title, done = false } = await request.json()
  const names = new Set(["body", "payload", "input"]);
  for (const hit of handler.matchAll(
    /(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:\(?\s*await\s+)?(?:[\w$.]+\.(?:json|body)\b|(?:read|parse|get)\w*(?:Json|Body)\w*\s*\(|(?:req|request|ctx|c)\.body\b)/g,
  )) {
    const target = hit[1] as string;
    if (target.startsWith("{")) {
      for (const part of parts(target.slice(1, -1))) {
        const name = /^([A-Za-z_$][\w$]*)/.exec(part)?.[1];
        if (name !== undefined) {
          add(name, part.includes("="));
        }
      }
    } else {
      names.add(target);
    }
  }
  const objects = [...names].map(escapeForRegExp).join("|");
  for (const hit of handler.matchAll(new RegExp(String.raw`\{([^{}]*)\}\s*=\s*(?:${objects})\b`, "g"))) {
    for (const part of parts(hit[1] as string)) {
      const name = /^([A-Za-z_$][\w$]*)/.exec(part)?.[1];
      if (name !== undefined) {
        add(name, part.includes("="));
      }
    }
  }
  for (const hit of handler.matchAll(
    new RegExp(String.raw`(?<![\w$.])(?:(?:req|request|ctx\.request)\.body|${objects})\??\.([A-Za-z_$][\w$]*)\b(?!\s*\()`, "g"),
  )) {
    if (hit[1] !== "length") {
      add(hit[1] as string, false);
    }
  }
  return [...found.values()];
}

/** A made-up value for one field, or undefined to leave it out. */
function sample(name: string, kind: Field["kind"], text: string, leaveOut = false): unknown {
  if (leaveOut || kind === "other") {
    return undefined;
  }
  if (kind === "boolean" || (kind === "unknown" && /^(?:is|has)[A-Z_]|^(?:done|completed?|archived|public|published|active)$/.test(name))) {
    return false;
  }
  if (kind === "list" || (kind === "unknown" && /^(?:tags|items|labels)$/.test(name))) {
    return [];
  }
  if (kind === "number" || (kind === "unknown" && /(?:amount|price|quantity|qty|count|total|age|cost)$/i.test(name))) {
    return 1;
  }
  if (/(?:date|_at|At|On|deadline|due)$/.test(name) && !/^format$/.test(name)) {
    return "2027-01-01";
  }
  if (/e-?mail$/i.test(name)) {
    return "someone@validationroom.test";
  }
  if (/(?:url|link|website)$/i.test(name)) {
    return "https://validationroom.test/{marker}";
  }
  return text;
}

/** Fields that say who owns the record. The app should work that out itself, so none is sent. */
const OWNER_FIELD = /^(?:user|owner|author|account|created_?by|creator)(?:_?id)?$/i;

const USUAL_BODY = { title: "{marker}", name: "{marker}", text: "{marker}", content: "{marker}" };

/** One ownership rule for each pair of routes that makes a record and reads it by its id. */
export function draftOwnership(model: AppModel, dir: string): OwnershipRule[] {
  // "/api/notes/[id]" and "/api/notes/:id" are the same route as "/api/notes/*".
  const plain = (path: string): string => routeKey(`GET ${path}`).slice("GET ".length);
  const at = (path: string) => model.api_routes.filter((route) => plain(route.path) === path);
  const has = (path: string, method: string): boolean => at(path).some((route) => route.methods.some((item) => item === method));
  const rules: OwnershipRule[] = [];
  for (const path of [...new Set(model.api_routes.map((route) => plain(route.path)))].sort()) {
    const one = `${path}/*`;
    const last = path.split("/").at(-1) ?? "";
    if (
      path.includes("*") ||
      !has(path, "POST") ||
      !has(one, "GET") ||
      /^(?:auth|sessions?|users?|accounts?|webhooks?|login|sign-?(?:in|up))$/i.test(last)
    ) {
      continue;
    }
    const file = at(path).find((route) => route.methods.includes("POST"))?.file;
    const fields = bodyFields(routeSource(dir, file), "POST", path);
    const body = Object.fromEntries(
      fields
        .filter((field) => !OWNER_FIELD.test(field.name))
        .map((field) => [field.name, field.value ?? sample(field.name, field.kind, "{marker}")])
        .filter((entry) => entry[1] !== undefined),
    );
    const change = has(one, "PATCH") ? "PATCH" : has(one, "PUT") ? "PUT" : undefined;
    const can = ["read", ...(change === undefined ? [] : ["change"]), ...(has(one, "DELETE") ? ["delete"] : [])];
    const inWords = can.length === 1 ? "read" : `${can.slice(0, -1).join(", ")} or ${can.at(-1) ?? ""}`;
    rules.push({
      id: `${last.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-belong-to-their-maker`,
      plain: `Only the user who made a record with POST ${path} can ${inWords} it.`,
      type: "ownership",
      create: `POST ${path}`,
      body: JSON.stringify(body).includes("{marker}") ? body : USUAL_BODY,
      read: `GET ${path}/{id}`,
      ...(change === undefined ? {} : { change: `${change} ${path}/{id}` }),
      ...(has(one, "DELETE") ? { delete: `DELETE ${path}/{id}` } : {}),
    });
  }
  return rules;
}
