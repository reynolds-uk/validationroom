import type { Receipt } from "@validationroom/core/types";

// A public passport is built from the log: every published receipt for one
// repo, newest first. Nothing here is stored separately, so the page can't
// say more than the signed receipts behind it.

export interface PassportRun {
  id: string;
  commit: string;
  createdAt: string;
  /** Only what the passport shows, so that is all that is read from the log. */
  receipt: Pick<Receipt, "app" | "expires_at" | "summary">;
}

export type PassportStatus = "passing" | "failing" | "expired" | "none";

export interface PublicPassport {
  repo: string;
  app: NonNullable<Receipt["app"]> | { name: string };
  status: PassportStatus;
  latest?: PassportRun;
  runs: PassportRun[];
}

export function statusOf(run: PassportRun | undefined, now: Date = new Date()): PassportStatus {
  if (run === undefined) {
    return "none";
  }
  if (new Date(run.receipt.expires_at).getTime() < now.getTime()) {
    return "expired";
  }
  return run.receipt.summary.proven_fail > 0 ? "failing" : "passing";
}

export function buildPassport(
  repo: string,
  runs: PassportRun[],
  now: Date = new Date(),
): PublicPassport {
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latest = sorted[0];
  return {
    repo,
    app: latest?.receipt.app ?? { name: repo.split("/").at(-1) ?? repo },
    status: statusOf(latest, now),
    ...(latest === undefined ? {} : { latest }),
    runs: sorted,
  };
}

export const STATUS_LABEL: Record<PassportStatus, string> = {
  passing: "passing",
  failing: "failing",
  expired: "expired",
  none: "no receipt",
};

const BADGE_COLOUR: Record<PassportStatus, string> = {
  passing: "#2f7f41",
  failing: "#d32f34",
  expired: "#6f6f6f",
  none: "#6f6f6f",
};

/** A small flat badge for READMEs, sized by an estimate of the text width. */
export function badgeSvg(status: PassportStatus): string {
  const left = "ValidationRoom";
  const right = STATUS_LABEL[status];
  const leftWidth = 10 + left.length * 6.5;
  const rightWidth = 10 + right.length * 6.5;
  const width = leftWidth + rightWidth;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${left}: ${right}">`,
    `<title>${left}: ${right}</title>`,
    `<rect width="${leftWidth}" height="20" fill="#171717"/>`,
    `<rect x="${leftWidth}" width="${rightWidth}" height="20" fill="${BADGE_COLOUR[status]}"/>`,
    `<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">`,
    `<text x="${leftWidth / 2}" y="14" text-anchor="middle">${left}</text>`,
    `<text x="${leftWidth + rightWidth / 2}" y="14" text-anchor="middle">${right}</text>`,
    `</g></svg>`,
  ].join("");
}
