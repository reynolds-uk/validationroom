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

export function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

/** Whole days left before a receipt expires. Negative once it has. */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return 0;
  return Math.ceil((target - now.getTime()) / 86_400_000);
}
