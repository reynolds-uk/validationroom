import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";

/**
 * A file's text, or undefined when it can't be read, isn't an ordinary file or
 * is bigger than `maxBytes`. The size is taken from the file once it is open, so
 * what is measured is what is read, and a pipe in the folder can't make it wait.
 */
export function readTextFile(path: string, maxBytes: number): string | undefined {
  let file: number | undefined;
  try {
    // Windows has no such flag, and no need of it.
    file = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const stats = fstatSync(file);
    return stats.isFile() && stats.size <= maxBytes ? readFileSync(file, "utf-8") : undefined;
  } catch {
    return undefined;
  } finally {
    if (file !== undefined) {
      closeSync(file);
    }
  }
}
