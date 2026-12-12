// Splits a migration file into statements, the way Postgres would read them:
// semicolons inside quotes, quoted identifiers, dollar-quoted bodies, comments
// and BEGIN ATOMIC function bodies don't end a statement.

export interface SqlStatement {
  /** The statement's text, without the semicolon that ended it. */
  sql: string;
  /** Where it starts in the file, counting from 0. */
  offset: number;
}

const WORD = /[A-Za-z_]/;
const WORD_CHAR = /[A-Za-z0-9_$]/;

/** True if the text is only whitespace and comments. */
export function isBlankSql(text: string): boolean {
  return stripComments(text).trim().length === 0;
}

/** The text with comments removed (quoted text is left alone). */
export function stripComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const end = skipQuoted(text, i);
    if (end !== i) {
      out += text.slice(i, end);
      i = end;
      continue;
    }
    const comment = skipComment(text, i);
    if (comment !== i) {
      out += " ";
      i = comment;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

/** If a comment starts at i, the index just after it; otherwise i. */
function skipComment(text: string, i: number): number {
  if (text.startsWith("--", i)) {
    const newline = text.indexOf("\n", i);
    return newline === -1 ? text.length : newline + 1;
  }
  if (text.startsWith("/*", i)) {
    // Block comments nest in Postgres.
    let depth = 0;
    let j = i;
    while (j < text.length) {
      if (text.startsWith("/*", j)) {
        depth += 1;
        j += 2;
      } else if (text.startsWith("*/", j)) {
        depth -= 1;
        j += 2;
        if (depth === 0) {
          return j;
        }
      } else {
        j += 1;
      }
    }
    return text.length;
  }
  return i;
}

/** The dollar-quote tag starting at i ("$$" or "$name$"), or undefined. */
function dollarTag(text: string, i: number): string | undefined {
  if (text[i] !== "$") {
    return undefined;
  }
  // $1 is a parameter, and a $ inside a word (a$b) is part of the word.
  if (i > 0 && WORD_CHAR.test(text[i - 1] ?? "")) {
    return undefined;
  }
  let j = i + 1;
  if (text[j] === "$") {
    return "$$";
  }
  if (!WORD.test(text[j] ?? "")) {
    return undefined;
  }
  while (j < text.length && /[A-Za-z0-9_]/.test(text[j] ?? "")) {
    j += 1;
  }
  return text[j] === "$" ? text.slice(i, j + 1) : undefined;
}

/** If a quoted string, identifier or dollar-quoted body starts at i, the index just after it; otherwise i. */
function skipQuoted(text: string, i: number): number {
  const char = text[i];
  if (char === "'") {
    // E'...' strings allow backslash escapes.
    const escapes = i > 0 && /[eE]/.test(text[i - 1] ?? "") && !WORD_CHAR.test(text[i - 2] ?? "");
    let j = i + 1;
    while (j < text.length) {
      if (escapes && text[j] === "\\") {
        j += 2;
        continue;
      }
      if (text[j] === "'") {
        if (text[j + 1] === "'") {
          j += 2;
          continue;
        }
        return j + 1;
      }
      j += 1;
    }
    return text.length;
  }
  if (char === '"') {
    let j = i + 1;
    while (j < text.length) {
      if (text[j] === '"') {
        if (text[j + 1] === '"') {
          j += 2;
          continue;
        }
        return j + 1;
      }
      j += 1;
    }
    return text.length;
  }
  const tag = dollarTag(text, i);
  if (tag !== undefined) {
    const close = text.indexOf(tag, i + tag.length);
    return close === -1 ? text.length : close + tag.length;
  }
  return i;
}

function wordAt(text: string, i: number): string | undefined {
  if (!WORD.test(text[i] ?? "") || (i > 0 && WORD_CHAR.test(text[i - 1] ?? ""))) {
    return undefined;
  }
  let j = i;
  while (j < text.length && WORD_CHAR.test(text[j] ?? "")) {
    j += 1;
  }
  return text.slice(i, j);
}

/** Splits SQL into statements. Empty statements (only whitespace or comments) are dropped. */
export function splitSql(text: string): SqlStatement[] {
  const statements: SqlStatement[] = [];
  let start = 0;
  let i = 0;
  // Inside BEGIN ATOMIC ... END, semicolons end inner statements, not this one.
  // CASE ... END nests inside it.
  let atomicDepth = 0;
  let previousWord = "";

  const push = (end: number): void => {
    const sql = text.slice(start, end);
    if (!isBlankSql(sql)) {
      const lead = sql.length - sql.trimStart().length;
      statements.push({ sql: sql.trim(), offset: start + lead });
    }
  };

  while (i < text.length) {
    const quoted = skipQuoted(text, i);
    if (quoted !== i) {
      i = quoted;
      previousWord = "";
      continue;
    }
    const comment = skipComment(text, i);
    if (comment !== i) {
      i = comment;
      continue;
    }
    const word = wordAt(text, i);
    if (word !== undefined) {
      const upper = word.toUpperCase();
      if (upper === "ATOMIC" && previousWord === "BEGIN") {
        atomicDepth += 1;
      } else if (atomicDepth > 0 && upper === "CASE") {
        atomicDepth += 1;
      } else if (atomicDepth > 0 && upper === "END") {
        atomicDepth -= 1;
      }
      previousWord = upper;
      i += word.length;
      continue;
    }
    if (text[i] === ";" && atomicDepth === 0) {
      push(i);
      start = i + 1;
      previousWord = "";
    } else if (!/\s/.test(text[i] ?? "")) {
      previousWord = "";
    }
    i += 1;
  }
  push(text.length);
  return statements;
}
