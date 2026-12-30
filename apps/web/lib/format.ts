const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function ordinalSuffix(day: number): string {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

/** Formats an ISO timestamp as an ordinal date, e.g. "10th December 2026". */
export function formatOrdinalDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = date.getUTCDate();
  return `${day}${ordinalSuffix(day)} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The same with the time, e.g. "10th December 2026 at 09:05 UTC". */
export function formatOrdinalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${formatOrdinalDate(iso)} at ${date.toISOString().slice(11, 16)} UTC`;
}

export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

/**
 * Whole days left before a receipt expires, rounded up. It is 1 for anything
 * under a day left, and 0 for up to a day past the expiry; only then negative.
 */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return 0;
  const days = Math.ceil((target - now.getTime()) / 86_400_000);
  // A small negative difference rounds to -0, so normalise it to 0.
  return days === 0 ? 0 : days;
}
