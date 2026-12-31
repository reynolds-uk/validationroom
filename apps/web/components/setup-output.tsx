// What `npx validationroom setup` prints on the example app in
// examples/release-gate, with the sign-in check taken out and no rules file.
// Copied from a terminal. The lists are shown as they were once ticked, and some
// lines in between are left out, which the caption says.

type Tone = "typed" | "dim" | "strong" | "bad";
type Line = string | { text: string; tone: Tone };

const LINES: Line[] = [
  { text: "$ npx validationroom setup", tone: "typed" },
  { text: "Asking for 3 routes and pages at http://127.0.0.1:3000 as a visitor who isn't signed in…", tone: "dim" },
  "",
  { text: "Which of these are meant to be open to everyone? Tick only those.", tone: "strong" },
  "    [x] GET /  answered with name",
  "    [x] GET /api/health  answered with ok",
  "    [ ] GET /api/notes  answered with 1 item: id, text",
  "",
  { text: "1 way in needs closing.", tone: "bad" },
  "Paste this to the AI that builds your app:",
  "",
  "  These answer a request with no session: GET /api/notes.",
  "  Make each one check for a signed-in user on the server before it reads any data.",
  "",
  { text: "Which coding agents change this app? They will run the check when they finish a change.", tone: "strong" },
  "    [x] Claude Code",
  "    [x] Cursor",
  "    [ ] Codex",
  "    [ ] Another one, told by a few lines in AGENTS.md",
  "",
  { text: "Set up. The check runs by itself from now on.", tone: "strong" },
];

export function SetupOutput() {
  return (
    <figure className="vr-file">
      <figcaption>Terminal, with some lines left out</figcaption>
      <pre tabIndex={0} aria-label="What the command prints">
        {LINES.map((line, index) => {
          const { text, tone } = typeof line === "string" ? { text: line, tone: undefined } : line;
          return (
            <span key={index} className="vr-out" data-tone={tone}>
              {text}
              {"\n"}
            </span>
          );
        })}
      </pre>
    </figure>
  );
}
