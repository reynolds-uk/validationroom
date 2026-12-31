import { emitKeypressEvents } from "node:readline";

// A list to pick from with the arrow keys, the way other terminal tools do
// it. Up and down (or k and j) move, Enter chooses, a number chooses that
// line straight away, and Esc, q or Ctrl-C leaves without choosing.
//
// The part that decides what a key does is kept apart from the part that
// talks to the terminal, so it can be tested without one.

export interface MenuState {
  index: number;
  count: number;
}

export type MenuStep =
  | { kind: "move"; index: number }
  | { kind: "choose"; index: number }
  | { kind: "cancel" }
  | { kind: "ignore" };

/** A key as node's readline describes it. */
export interface MenuKey {
  name?: string | undefined;
  sequence?: string | undefined;
  ctrl?: boolean | undefined;
}

/** What one key press does to the menu. */
export function menuStep(state: MenuState, key: MenuKey): MenuStep {
  const { index, count } = state;
  if (count === 0) {
    return { kind: "cancel" };
  }
  if (key.ctrl === true && (key.name === "c" || key.name === "d")) {
    return { kind: "cancel" };
  }
  switch (key.name) {
    case "up":
    case "k":
      return { kind: "move", index: (index - 1 + count) % count };
    case "down":
    case "j":
    case "tab":
      return { kind: "move", index: (index + 1) % count };
    case "home":
      return { kind: "move", index: 0 };
    case "end":
      return { kind: "move", index: count - 1 };
    // Only the Enter key itself. The line feed that can trail a pasted command isn't a choice.
    case "return":
      return { kind: "choose", index };
    case "enter":
      return { kind: "ignore" };
    case "escape":
    case "q":
      return { kind: "cancel" };
    default:
      break;
  }
  // A number picks that line, for lists short enough to number with one key.
  const digit = key.sequence !== undefined && /^[1-9]$/.test(key.sequence) ? Number(key.sequence) : 0;
  if (digit >= 1 && digit <= count && count <= 9) {
    return { kind: "choose", index: digit - 1 };
  }
  return { kind: "ignore" };
}

export const MENU_HINT = "↑ ↓ to move · Enter to choose · Esc to cancel";

/** The lines of the menu, with a pointer on the current one. */
export function menuLines(
  choices: readonly string[],
  index: number,
  paint: { current: (text: string) => string; other: (text: string) => string } = {
    current: (text) => text,
    other: (text) => text,
  },
): string[] {
  return choices.map((choice, position) =>
    position === index ? paint.current(`  › ${choice}`) : paint.other(`    ${choice}`),
  );
}

export interface MenuTerminal {
  /** Subscribes to key presses. Returns a function that unsubscribes. */
  onKey(listener: (key: MenuKey) => void): () => void;
  /** Writes to the screen as it is, with no newline added. */
  show(text: string): void;
  /** The size of the window, when it is known. */
  rows?: number | undefined;
  columns?: number | undefined;
}

export interface MenuPaint {
  current: (text: string) => string;
  other: (text: string) => string;
  dim: (text: string) => string;
}

/** The part of a long list that is on the screen: `size` lines that include `index`. */
export function menuWindow(index: number, count: number, size: number, top: number): number {
  if (count <= size) {
    return 0;
  }
  if (index < top) {
    return index;
  }
  if (index >= top + size) {
    return index - size + 1;
  }
  return Math.min(top, count - size);
}

function fit(text: string, columns: number): string {
  return text.length <= columns ? text : `${text.slice(0, Math.max(1, columns - 1))}…`;
}

/**
 * Shows the menu and resolves with the chosen line's position, or undefined
 * when the person left without choosing. It redraws in place: the cursor
 * goes back up over the lines it wrote. A list longer than the window
 * scrolls, and a line wider than the window is cut short, so the redraw
 * always covers exactly what was written.
 */
export function runMenu(
  terminal: MenuTerminal,
  prompt: string,
  choices: readonly string[],
  paint: MenuPaint = { current: (text) => text, other: (text) => text, dim: (text) => text },
  initial = 0,
): Promise<number | undefined> {
  // A terminal that doesn't say its size reports nothing, or 0.
  const columns = Math.max(20, (terminal.columns || 80) - 1);
  const size = Math.max(3, Math.min(choices.length, 12, (terminal.rows || 24) - 5));
  const scrolls = choices.length > size;
  let index = initial >= 0 && initial < choices.length ? initial : 0;
  let top = menuWindow(index, choices.length, size, 0);
  const draw = (first: boolean): void => {
    top = menuWindow(index, choices.length, size, top);
    const lines = choices
      .slice(top, top + size)
      .map((choice, position) =>
        top + position === index
          ? paint.current(fit(`  › ${choice}`, columns))
          : paint.other(fit(`    ${choice}`, columns)),
      );
    if (scrolls) {
      lines.push(paint.dim(fit(`    ${index + 1} of ${choices.length}`, columns)));
    }
    // Back to the top of the list, then each line cleared and written again.
    const up = first ? "" : `\u001b[${lines.length}A`;
    terminal.show(`${up}${lines.map((line) => `\u001b[2K\r${line}\r\n`).join("")}`);
  };
  // The question sits above the part that is redrawn, so it may wrap.
  terminal.show(`${prompt.replace(/\r?\n/g, "\r\n")}\r\n${paint.dim(`  ${MENU_HINT}`)}\r\n`);
  draw(true);
  return new Promise((resolve) => {
    const stop = terminal.onKey((key) => {
      const step = menuStep({ index, count: choices.length }, key);
      if (step.kind === "move") {
        index = step.index;
        draw(false);
      } else if (step.kind === "choose") {
        index = step.index;
        draw(false);
        stop();
        resolve(index);
      } else if (step.kind === "cancel") {
        stop();
        resolve(undefined);
      }
    });
  });
}

export const CHECKLIST_HINT = "↑ ↓ to move · Space to tick · Enter when done · Esc to decide later";

/**
 * A list with a box beside each line. Resolves with the ticked positions, or
 * undefined when the person left without deciding. Nothing is ticked to start
 * with unless the caller says so, and the map never does: saying "meant to be
 * open" always takes a key press.
 */
export function runChecklist(
  terminal: MenuTerminal,
  prompt: string,
  choices: readonly string[],
  paint: MenuPaint = { current: (text) => text, other: (text) => text, dim: (text) => text },
  initial: readonly number[] = [],
): Promise<number[] | undefined> {
  const columns = Math.max(20, (terminal.columns || 80) - 1);
  const size = Math.max(3, Math.min(choices.length, 14, (terminal.rows || 24) - 5));
  const ticked = new Set<number>(initial);
  let index = 0;
  let top = 0;
  const draw = (first: boolean): void => {
    top = menuWindow(index, choices.length, size, top);
    const lines = choices.slice(top, top + size).map((choice, position) => {
      const at = top + position;
      const text = `${at === index ? "  › " : "    "}[${ticked.has(at) ? "x" : " "}] ${choice}`;
      return at === index ? paint.current(fit(text, columns)) : paint.other(fit(text, columns));
    });
    if (choices.length > size) {
      lines.push(paint.dim(fit(`    ${index + 1} of ${choices.length}`, columns)));
    }
    const up = first ? "" : `\u001b[${lines.length}A`;
    terminal.show(`${up}${lines.map((line) => `\u001b[2K\r${line}\r\n`).join("")}`);
  };
  terminal.show(`${prompt.replace(/\r?\n/g, "\r\n")}\r\n${paint.dim(`  ${CHECKLIST_HINT}`)}\r\n`);
  draw(true);
  return new Promise((resolve) => {
    const stop = terminal.onKey((key) => {
      if (key.name === "space" || key.sequence === " ") {
        if (ticked.has(index)) {
          ticked.delete(index);
        } else {
          ticked.add(index);
        }
        draw(false);
        return;
      }
      if (key.sequence !== undefined && /^[1-9]$/.test(key.sequence)) {
        // A number jumps nowhere here: Enter ends the list, so it can't also choose a line.
        return;
      }
      const step = menuStep({ index, count: choices.length }, key);
      if (step.kind === "move") {
        index = step.index;
        draw(false);
      } else if (step.kind === "choose") {
        stop();
        resolve([...ticked].sort((left, right) => left - right));
      } else if (step.kind === "cancel") {
        stop();
        resolve(undefined);
      }
    });
  });
}

/**
 * The keyboard and screen of a one-off command, outside the session. Keys are
 * read one at a time only while something is being asked.
 */
export async function withKeys<T>(work: (terminal: MenuTerminal) => Promise<T>): Promise<T> {
  const input = process.stdin;
  const wasRaw = input.isRaw;
  emitKeypressEvents(input);
  input.setRawMode(true);
  input.resume();
  try {
    return await work({
      onKey(listener) {
        const heard = (text: string | undefined, key: MenuKey | undefined): void => {
          listener({ name: key?.name, sequence: text ?? key?.sequence, ctrl: key?.ctrl });
        };
        input.on("keypress", heard);
        return () => {
          input.off("keypress", heard);
        };
      },
      show: (text) => {
        process.stdout.write(text);
      },
      rows: process.stdout.rows,
      columns: process.stdout.columns,
    });
  } finally {
    input.setRawMode(wasRaw);
    input.pause();
  }
}
