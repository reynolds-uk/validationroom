"use client";

import { useState } from "react";

import { TerminalDemo } from "@/components/terminal-demo";

// The three steps, in the order a person meets them. Each one plays its own
// example in the terminal beside it (the indexes match the terminal's scripts).
const STEPS = [
  {
    title: "See it",
    command: "npx validationroom map",
    text: "It asks your running app for every route and page it can find, as a stranger would, and shows what answered. You tick what is meant to be open. The rest needs closing, and it gives you the words to paste to your AI.",
  },
  {
    title: "Keep it",
    command: "npx validationroom map --check",
    text: "Your answers are saved in a small file beside your code. When a change opens something that was closed, your coding agent gets the exact request, and a pull request says so at the top.",
  },
  {
    title: "Test further",
    command: "npx validationroom",
    text: "Agree to rules such as “only the person who wrote a note can read it”. Two test users then sign in and try to break each one. Real requests decide every result. An AI model never does.",
  },
];

export function HowItWorks() {
  const [which, setWhich] = useState(0);
  return (
    <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
      <ol className="vr-steps">
        {STEPS.map((step, index) => (
          <li key={step.title} data-current={which === index}>
            <h3>
              <button type="button" aria-pressed={which === index} onClick={() => setWhich(index)}>
                {step.title}
              </button>
            </h3>
            <p>{step.text}</p>
            <code>{step.command}</code>
          </li>
        ))}
      </ol>
      <div className="min-w-0 lg:sticky lg:top-8 lg:self-start">
        <TerminalDemo which={which} onChoose={setWhich} />
      </div>
    </div>
  );
}
