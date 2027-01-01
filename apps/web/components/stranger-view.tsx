import { STRANGER_VIEW } from "@/lib/stranger-view";

const SIDES = [
  { ...STRANGER_VIEW.before, state: "closed", when: "Before the change", verdict: "Refused" },
  { ...STRANGER_VIEW.after, state: "open", when: "After the change", verdict: "Gets the notes" },
];

/** The same request to the example app, before and after its sign-in check goes missing. */
export function StrangerView() {
  return (
    <figure className="vr-stranger">
      <figcaption>A stranger asks our example app for its notes</figcaption>
      {SIDES.map((side) => (
        <div key={side.state} data-state={side.state}>
          <p>{side.when}</p>
          <p className="vr-stranger-verdict">{side.verdict}</p>
          <pre tabIndex={0} aria-label={`The request and the answer, ${side.when.toLowerCase()}`}>
            {`${STRANGER_VIEW.request}\n${side.status}  ${side.body}`}
          </pre>
        </div>
      ))}
    </figure>
  );
}
