"use client";

import { useEffect, useRef, useState } from "react";

type Tone = "plain" | "dim" | "pass" | "fail" | "warn" | "bold" | "fail-bold";

type Line =
  | { kind: "command"; text: string }
  | { kind: "output"; text: string; tone?: Tone; mark?: "✓" | "✗" | "!" };

// Example sessions. The output follows what the CLI and the Claude Code plugin
// print, cut short to fit. The app is made up.
const MAP_SCRIPT: Line[] = [
  { kind: "command", text: "npx validationroom map" },
  { kind: "output", tone: "dim", text: "Asking for 14 routes and pages at http://localhost:3000" },
  { kind: "output", tone: "dim", text: "as a visitor who isn't signed in…" },
  { kind: "output", tone: "bold", text: "Who can reach what: shop" },
  { kind: "output", mark: "!", tone: "warn", text: "Open, and nobody has said it should be (3)" },
  { kind: "output", tone: "plain", text: "    GET /api/customers  answered with 212 items: email, name, phone" },
  { kind: "output", tone: "plain", text: "    GET /api/health     answered with ok" },
  { kind: "output", tone: "plain", text: "    GET /api/products   answered with 40 items: id, name, price" },
  { kind: "output", mark: "✓", tone: "pass", text: "Closed (9)  GET /api/orders, GET /account and 7 more" },
  { kind: "output", tone: "dim", text: "– Pages that open (2)  GET /, GET /login" },
  { kind: "output", tone: "bold", text: "Which of these are meant to be open to everyone?" },
  { kind: "output", tone: "plain", text: "  [ ] GET /api/customers" },
  { kind: "output", tone: "plain", text: "  [x] GET /api/health" },
  { kind: "output", tone: "plain", text: "  [x] GET /api/products" },
  { kind: "output", tone: "dim", text: "Saved validationroom.map.json. Commit it." },
  { kind: "output", tone: "fail-bold", text: "1 way in needs closing." },
  { kind: "output", tone: "dim", text: "Paste this to the AI that builds your app:" },
  { kind: "output", tone: "plain", text: "  GET /api/customers answers a request with no session. Check" },
  { kind: "output", tone: "plain", text: "  for a signed-in user on the server before it reads any data." },
];

const CLAUDE_SCRIPT: Line[] = [
  { kind: "command", text: "Add a CSV download to the invoices page" },
  { kind: "output", tone: "plain", text: "Added GET /api/invoices/export and a button on the page." },
  { kind: "output", tone: "dim", text: "Asking your app who can reach what…" },
  { kind: "output", mark: "✗", tone: "fail", text: "ValidationRoom asked the running app after your changes:" },
  { kind: "output", tone: "plain", text: "    GET /api/invoices/export gives data to a request with no" },
  { kind: "output", tone: "plain", text: "    session: answered with email, invoice, total. It is new, and" },
  { kind: "output", tone: "plain", text: "    nobody has said it should be open." },
  { kind: "output", tone: "plain", text: "The export route didn't check who was asking. I've added the" },
  { kind: "output", tone: "plain", text: "same check the invoices route has, and restarted the app." },
  { kind: "output", tone: "dim", text: "Asking your app who can reach what…" },
  { kind: "output", mark: "✓", tone: "pass", text: "ValidationRoom: GET /api/invoices/export is no longer open." },
];

const RULES_SCRIPT: Line[] = [
  { kind: "command", text: "npx validationroom init" },
  { kind: "output", tone: "plain", text: "Only the user who made a record with POST /api/notes can read," },
  { kind: "output", tone: "plain", text: "change or delete it. Should this always be true?" },
  { kind: "output", tone: "dim", text: "  yes / no (default: yes): yes" },
  { kind: "output", tone: "plain", text: "Contract: validationroom.yaml (3 rules)" },
  { kind: "command", text: "npx validationroom verify" },
  { kind: "output", tone: "fail-bold", text: "1 problem found" },
  { kind: "output", mark: "✗", tone: "fail", text: "Only the user who made a record can read, change or delete it" },
  { kind: "output", tone: "dim", text: "    user_a made a record with POST /api/notes. user_b, a different" },
  { kind: "output", tone: "dim", text: "    signed-in user, read it with GET /api/notes/{id}." },
  { kind: "output", tone: "bold", text: "Held up under test (2)" },
  { kind: "output", mark: "✓", tone: "pass", text: "Routes that need a signed-in user refuse a visitor" },
  { kind: "output", mark: "✓", tone: "pass", text: "No secret key is written into the code or reaches the browser" },
  { kind: "output", tone: "dim", text: "Report: .validationroom/report.md" },
];

const SCRIPTS = [
  { label: "See", folder: "~/shop", prompt: "$", lines: MAP_SCRIPT, caption: "The access map: one command, no rules and no AI key. An example on a made-up shop, cut short to fit." },
  { label: "While Claude works", folder: "Claude Code", prompt: ">", lines: CLAUDE_SCRIPT, caption: "The Claude Code plugin, when a change opens a route. An example, cut short to fit." },
  { label: "One user against another", folder: "~/notes", prompt: "$", lines: RULES_SCRIPT, caption: "Rules, tested with two signed-in users. An example on a small notes app with one flaw planted on purpose." },
] as const;

const TONE_CLASS: Record<Tone, string> = {
  plain: "text-[var(--fg)]",
  dim: "text-[var(--subtle)]",
  pass: "text-[var(--fg)]",
  fail: "text-[var(--fg)]",
  warn: "text-[var(--fg)]",
  bold: "font-semibold text-[var(--fg)]",
  "fail-bold": "font-semibold text-[var(--proven-fail)]",
};

const MARK_CLASS = {
  "✓": "text-[var(--not-reproduced)]",
  "✗": "text-[var(--proven-fail)]",
  "!": "text-[var(--advisory)]",
} as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function TerminalDemo() {
  // shown = lines fully visible; typed = characters of the next command typed so far
  const [shown, setShown] = useState(0);
  const [typed, setTyped] = useState(0);
  const [run, setRun] = useState(0);
  const [which, setWhich] = useState(0);
  const chosen = SCRIPTS[which] ?? SCRIPTS[0];
  const script: readonly Line[] = chosen.lines;
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(script.length);
      return;
    }
    if (shown >= script.length) {
      return;
    }
    const next = script[shown];
    let timer: ReturnType<typeof setTimeout>;
    if (next?.kind === "command" && typed < next.text.length) {
      timer = setTimeout(() => setTyped((count) => count + 1), typed === 0 ? 700 : 35);
    } else {
      timer = setTimeout(
        () => {
          setShown((count) => count + 1);
          setTyped(0);
        },
        next?.kind === "command" ? 350 : 110,
      );
    }
    return () => clearTimeout(timer);
  }, [shown, typed, run, script]);

  useEffect(() => {
    const body = bodyRef.current;
    if (body !== null) {
      body.scrollTop = body.scrollHeight;
    }
  }, [shown, typed]);

  const pending = script[shown];
  const finished = shown >= script.length;

  return (
    <figure className="m-0">
      <div className="overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--code-bg)] shadow-[0_0_0_1px_var(--border),0_24px_60px_-30px_rgba(0,0,0,0.6)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="ml-2 font-mono text-xs text-[var(--subtle)]">{chosen.folder}</span>
          <div className="ml-auto flex flex-wrap gap-1" role="group" aria-label="Choose an example">
            {SCRIPTS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={which === index}
                onClick={() => {
                  setWhich(index);
                  setShown(0);
                  setTyped(0);
                  setRun((count) => count + 1);
                }}
                className={`rounded px-2 py-0.5 font-mono text-xs hover:bg-[var(--hover)] hover:text-[var(--fg)] ${which === index ? "text-[var(--fg)]" : "text-[var(--subtle)]"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setShown(0);
              setTyped(0);
              setRun((count) => count + 1);
            }}
            className="rounded px-2 py-0.5 font-mono text-xs text-[var(--subtle)] hover:bg-[var(--hover)] hover:text-[var(--fg)]"
          >
            {finished ? "Replay" : "Restart"}
          </button>
        </div>
        <div
          ref={bodyRef}
          className="h-[25rem] overflow-y-auto px-4 py-3 font-mono text-[12.5px] leading-[1.7] sm:text-[13px]"
          aria-hidden="true"
        >
          {script.slice(0, shown).map((line, index) => (
            <TerminalLine key={`${run}-${index}`} line={line} first={index === 0} prompt={chosen.prompt} />
          ))}
          {pending?.kind === "command" ? (
            <p className={`whitespace-pre ${shown === 0 ? "" : "mt-3"}`}>
              <span className="text-[var(--not-reproduced)]">{chosen.prompt} </span>
              <span className="text-[var(--fg)]">{pending.text.slice(0, typed)}</span>
              <span className="vr-caret" />
            </p>
          ) : null}
          {finished ? (
            <p className="mt-3">
              <span className="text-[var(--not-reproduced)]">{chosen.prompt} </span>
              <span className="vr-caret" />
            </p>
          ) : null}
        </div>
        <ol className="sr-only">
          {script.map((line, index) => (
            <li key={index}>
              {line.kind === "command" ? `Command: ${line.text}` : `${line.mark ?? ""} ${line.text}`}
            </li>
          ))}
        </ol>
      </div>
      <figcaption className="mt-3 text-sm text-[var(--subtle)]">
        {chosen.caption}
      </figcaption>
    </figure>
  );
}

function TerminalLine({ line, first, prompt }: { line: Line; first: boolean; prompt: string }) {
  if (line.kind === "command") {
    return (
      <p className={`whitespace-pre ${first ? "" : "mt-3"}`}>
        <span className="text-[var(--not-reproduced)]">{prompt} </span>
        <span className="text-[var(--fg)]">{line.text}</span>
      </p>
    );
  }
  const tone = line.tone ?? "plain";
  return (
    <p className={`whitespace-pre-wrap ${TONE_CLASS[tone]}`}>
      {line.mark === undefined ? (
        <span className="pl-2">{line.text}</span>
      ) : (
        <>
          <span className={`pl-2 ${MARK_CLASS[line.mark]}`}>{line.mark}</span> {line.text}
        </>
      )}
    </p>
  );
}
