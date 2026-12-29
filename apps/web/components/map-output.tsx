// What `npx validationroom map` prints the first time it is run on the example
// app in examples/release-gate, with the sign-in check taken out. Copied from a
// terminal. The list is shown as it was once ticked, and the last few lines are cut.

type Tone = "typed" | "dim" | "strong" | "bad";
type Line = string | { text: string; tone: Tone };

const LINES: Line[] = [
  { text: "$ npx validationroom map", tone: "typed" },
  { text: "Asking for 3 routes and pages at http://127.0.0.1:3000 as a visitor who isn't signed in…", tone: "dim" },
  "",
  { text: "Who can reach what: release-gate-example", tone: "strong" },
  "",
  "  ! Open, and nobody has said it should be (3)",
  "    GET /            answered with name",
  "    GET /api/health  answered with ok",
  "    GET /api/notes   answered with 1 item: id, text",
  "",
  { text: "  – Not asked, because asking changes something (1)  POST /api/notes", tone: "dim" },
  "",
  { text: "Which of these are meant to be open to everyone? Tick only those.", tone: "strong" },
  "    [x] GET /  answered with name",
  "    [x] GET /api/health  answered with ok",
  "    [ ] GET /api/notes  answered with 1 item: id, text",
  "",
  "Saved validationroom.map.json. Commit it: a change to who can reach what then shows in review.",
  "",
  { text: "1 way in needs closing.", tone: "bad" },
  "Paste this to the AI that builds your app:",
  "",
  "  These answer a request with no session: GET /api/notes.",
  "  Make each one check for a signed-in user on the server before it reads any data, and answer",
  "  401 when there isn't one.",
];

export function MapOutput() {
  return (
    <figure className="vr-file">
      <figcaption>Terminal</figcaption>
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
