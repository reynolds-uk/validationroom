export interface FixPrompt {
  rule: string;
  prompt: string;
}

export interface ReportExplanation {
  summary: string;
  fixes: FixPrompt[];
}

const MARKER = "## Explanation";
const FIX_MARKER = "### Fix prompt: ";
/** The section the CLI puts after the explanation. It is about the whole app, not part of the last fix. */
const NEXT_SECTION = "## Ways into the data";

/**
 * Reads the Explanation section that the CLI appends to a report. Returns
 * undefined when the report has none, which is what a run without model keys
 * writes.
 */
export function parseExplanation(report: string): ReportExplanation | undefined {
  const marker = report.indexOf(MARKER);
  if (marker === -1) {
    return undefined;
  }

  const summaryLines: string[] = [];
  const fixes: FixPrompt[] = [];
  let current: { rule: string; lines: string[] } | undefined;

  const flush = (): void => {
    if (current !== undefined) {
      fixes.push({ rule: current.rule, prompt: current.lines.join("\n").trim() });
      current = undefined;
    }
  };

  for (const line of report.slice(marker + MARKER.length).split("\n")) {
    if (line.trim() === NEXT_SECTION) {
      break;
    }
    if (line.startsWith(FIX_MARKER)) {
      flush();
      current = { rule: line.slice(FIX_MARKER.length).trim(), lines: [] };
      continue;
    }
    if (current !== undefined) {
      current.lines.push(line);
    } else {
      summaryLines.push(line);
    }
  }
  flush();

  return { summary: summaryLines.join("\n").trim(), fixes };
}
