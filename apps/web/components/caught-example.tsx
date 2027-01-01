import Link from "next/link";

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
    <div className="vr-row">
      <div className="vr-side">
        <h2>Four lines went missing</h2>
        <p>
          They were the check that stopped a stranger reading the notes. The rest of the app works as
          it did before.
        </p>
        <p>
          ValidationRoom asked for the notes without signing in, got them, and left this comment. It
          names the way in that opened and says what to do about it.
        </p>
        <p>
          This is a{" "}
          <a href={PR_URL} rel="noreferrer noopener">
            real pull request
          </a>{" "}
          on our own code. To see the same thing happen on your machine in a few seconds, run{" "}
          <code>npx validationroom demo</code>, or <Link href="/docs/demo">watch a recording</Link>.
        </p>
      </div>
      <div className="grid min-w-0 gap-5">
        <figure className="vr-file">
          <figcaption>The change, in server.js</figcaption>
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
        <figure className="vr-file">
          <figcaption>What ValidationRoom said about it</figcaption>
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
