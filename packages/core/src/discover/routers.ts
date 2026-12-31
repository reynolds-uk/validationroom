import { dirname, isAbsolute, join, relative, sep } from "node:path";

// Which address a route declared on a router answers at. A small server usually
// keeps each group of routes in a file of its own and mounts it under a prefix:
//   users.ts:   export const users = new Hono(); users.get("/:id", show)
//   server.ts:  app.route("/api/users", users)
// This reads the declarations, the imports and the mounts of Express, Hono,
// Fastify and Koa's router, and puts them together. Nothing is executed, and a
// router whose mount can't be followed keeps its routes under their own path.

export type Verb = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "ALL";

export interface SourceFile {
  /** Absolute path. */
  path: string;
  /** The source with comments and run-time template strings blanked. */
  code: string;
}

export interface DeclaredRoute {
  file: string;
  path: string;
  verb: Verb;
}

interface Call {
  receiver: string;
  path: string;
  verb: Verb;
}

/** What is mounted: a name in this file, or a file it loads on the spot. */
type Target = { name: string } | { file: string; name: string };

interface Mount {
  receiver: string;
  prefix: string;
  target: Target;
}

interface Parsed {
  path: string;
  /** Routers made in this file, with any prefix they were made with. */
  routers: Map<string, string>;
  /** Parameters typed as a router. They belong to whoever calls the function. */
  given: Set<string>;
  imports: Map<string, { file: string; name: string }>;
  /** Exported under another name: `export { router as users }`, and "default". */
  exported: Map<string, string>;
  /** The router a function in this file makes and gives back. */
  returned?: string;
  calls: Call[];
  mounts: Mount[];
}

const NAME = String.raw`[A-Za-z_$][\w$]*`;
const MAKER = String.raw`(?:[\w$]+\.)?(?:Hono|OpenAPIHono|Router|KoaRouter|express|[Ff]astify)`;
const MADE = new RegExp(
  String.raw`(?:const|let|var)\s+(${NAME})\s*(?::[^=;\n]{1,120})?=\s*(?:await\s+)?(?:new\s+)?${MAKER}\s*(?:<[^()\n]{0,200}>)?\s*\(`,
  "g",
);
/** `export default Router().use("/api", api)`: a router with no name of its own. */
const MADE_TO_EXPORT = new RegExp(String.raw`\b(?:export\s+default|module\.exports\s*=)\s*(?:new\s+)?${MAKER}\s*(?:<[^()\n]{0,200}>)?\s*\(`, "g");
const GIVEN = new RegExp(String.raw`(?<![\w$])(${NAME})\s*:\s*(?:Hono|OpenAPIHono|Express|express\.\w+|Application|FastifyInstance|Router)\b`, "g");
// A receiver that is plainly a server or a router by its name. `api.get(...)` and
// `client.get(...)` are usually calls out to somewhere else, so they only count
// when the name was made as a router.
const PLAINLY_A_ROUTER = /^(?:app|router|server|fastify|routes?|[\w$]*(?:Router|router|App))$/;
const MEMBER_CALL = new RegExp(String.raw`(?<![\w$])(${NAME})\s*(?=\.\s*(?:get|post|put|patch|delete|all|route|use|register|basePath)\s*(?:<[^()\n]{0,200}>)?\s*\()`, "g");
const NEXT_IN_CHAIN = new RegExp(String.raw`\s*\.\s*(${NAME})\s*(?:<[^()\n]{0,200}>)?\s*\(`, "y");
const VERBS = new Set(["get", "post", "put", "patch", "delete", "all"]);
const LONGEST_CALL = 60_000;
/** How much more may be read of one file while matching brackets. A file of brackets that never close would otherwise take minutes. */
const work = { left: 0 };
const WORK_PER_FILE = 8_000_000;

/** The text between the bracket that opens just before `from` and the one that closes it, and where it ends. */
function balanced(code: string, from: number): { text: string; end: number } | undefined {
  const last = Math.min(code.length, from + Math.min(LONGEST_CALL, work.left));
  let depth = 1;
  for (let i = from; i < last; i += 1) {
    work.left -= 1;
    const char = code[i];
    if (char === '"' || char === "'" || char === "`") {
      const close = endOfString(code, i, last);
      if (close !== undefined) {
        i = close;
      }
    } else if (char === "(" || char === "[" || char === "{") {
      depth += 1;
    } else if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      if (depth === 0) {
        return { text: code.slice(from, i), end: i + 1 };
      }
    }
  }
  return undefined;
}

/** Where a string closes, or undefined for a lone quote such as the one in a page's text. */
function endOfString(code: string, start: number, last: number): number | undefined {
  const quote = code[start];
  for (let i = start + 1; i < last; i += 1) {
    if (code[i] === "\\") {
      i += 1;
    } else if (code[i] === quote) {
      return i;
    } else if (code[i] === "\n" && quote !== "`") {
      return undefined;
    }
  }
  return undefined;
}

/** A call's arguments, split at the commas between them. */
function argumentsOf(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' || char === "'" || char === "`") {
      i = endOfString(text, i, text.length) ?? i;
    } else if (char === "(" || char === "[" || char === "{") {
      i = (balanced(text, i + 1)?.end ?? text.length) - 1;
    } else if (char === ",") {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts.filter((part) => part.length > 0);
}

const pathIn = (argument: string | undefined): string | undefined =>
  argument === undefined ? undefined : /^(["'`])(\/[^"'`\s]*)\1$/.exec(argument)?.[2];
const prefixIn = (text: string): string => /\bprefix\s*:\s*(["'`])(\/[^"'`\s]*)\1/.exec(text)?.[2] ?? "";
const LOADED = /^\(?\s*(?:await\s+)?(?:require|import)\s*\(\s*(["'])([^"'\n]+)\1\s*\)\s*\)?(?:\s*\.\s*([A-Za-z_$][\w$]*))?/;

export function joinPath(prefix: string, path: string): string {
  const joined = `${prefix.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  return joined.length > 1 ? joined.replace(/\/+$/, "") : joined;
}

const ENDINGS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"];

/** The file a relative or `@/` import names, among those that were read. */
function resolveImport(from: string, spec: string, known: ReadonlySet<string>, root: string): string | undefined {
  const bases = /^\.{1,2}(?:\/|$)/.test(spec)
    ? [join(dirname(from), spec)]
    : /^[@~]\//.test(spec)
      ? [join(root, "src", spec.slice(2)), join(root, spec.slice(2))]
      : [];
  for (const base of bases) {
    const bare = base.replace(/\.[cm]?jsx?$/, "");
    const tries = [base, ...ENDINGS.map((ending) => bare + ending), ...ENDINGS.map((ending) => join(base, `index${ending}`))];
    const hit = tries.find((path) => known.has(path));
    if (hit !== undefined) {
      return hit;
    }
  }
  return undefined;
}

/** Every `name: "/path"` and `name = "/path"`, for a prefix that is kept in the app's settings. */
function pathsByName(files: SourceFile[]): Map<string, Set<string>> {
  const values = new Map<string, Set<string>>();
  for (const { code } of files) {
    for (const match of code.matchAll(/\b([A-Za-z_$][\w$]*)\s*[:=]\s*(["'`])(\/[\w\-/.]*)\2/g)) {
      const name = match[1] as string;
      values.set(name, (values.get(name) ?? new Set()).add(match[3] as string));
    }
  }
  return values;
}

function parse({ path, code }: SourceFile, known: ReadonlySet<string>, root: string, paths: ReadonlyMap<string, ReadonlySet<string>>): Parsed {
  work.left = WORK_PER_FILE;
  const parsed: Parsed = { path, routers: new Map(), given: new Set(), imports: new Map(), exported: new Map(), calls: [], mounts: [] };
  const fileOf = (spec: string): string | undefined => resolveImport(path, spec, known, root);

  const importNames = (list: string, file: string, between: RegExp): void => {
    for (const part of list.split(",")) {
      const [name = "", as] = part.trim().replace(/^type\s+/, "").split(between);
      if (name.length > 0) {
        parsed.imports.set((as ?? name).trim(), { file, name: name.trim() });
      }
    }
  };
  for (const match of code.matchAll(/\bimport\s+(?:type\s+)?([\w$]+)?\s*,?\s*(?:\{([^}]{0,4000})\}|\*\s*as\s+([\w$]+))?\s*from\s*(["'])([^"'\n]+)\4/g)) {
    const file = fileOf(match[5] as string);
    if (file !== undefined) {
      if (match[1] !== undefined) {
        parsed.imports.set(match[1], { file, name: "default" });
      }
      importNames(match[2] ?? "", file, /\s+as\s+/);
    }
  }
  for (const match of code.matchAll(/\b(?:const|let|var)\s+(?:([\w$]+)|\{([^}]{0,4000})\})\s*=\s*require\(\s*(["'])([^"'\n]+)\3\s*\)(?:\s*\.\s*([\w$]+))?/g)) {
    const file = fileOf(match[4] as string);
    if (file !== undefined) {
      if (match[1] !== undefined) {
        parsed.imports.set(match[1], { file, name: match[5] ?? "default" });
      }
      importNames(match[2] ?? "", file, /\s*:\s*/);
    }
  }
  const whole = /\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*(?:;|\n|$)/.exec(code) ?? /\bmodule\.exports\s*=\s*([A-Za-z_$][\w$]*)\s*(?:;|\n|$)/.exec(code);
  if (whole?.[1] !== undefined) {
    parsed.exported.set("default", whole[1]);
  }
  for (const match of code.matchAll(/\bexport\s*\{([^}]{0,4000})\}(?:\s*from\s*(["'])([^"'\n]+)\2)?/g)) {
    const file = match[3] === undefined ? undefined : fileOf(match[3]);
    for (const part of (match[1] as string).split(",")) {
      const [name = "", as = name] = part.trim().split(/\s+as\s+/);
      if (name.length > 0 && match[3] === undefined) {
        parsed.exported.set(as, name);
      } else if (name.length > 0 && file !== undefined) {
        parsed.imports.set(as, { file, name });
      }
    }
  }

  const targetOf = (argument: string): Target | undefined => {
    const loaded = LOADED.exec(argument);
    if (loaded !== null) {
      const file = fileOf(loaded[2] as string);
      return file === undefined ? undefined : { file, name: loaded[3] ?? "default" };
    }
    // `users`, `users()`, and Koa's `users.routes()`. In `users.router`, users is a whole file.
    const named = /^([A-Za-z_$][\w$]*)(?:\s*\([^()]*\))?(?:\s*\.\s*([A-Za-z_$][\w$]*)\s*(\(\s*\))?)?$/.exec(argument);
    if (named === null) {
      return undefined;
    }
    const [, name = "", member, called] = named;
    const from = parsed.imports.get(name);
    if (from === undefined && !parsed.routers.has(name)) {
      return undefined;
    }
    return member === undefined || called !== undefined || from === undefined ? { name } : { file: from.file, name: member };
  };
  /** A prefix written out, or named by a setting that has one value in the whole project. */
  const prefixOf = (argument: string | undefined): string | undefined => {
    const written = pathIn(argument);
    const name = written === undefined ? /^(?:[\w$]+\s*\.\s*)*([A-Za-z_$][\w$]*)$/.exec(argument ?? "")?.[1] : undefined;
    const values = name === undefined || parsed.routers.has(name) || parsed.imports.has(name) ? undefined : paths.get(name);
    return written ?? (values?.size === 1 ? [...values][0] : undefined);
  };

  /** Reads `.get("/a", ...).post("/b", ...)` from where the last call closed. */
  const readChain = (receiver: string, start: number): void => {
    let at = start;
    let prefix = "";
    let current: string | undefined;
    for (;;) {
      NEXT_IN_CHAIN.lastIndex = at;
      const step = NEXT_IN_CHAIN.exec(code);
      const inside = step === null ? undefined : balanced(code, NEXT_IN_CHAIN.lastIndex);
      if (step === null || inside === undefined) {
        return;
      }
      at = inside.end;
      const method = step[1] as string;
      const args = argumentsOf(inside.text);
      const first = pathIn(args[0]);
      if (VERBS.has(method)) {
        // `route("/a").get(show)` names no path of its own. `app.get("name")` alone reads an Express setting.
        const own = first !== undefined && args.length > 1 ? first : current;
        if (own !== undefined) {
          parsed.calls.push({ receiver, path: joinPath(prefix, own), verb: method.toUpperCase() as Verb });
        }
      } else if (method === "basePath") {
        prefix = joinPath(prefix, first ?? "");
      } else if (method === "route" && args.length === 1) {
        current = first;
        if (first === undefined && (args[0] ?? "").startsWith("{")) {
          readRouteObject(receiver, prefix, args[0] as string);
        }
      } else if (method === "route" || method === "use" || method === "register") {
        const named = method === "register" || args.length < 2 ? undefined : prefixOf(args[0]);
        const under = method === "register" ? prefixIn(args.slice(1).join(",")) : (named ?? "");
        readList(receiver, prefix, args);
        if (method === "register") {
          readFolder(receiver, joinPath(prefix, under), args);
        }
        for (const argument of method === "register" ? args.slice(0, 1) : named === undefined ? args : args.slice(1)) {
          const target = targetOf(argument);
          if (target !== undefined) {
            parsed.mounts.push({ receiver, prefix: under === "" ? prefix : joinPath(prefix, under), target });
          }
        }
      }
    }
  };

  /** `list.forEach((item) => router.use(item.path, item.route))`, where each item of the list names both. */
  const listsRead = new Set<string>();
  const readList = (receiver: string, prefix: string, args: string[]): void => {
    const [where, what] = args.map((argument) => /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(argument));
    if (!where || !what || where[1] !== what[1] || parsed.imports.has(where[1] as string)) {
      return;
    }
    const list = [receiver, prefix, where[2], what[2]].join(" ");
    if (listsRead.has(list) || listsRead.size > 20) {
      return;
    }
    listsRead.add(list);
    const value = (name: string): string => String.raw`\b${name.replace(/[\\$]/g, "\\$&")}\s*:\s*`;
    for (const item of code.matchAll(/\{([^{}]{1,400})\}/g)) {
      const at = new RegExp(`${value(where[2] as string)}(["'\`])(\\/[^"'\`\\s]*)\\1`).exec(item[1] as string)?.[2];
      const target = targetOf(new RegExp(`${value(what[2] as string)}([\\w$.]+)`).exec(item[1] as string)?.[1] ?? "");
      if (at !== undefined && target !== undefined) {
        parsed.mounts.push({ receiver, prefix: joinPath(prefix, at), target });
      }
    }
  };

  /** Fastify's autoload: every file in a folder, each under its own folder's name. */
  const readFolder = (receiver: string, prefix: string, args: string[]): void => {
    const dir = /\bdir\s*:\s*(?:[\w$]+\.)?join\(([^)]{1,300})\)/.exec(args.slice(1).join(","))?.[1];
    const names = dir === undefined || !/autoload/i.test(args[0] ?? "") ? [] : [...dir.matchAll(/(["'`])([\w\-./]+)\1/g)].map((match) => match[2] as string);
    if (names.length === 0) {
      return;
    }
    const top = join(dirname(path), ...names);
    for (const file of known) {
      const inside = relative(top, file).split(sep);
      if (inside[0] !== ".." && !isAbsolute(inside.join(sep))) {
        // `_id` is how it writes a part that varies.
        const under = inside.slice(0, -1).map((part) => (part.startsWith("_") ? `:${part.slice(1)}` : part));
        parsed.mounts.push({ receiver, prefix: joinPath(prefix, under.join("/")), target: { file, name: "default" } });
      }
    }
  };

  /** Fastify's `route({ method: "GET", url: "/a" })`. */
  const readRouteObject = (receiver: string, prefix: string, text: string): void => {
    const url = /\b(?:url|path)\s*:\s*(["'`])(\/[^"'`\s]*)\1/.exec(text)?.[2];
    const methods = /\bmethod\s*:\s*(\[[^\]]{0,200}\]|["'`]\w+["'`])/.exec(text)?.[1] ?? "";
    for (const verb of url === undefined ? [] : methods.toUpperCase().match(/\b(?:GET|POST|PUT|PATCH|DELETE)\b/g) ?? []) {
      parsed.calls.push({ receiver, path: joinPath(prefix, url as string), verb: verb as Verb });
    }
  };

  for (const match of code.matchAll(GIVEN)) {
    parsed.given.add(match[1] as string);
  }
  const made = [
    ...[...code.matchAll(MADE)].map((match) => ({ name: match[1] as string, match })),
    ...[...code.matchAll(MADE_TO_EXPORT)].map((match) => ({ name: "default", match })),
  ];
  // Known by name first: one router can be mounted on another that is made further down.
  made.forEach(({ name }) => parsed.routers.set(name, ""));
  for (const { name, match } of made) {
    const inside = balanced(code, match.index + match[0].length);
    if (inside === undefined) {
      continue;
    }
    const base = /^\s*\.\s*basePath\s*\(\s*(["'`])(\/[^"'`\s]*)\1\s*\)/.exec(code.slice(inside.end, inside.end + 300));
    parsed.routers.set(name, base?.[2] ?? prefixIn(inside.text));
    readChain(name, inside.end + (base?.[0].length ?? 0));
  }
  for (const match of code.matchAll(MEMBER_CALL)) {
    const name = match[1] as string;
    if (PLAINLY_A_ROUTER.test(name) || parsed.routers.has(name) || parsed.given.has(name) || parsed.imports.has(name)) {
      readChain(name, match.index + match[0].length);
    }
  }
  const returned = [...code.matchAll(/\breturn\s+([A-Za-z_$][\w$]*)\s*;?\s*\}/g)].find((match) => parsed.routers.has(match[1] as string));
  if (returned !== undefined) {
    parsed.returned = returned[1] as string;
  }
  // `users(app)`: a file that is handed the router and puts its routes on it.
  for (const match of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\(\s*([A-Za-z_$][\w$]*)\s*[,)]/g)) {
    const from = parsed.imports.get(match[1] as string);
    const receiver = match[2] as string;
    if (from !== undefined && (parsed.routers.has(receiver) || parsed.given.has(receiver))) {
      parsed.mounts.push({ receiver, prefix: "", target: { name: match[1] as string } });
    }
  }
  return parsed;
}

/** Every route the files declare, at the address it answers at. */
export function declaredRoutes(files: SourceFile[], root: string): DeclaredRoute[] {
  const known = new Set(files.map((file) => file.path));
  const paths = pathsByName(files);
  const parsed = new Map(files.map((file) => [file.path, parse(file, known, root, paths)]));

  // One name for a router wherever it is used. "*" stands for whatever a file is
  // handed, as Fastify's plugins and `function routes(app)` are.
  const identify = (file: string, name: string, depth = 0): string => {
    const here = parsed.get(file);
    if (here === undefined || depth > 8) {
      return `${file}#*`;
    }
    if (here.routers.has(name)) {
      return `${file}#${name}`;
    }
    const renamed = here.exported.get(name);
    if (renamed !== undefined && renamed !== name) {
      return identify(file, renamed, depth + 1);
    }
    const from = here.imports.get(name);
    if (from !== undefined) {
      return identify(from.file, from.name, depth + 1);
    }
    return depth > 0 && here.returned !== undefined ? `${file}#${here.returned}` : `${file}#*`;
  };

  const mountedAt = new Map<string, { on: string; prefix: string }[]>();
  for (const { path, mounts } of parsed.values()) {
    for (const { receiver, prefix, target } of mounts) {
      const id = "file" in target ? identify(target.file, target.name, 1) : identify(path, target.name);
      const on = identify(path, receiver);
      if (id !== on) {
        mountedAt.set(id, [...(mountedAt.get(id) ?? []), { on, prefix }]);
      }
    }
  }

  const ownPrefix = (id: string): string => {
    const at = id.lastIndexOf("#");
    return parsed.get(id.slice(0, at))?.routers.get(id.slice(at + 1)) ?? "";
  };
  const prefixesOf = (id: string, seen: readonly string[] = []): string[] => {
    const mounts = seen.includes(id) ? [] : (mountedAt.get(id) ?? []);
    const outer = mounts.flatMap(({ on, prefix }) => prefixesOf(on, [...seen, id]).map((before) => (prefix === "" ? before : joinPath(before, prefix))));
    const own = ownPrefix(id);
    return [...new Set(outer.length === 0 ? [""] : outer)].slice(0, 20).map((before) => (own === "" ? before : joinPath(before, own)));
  };

  return [...parsed.values()].flatMap(({ path: file, calls, imports }) =>
    calls.flatMap(({ receiver, path, verb }) => {
      const id = identify(file, receiver);
      // An imported name that turned out not to be a router, such as an API client.
      if (imports.has(receiver) && id.endsWith("#*") && !PLAINLY_A_ROUTER.test(receiver)) {
        return [];
      }
      return prefixesOf(id).map((prefix) => ({ file, path: joinPath(prefix, path), verb }));
    }),
  );
}
