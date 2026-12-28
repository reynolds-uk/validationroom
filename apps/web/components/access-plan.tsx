"use client";

import { useState } from "react";

// The access map drawn as a floor plan: each request runs up to a wall, stops
// there if the route is closed, and goes through the gap if it is open. The
// app is made up. The last route opens when the example change is made.

type Door = {
  request: string;
  /** What a visitor gets when the route is open, and what it says when it isn't. */
  answer: string;
  state: "open" | "closed";
};

const DOORS: Door[] = [
  { request: "GET /", answer: "The shop’s front page", state: "open" },
  { request: "GET /account", answer: "Sent to sign in", state: "closed" },
  { request: "GET /api/orders", answer: "Refused, 401", state: "closed" },
  { request: "GET /api/products", answer: "40 items: id, price", state: "open" },
];

const CHANGED = "GET /api/customers";

export function AccessPlan() {
  const [changed, setChanged] = useState(true);

  return (
    <figure className="vr-plan">
      <div className="vr-plan-switch" role="group" aria-label="Which map to show">
        <button type="button" aria-pressed={!changed} onClick={() => setChanged(false)}>
          The map you saved
        </button>
        <button type="button" aria-pressed={changed} onClick={() => setChanged(true)}>
          After your AI&rsquo;s next change
        </button>
        <span>An example, on a made-up shop</span>
      </div>

      <table>
        <caption className="sr-only">
          An example access map of a made-up shop: what each route answers to a visitor who
          isn&rsquo;t signed in.
        </caption>
        <thead>
          <tr>
            <th scope="col">A stranger asks for</th>
            <td aria-hidden="true">Your app</td>
            <th scope="col">What they get</th>
            <th scope="col">On your map</th>
          </tr>
        </thead>
        <tbody>
          {DOORS.map((door) => (
            <Row
              key={door.request}
              request={door.request}
              answer={door.answer}
              look={door.state}
              label={door.state === "open" ? "Open on purpose" : "Closed"}
            />
          ))}
          <Row
            request={CHANGED}
            answer={changed ? "212 items: email, name" : "Refused, 401"}
            look={changed ? "opened" : "closed"}
            label={changed ? "Opened by the change" : "Closed"}
          />
        </tbody>
      </table>

      <figcaption aria-live="polite">
        {changed ? (
          <>
            <strong>1 way in opened.</strong> {CHANGED} was closed on the saved map and now answers
            a request with no session. Your coding agent gets the request that got through, and the
            GitHub Action turns the pull request red.
          </>
        ) : (
          <>
            <strong>Nothing to tell you.</strong> Every route answers a stranger the way you said it
            should, so your agent carries on.
          </>
        )}
      </figcaption>
    </figure>
  );
}

function Row({
  request,
  answer,
  look,
  label,
}: {
  request: string;
  answer: string;
  look: "open" | "closed" | "opened";
  label: string;
}) {
  return (
    <tr data-look={look}>
      <th scope="row">{request}</th>
      <td aria-hidden="true" className="vr-plan-track">
        <span className="vr-plan-in" />
        <span className="vr-plan-wall" />
        <span className="vr-plan-out" />
      </td>
      <td className="vr-plan-answer">{answer}</td>
      <td className="vr-plan-state">{label}</td>
    </tr>
  );
}
