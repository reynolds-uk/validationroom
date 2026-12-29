import { GITHUB_URL } from "@/lib/site";

// A real pull request on our own repository, kept open so anyone can look at
// it. The code and the comment are copied from it word for word (the comment is
// cut short, and says so by linking to the whole of it). If the Action's comment
// changes, change this with it.
export const EXAMPLE_PR = 48;
const PR_URL = `${GITHUB_URL}/pull/${EXAMPLE_PR}`;

type Diff = { line: number; text: string; gone?: boolean };

const DIFF: Diff[] = [
  { line: 27, text: 'if (req.method === "GET" && url.pathname === "/api/notes") {' },
  { line: 28, text: "  // The check this example is about: notes are for a signed-in user.", gone: true },
  { line: 29, text: "  if (!signedIn && !open) {", gone: true },
  { line: 30, text: '    return send(res, 401, { error: "sign in first" });', gone: true },
  { line: 31, text: "  }", gone: true },
  { line: 32, text: '  return send(res, 200, [{ id: 1, text: "a made-up note" }]);' },
  { line: 33, text: "}" },
];

export function CaughtExample() {
  return (
    <div className="vr-rows">
      <div className="vr-row">
        <div className="vr-side">
          <h2>A check goes missing</h2>
          <p>
            Four lines come out of a small notes app. They were what stopped a stranger reading the
            notes. Nothing looks different when you use the app, because you&rsquo;re signed in.
          </p>
        </div>
        <figure className="vr-file">
          <figcaption>examples/release-gate/server.js</figcaption>
          <pre tabIndex={0} aria-label="The change to the code">
            {DIFF.map((row) => (
              <span key={row.line} className="vr-diff" data-gone={row.gone === true}>
                <span aria-hidden="true">{row.line}</span>
                <span aria-hidden="true">{row.gone === true ? "-" : " "}</span>
                {row.gone === true ? <del>{row.text}</del> : <code>{row.text}</code>}
              </span>
            ))}
          </pre>
        </figure>
      </div>

      <div className="vr-row">
        <div className="vr-side">
          <h2>ValidationRoom says so</h2>
          <p>
            It asked the app for its notes without signing in, and got them. The pull request&rsquo;s
            check fails, and the comment names the way in and gives your coding agent the words to
            close it.
          </p>
          <p>
            This is a real pull request on our own code.{" "}
            <a href={PR_URL} rel="noreferrer noopener">
              Look at it on GitHub
            </a>
            .
          </p>
        </div>
        <figure className="vr-file">
          <figcaption>Comment on pull request #{EXAMPLE_PR}</figcaption>
          <div className="vr-comment">
            <p className="vr-comment-title">
              ValidationRoom, examples/release-gate: 1 way in opened up, 1 rule broke
            </p>
            <ul>
              <li>
                <code>GET /api/notes</code> now answers a stranger with 1 item: id, text. It was
                closed before.
              </li>
            </ul>
            <p>
              Close it. If it&rsquo;s meant to be open, run <code>npx validationroom map</code>, tick
              it and commit <code>validationroom.map.json</code>.
            </p>
          </div>
        </figure>
      </div>
    </div>
  );
}
