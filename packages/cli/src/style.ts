// Terminal styling. Colour is used only when a person is reading: never in CI,
// never when output is piped, and never when NO_COLOR is set.

export interface Style {
  bold: (text: string) => string;
  dim: (text: string) => string;
  green: (text: string) => string;
  red: (text: string) => string;
  amber: (text: string) => string;
  grey: (text: string) => string;
}

function wrap(open: number, close: number): (text: string) => string {
  return (text) => `\u001b[${open}m${text}\u001b[${close}m`;
}

const COLOUR: Style = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  green: wrap(32, 39),
  red: wrap(31, 39),
  amber: wrap(33, 39),
  grey: wrap(90, 39),
};

const PLAIN: Style = {
  bold: (text) => text,
  dim: (text) => text,
  green: (text) => text,
  red: (text) => text,
  amber: (text) => text,
  grey: (text) => text,
};

export function useColour(env: Record<string, string | undefined>, isTty: boolean): boolean {
  if (env["NO_COLOR"] !== undefined || env["CI"] !== undefined) {
    return false;
  }
  if (env["FORCE_COLOR"] !== undefined) {
    return true;
  }
  return isTty;
}

export function makeStyle(colour: boolean): Style {
  return colour ? COLOUR : PLAIN;
}

export const SYMBOLS = {
  pass: "✓",
  fail: "✗",
  warn: "!",
  skip: "–",
} as const;

/** The [✓] mark and name, shown at the top of the welcome screen. */
export function logo(style: Style, version = "0.1"): string[] {
  return [
    "",
    `  ${style.bold("┌─┐")}`,
    `  ${style.bold("│")}${style.green("✓")}${style.bold("│")}  ${style.bold("ValidationRoom")}  ${style.grey(`${version} · free and open source`)}`,
    `  ${style.bold("└─┘")}  ${style.dim("Check that your app's users only see their own data.")}`,
    "",
  ];
}
