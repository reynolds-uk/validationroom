// The welcome banner: the name drawn in block characters, two pixel rows to
// a line with half blocks, shaded from bright to grey across the screen, next
// to the [✓] mark. It only appears for a person at a wide enough terminal;
// everywhere else (pipes, CI, NO_COLOR, narrow windows, dumb terminals) the
// small mark is used, so logs and tests never see it.

/** Letter bitmaps, five pixels high; "#" is a lit pixel. */
const GLYPHS: Record<string, string[]> = {
  V: ["#...#", "#...#", "#...#", ".#.#.", "..#.."],
  A: [".##.", "#..#", "####", "#..#", "#..#"],
  L: ["#...", "#...", "#...", "#...", "####"],
  I: ["###", ".#.", ".#.", ".#.", "###"],
  D: ["###.", "#..#", "#..#", "#..#", "###."],
  T: ["#####", "..#..", "..#..", "..#..", "..#.."],
  O: [".##.", "#..#", "#..#", "#..#", ".##."],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#"],
  R: ["###.", "#..#", "###.", "#.#.", "#..#"],
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
  " ": ["..", "..", "..", "..", ".."],
};

/** The pixel rows of a word, one space between letters. */
export function pixels(word: string): string[] {
  const rows = ["", "", "", "", ""];
  [...word.toUpperCase()].forEach((letter, index) => {
    const glyph = GLYPHS[letter];
    if (glyph === undefined) {
      throw new Error(`No glyph for "${letter}".`);
    }
    for (let row = 0; row < 5; row += 1) {
      rows[row] += (index === 0 ? "" : ".") + (glyph[row] ?? "");
    }
  });
  return rows;
}

/** Pixel rows as text rows: two pixel rows to a line, with half blocks. */
export function halfBlocks(rows: string[]): string[] {
  const lines: string[] = [];
  for (let top = 0; top < rows.length; top += 2) {
    const upper = rows[top] ?? "";
    const lower = rows[top + 1] ?? "";
    let line = "";
    for (let column = 0; column < upper.length; column += 1) {
      const up = upper[column] === "#";
      const down = lower[column] === "#";
      line += up && down ? "█" : up ? "▀" : down ? "▄" : " ";
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export type ColourDepth = "none" | "basic" | "256" | "truecolor";

/** How many colours the terminal can show, from the usual environment variables. */
export function colourDepth(env: Record<string, string | undefined>, colour: boolean): ColourDepth {
  if (!colour) {
    return "none";
  }
  const colorterm = (env["COLORTERM"] ?? "").toLowerCase();
  if (colorterm === "truecolor" || colorterm === "24bit") {
    return "truecolor";
  }
  if ((env["TERM"] ?? "").includes("256")) {
    return "256";
  }
  return "basic";
}

// Bright to grey, the site's own greys, and its green for the mark.
const FROM = [237, 237, 237];
const TO = [110, 110, 110];
const GREEN = [70, 167, 88];

function mix(t: number): number[] {
  return FROM.map((value, index) => Math.round(value + ((TO[index] ?? 0) - value) * t));
}

function to256([r, g, b]: number[]): number {
  // Greys get the 24-step grey ramp; colours the 6x6x6 cube.
  if (r === g && g === b) {
    return r! < 8 ? 16 : r! > 248 ? 231 : 232 + Math.round(((r! - 8) / 247) * 24);
  }
  const level = (value: number) => Math.round((value / 255) * 5);
  return 16 + 36 * level(r!) + 6 * level(g!) + level(b!);
}

function paint(text: string, rgb: number[], depth: ColourDepth, bold = false): string {
  if (depth === "none" || text.trim() === "") {
    return text;
  }
  const weight = bold ? "1;" : "";
  if (depth === "truecolor") {
    return `\u001b[${weight}38;2;${rgb.join(";")}m${text}\u001b[0m`;
  }
  if (depth === "256") {
    return `\u001b[${weight}38;5;${to256(rgb)}m${text}\u001b[0m`;
  }
  const green = rgb === GREEN;
  return `\u001b[${weight}${green ? 32 : 37}m${text}\u001b[0m`;
}

/** Shades each character of a line by its column, bright on the left. */
function shade(line: string, width: number, depth: ColourDepth): string {
  if (depth === "none" || depth === "basic") {
    return paint(line, FROM, depth);
  }
  let out = "";
  for (let column = 0; column < line.length; column += 1) {
    const char = line[column] ?? " ";
    out += char === " " ? " " : paint(char, mix(width <= 1 ? 0 : column / (width - 1)), depth);
  }
  return out;
}

/** The tick, in the same pixels as the name, to stand beside it in green. */
const TICK = [".....##", "....##.", "##.##..", ".###...", "..#...."];

export interface BannerOptions {
  version: string;
  /** Terminal width in columns. */
  columns: number;
  depth: ColourDepth;
  /** False for terminals that can't draw box and block characters. */
  unicode: boolean;
}

const INDENT = "  ";
const GAP = "  ";

/**
 * The welcome banner's lines, or undefined when the terminal is too narrow
 * or can't draw it (then the caller uses the small mark).
 */
export function banner(options: BannerOptions): string[] | undefined {
  if (!options.unicode) {
    return undefined;
  }
  const oneLine = halfBlocks(pixels("VALIDATION ROOM"));
  const twoLines = [...halfBlocks(pixels("VALIDATION")), ...halfBlocks(pixels("ROOM"))];
  const tick = halfBlocks(TICK);
  const markWidth = INDENT.length + TICK[0]!.length + GAP.length;
  const fits = (lines: string[]) =>
    markWidth + Math.max(...lines.map((line) => line.length)) <= options.columns - 1;
  const words = fits(oneLine) ? oneLine : fits(twoLines) ? twoLines : undefined;
  if (words === undefined) {
    return undefined;
  }

  const width = Math.max(...words.map((line) => line.length));
  const blank = " ".repeat(TICK[0]!.length);
  const lines = [""];
  words.forEach((line, index) => {
    const mark = index < tick.length ? (tick[index] ?? "").padEnd(blank.length) : blank;
    lines.push(`${INDENT}${paint(mark, GREEN, options.depth)}${GAP}${shade(line, width, options.depth)}`);
  });
  const caption = `${options.version} · free and open source`;
  lines.push(
    `${INDENT}${blank}${GAP}${paint(caption, TO, options.depth)}`,
    "",
  );
  return lines;
}

/** Whether the terminal can be trusted to draw block and box characters. */
export function canDrawBlocks(env: Record<string, string | undefined>, platform: string): boolean {
  if ((env["TERM"] ?? "") === "dumb") {
    return false;
  }
  if (platform === "win32") {
    // Windows Terminal and VS Code set these; the old console may not draw blocks.
    return env["WT_SESSION"] !== undefined || env["TERM_PROGRAM"] !== undefined;
  }
  const locale = `${env["LC_ALL"] ?? ""}${env["LC_CTYPE"] ?? ""}${env["LANG"] ?? ""}`;
  return locale === "" || /utf-?8/i.test(locale);
}
