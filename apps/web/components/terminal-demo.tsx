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
  { kind: "output", tone: "dim", text: "Asking for 14 routes and pages as a visitor" },
  { kind: "output", tone: "dim", text: "who isn't signed in…" },
  { kind: "output", mark: "!", tone: "bold", text: "Open, and nobody has said it should be (3)" },
  { kind: "output", tone: "plain", text: "  GET /api/customers  212 items: email, name" },
  { kind: "output", tone: "plain", text: "  GET /api/health     answered with ok" },
  { kind: "output", tone: "plain", text: "  GET /api/products   40 items: id, price" },
  { kind: "output", mark: "✓", tone: "pass", text: "Closed (9)  GET /api/orders and 8 more" },
  { kind: "output", tone: "bold", text: "Which of these are meant to be open?" },
  { kind: "output", tone: "plain", text: "  [ ] GET /api/customers" },
  { kind: "output", tone: "plain", text: "  [x] GET /api/health" },
  { kind: "output", tone: "plain", text: "  [x] GET /api/products" },
  { kind: "output", tone: "fail-bold", text: "1 way in needs closing." },
  { kind: "output", tone: "dim", text: "Paste this to the AI that builds your app:" },
  { kind: "output", tone: "plain", text: "  GET /api/customers answers a request with no" },
  { kind: "output", tone: "plain", text: "  session. Check for a signed-in user on the" },
  { kind: "output", tone: "plain", text: "  server before it reads any data." },
];

const CLAUDE_SCRIPT: Line[] = [
  { kind: "command", text: "Add a CSV download to invoices" },
  { kind: "output", tone: "plain", text: "Added GET /api/invoices/export and a button." },
  { kind: "output", tone: "dim", text: "Asking your app who can reach what…" },
  { kind: "output", mark: "✗", tone: "bold", text: "ValidationRoom asked the running app:" },
  { kind: "output", tone: "plain", text: "  GET /api/invoices/export gives data to a" },
  { kind: "output", tone: "plain", text: "  request with no session: email, total." },
  { kind: "output", tone: "plain", text: "  It is new, and nobody has said it should" },
  { kind: "output", tone: "plain", text: "  be open." },
  { kind: "output", tone: "plain", text: "The export route didn't check who was asking." },
  { kind: "output", tone: "plain", text: "I've added the check the invoices route has," },
  { kind: "output", tone: "plain", text: "and restarted the app." },
  { kind: "output", tone: "dim", text: "Asking your app who can reach what…" },
  { kind: "output", mark: "✓", tone: "pass", text: "GET /api/invoices/export is no longer open." },
];

const RULES_SCRIPT: Line[] = [
  { kind: "command", text: "npx validationroom init" },
  { kind: "output", tone: "plain", text: "Only the user who made a record with" },
  { kind: "output", tone: "plain", text: "POST /api/notes can read, change or delete it." },
  { kind: "output", tone: "plain", text: "Should this always be true?" },
  { kind: "output", tone: "dim", text: "  yes / no (default: yes): yes" },
  { kind: "command", text: "npx validationroom verify" },
  { kind: "output", tone: "fail-bold", text: "1 problem found" },
  { kind: "output", mark: "✗", tone: "fail", text: "Only the user who made a record can read it" },
  { kind: "output", tone: "dim", text: "    user_a made a record. user_b, a different" },
  { kind: "output", tone: "dim", text: "    signed-in user, read it with" },
  { kind: "output", tone: "dim", text: "    GET /api/notes/{id}." },
  { kind: "output", tone: "bold", text: "Held up under test (2)" },
  { kind: "output", mark: "✓", tone: "pass", text: "Private routes refuse a visitor" },
  { kind: "output", mark: "✓", tone: "pass", text: "No secret key reaches the browser" },
];

const SCRIPTS = [
  { label: "The map", folder: "~/shop", prompt: "$", lines: MAP_SCRIPT, caption: "The access map: one command, no rules and no AI key. An example on a made-up shop, shortened to fit." },
  { label: "Your agent", folder: "~/shop", prompt: ">", lines: CLAUDE_SCRIPT, caption: "A coding agent told that its change opened a route, here by the Claude Code plugin. An example, shortened to fit." },
  { label: "Two users", folder: "~/notes", prompt: "$", lines: RULES_SCRIPT, caption: "A rule tested with two signed-in users. An example on a small notes app with one flaw planted on purpose, shortened to fit." },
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

/** Plays an example session once it is on screen. The page around it chooses which. */
export function TerminalDemo({ which, onChoose }: { which: number; onChoose: (index: number) => void }) {
  // shown = lines fully visible; typed = characters of the next command typed so far
  const [shown, setShown] = useState(0);
  const [typed, setTyped] = useState(0);
  const [run, setRun] = useState(0);
  const [seen, setSeen] = useState(false);
  const figureRef = useRef<HTMLElement | null>(null);
  const chosen = SCRIPTS[which] ?? SCRIPTS[0];
  const script: readonly Line[] = chosen.lines;
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const figure = figureRef.current;
    if (figure === null || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(figure);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setShown(0);
    setTyped(0);
    setRun((count) => count + 1);
  }, [which]);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(script.length);
      return;
    }
    if (!seen || shown >= script.length) {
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
  }, [shown, typed, run, script, seen]);

  useEffect(() => {
    const body = bodyRef.current;
    if (body !== null) {
      body.scrollTop = body.scrollHeight;
    }
  }, [shown, typed]);

  const pending = script[shown];
  const finished = shown >= script.length;

  return (
    <figure className="m-0" ref={figureRef}>
      <div className="overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--code-bg)]">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2.5">
          <span className="hidden font-mono text-[13px] text-[var(--subtle)] lg:inline">{chosen.folder}</span>
          <div className="-ml-2 mr-auto flex flex-wrap lg:hidden" role="group" aria-label="Choose an example">
            {SCRIPTS.map((item, index) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={which === index}
                onClick={() => onChoose(index)}
                className={`rounded px-2 py-0.5 text-[13px] hover:bg-[var(--hover)] hover:text-[var(--fg)] ${which === index ? "text-[var(--fg)]" : "text-[var(--subtle)]"}`}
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
            className="rounded px-2 py-0.5 text-[13px] text-[var(--subtle)] lg:ml-auto hover:bg-[var(--hover)] hover:text-[var(--fg)]"
          >
            {finished ? "Replay" : "Restart"}
          </button>
        </div>
        <div
          ref={bodyRef}
          className="h-[23.5rem] sm:h-[27.5rem] overflow-y-auto px-4 py-3 font-mono text-[11px] leading-[1.7] sm:text-[13px]"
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
