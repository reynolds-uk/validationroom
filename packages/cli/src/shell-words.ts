/**
 * Advice written for the command line, reworded for someone inside the
 * interactive session, where commands are typed as /name.
 */
export function forShell(line: string): string {
  return line
    .replace("Run validationroom and type /connect", "Type /connect")
    .replace(/Run: (?:npx )?validationroom ([a-z][a-z-]*)/g, "Type /$1")
    .replace(/(?:npx )?validationroom ([a-z][a-z-]*)/g, "/$1")
    .replace(/ {2}\(in your app's folder\)/g, "");
}
