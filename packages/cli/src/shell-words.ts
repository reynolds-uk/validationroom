/**
 * Advice written for the command line, reworded for someone inside the
 * interactive session, where commands are typed as /name.
 */
const NAMES = "start|use-local|init|verify|doctor|report|passport|pqc|models|connect|repos";
const RUN = new RegExp(`Run: (?:npx )?validationroom (${NAMES})\\b`, "g");
const NAMED = new RegExp(`(?:npx )?validationroom (${NAMES})\\b`, "g");

export function forShell(line: string): string {
  return line
    .replace("Run validationroom and type /connect", "Type /connect")
    .replace("Or run npx validationroom and type /repos", "Or type /repos")
    .replace(RUN, "Type /$1")
    .replace(NAMED, "/$1")
    .replace(/ {2}\(in your app's folder\)/g, "");
}
