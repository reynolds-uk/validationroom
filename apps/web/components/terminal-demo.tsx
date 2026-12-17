"use client";

import { useEffect, useRef, useState } from "react";

type Tone = "plain" | "dim" | "pass" | "fail" | "warn" | "bold" | "fail-bold";

type Line =
  | { kind: "command"; text: string }
  | { kind: "output"; text: string; tone?: Tone; mark?: "✓" | "✗" | "!" };

// Example sessions against two test apps in fixtures/, each with flaws planted
// on purpose. The output follows what the CLI prints; timings are shortened.
const SUPABASE_SCRIPT: Line[] = [
  { kind: "command", text: "npx validationroom doctor" },
  { kind: "output", mark: "✓", tone: "pass", text: "Node.js     version 22.11.0" },
  { kind: "output", mark: "✓", tone: "pass", text: "Docker      running" },
  { kind: "output", mark: "✓", tone: "pass", text: "Supabase    running at http://127.0.0.1:54321" },
  { kind: "output", mark: "✓", tone: "pass", text: "App         expenses: Next.js with Supabase" },
  { kind: "output", mark: "✓", tone: "pass", text: "AI key      2 AI vendors, Anthropic and Google. Each checks the other's rules." },
  { kind: "output", mark: "!", tone: "warn", text: "Contract    no validationroom.yaml yet" },
  { kind: "output", tone: "dim", text: "Next: Draft your rules: npx validationroom init" },
  { kind: "command", text: "npx validationroom init" },
  { kind: "output", tone: "plain", text: "What ValidationRoom found in your app:" },
  {
    kind: "output",
    tone: "dim",
    text: "  - 2 tables: 2 have policies that decide who sees what (public.expenses, public.profiles).",
  },
  { kind: "output", tone: "dim", text: "  - People sign in with Supabase." },
  {
    kind: "output",
    tone: "plain",
    text: "Should admins see everyone's expenses? (applies to public.expenses)",
  },
  { kind: "output", tone: "dim", text: "  yes / no (default: yes): yes" },
  { kind: "output", tone: "plain", text: "Proposed 6 rules from 2 configured model vendors." },
  { kind: "output", tone: "plain", text: "Contract: validationroom.yaml (7 rules)" },
  { kind: "command", text: "npx validationroom verify" },
  { kind: "output", tone: "bold", text: "ValidationRoom verify: expenses" },
  { kind: "output", tone: "fail-bold", text: "1 problem found" },
  { kind: "output", mark: "✗", tone: "fail", text: "Staff can't make themselves admin" },
  {
    kind: "output",
    tone: "dim",
    text: '    vr_a changed role on their own public.profiles row from "member" to "admin".',
  },
  { kind: "output", tone: "bold", text: "Held up under test (6)" },
  { kind: "output", mark: "✓", tone: "pass", text: "Staff can only see and change their own expenses" },
  { kind: "output", mark: "✓", tone: "pass", text: "Admins can see everyone's expenses" },
  { kind: "output", mark: "✓", tone: "pass", text: "Anonymous visitors can't read expenses or profiles" },
  { kind: "output", mark: "✓", tone: "pass", text: "Receipt files are private to the person who uploaded them" },
  { kind: "output", mark: "✓", tone: "pass", text: "The expenses API requires a signed-in user" },
  { kind: "output", mark: "✓", tone: "pass", text: "No secret key is written into the code or reaches the browser" },
  { kind: "output", tone: "bold", text: "Ways into your data" },
  { kind: "output", mark: "✓", tone: "pass", text: "Tables           2 of 2 have a rule" },
  { kind: "output", mark: "✓", tone: "pass", text: "Storage buckets  1 of 1 have a rule" },
  { kind: "output", mark: "✓", tone: "pass", text: "API routes       3 of 3 have a rule" },
  { kind: "output", tone: "plain", text: "Results: 1 failed · 6 held · 0 not tested · 0 notes" },
  { kind: "output", tone: "dim", text: "Report: .validationroom/report.md" },
  { kind: "output", tone: "dim", text: "Receipt: .validationroom/receipt.json" },
  { kind: "output", tone: "fail-bold", text: "Policy: failed: 1 rule failed." },
  { kind: "output", tone: "dim", text: "Passport: .validationroom/passport.json (1 run)" },
];

const NODE_SCRIPT: Line[] = [
  { kind: "command", text: "npx validationroom start" },
  {
    kind: "output",
    tone: "dim",
    text: "This app doesn't use Supabase, so there's no database to start.",
  },
  { kind: "output", tone: "dim", text: "Start your app (npm run dev), then run npx validationroom." },
  { kind: "command", text: "npx validationroom init" },
  { kind: "output", tone: "plain", text: "What ValidationRoom found in your app:" },
  {
    kind: "output",
    tone: "dim",
    text: "  - No Supabase project, so there are no tables to test. The app's own routes are tested.",
  },
  {
    kind: "output",
    tone: "dim",
    text: "  - 6 API routes: GET /, GET /login, GET /api/notes, POST /api/notes, GET /api/secret, ...",
  },
  {
    kind: "output",
    tone: "plain",
    text: "Which of these should a visitor who isn't signed in be able to use?",
  },
  { kind: "output", tone: "dim", text: "  Numbers, all, none, or Enter to take the guess: 1, 2" },
  {
    kind: "output",
    tone: "plain",
    text: "Note: Found 6 routes by reading the code. There may be more.",
  },
  { kind: "output", tone: "plain", text: "Contract: validationroom.yaml (4 rules)" },
  { kind: "command", text: "npx validationroom verify" },
  { kind: "output", tone: "bold", text: "ValidationRoom verify: node-notes" },
  { kind: "output", tone: "fail-bold", text: "2 problems found" },
  { kind: "output", mark: "✗", tone: "fail", text: "The notes API needs a signed-in user" },
  { kind: "output", tone: "dim", text: "    GET /api/notes answered anon with HTTP 200." },
  { kind: "output", mark: "✗", tone: "fail", text: "The dashboard shows nothing private to a visitor" },
  {
    kind: "output",
    tone: "dim",
    text: "    GET /dashboard showed text from the rule's list (must_not_contain[0])",
  },
  { kind: "output", tone: "dim", text: "    to a visitor who isn't signed in (HTTP 200)." },
  { kind: "output", tone: "bold", text: "Held up under test (2)" },
  { kind: "output", mark: "✓", tone: "pass", text: "The account page sends visitors to sign in" },
  { kind: "output", mark: "✓", tone: "pass", text: "No secret key is written into the code or reaches the browser" },
  { kind: "output", tone: "bold", text: "Ways into your data" },
  { kind: "output", mark: "✓", tone: "pass", text: "Tables           reached through the app only" },
  { kind: "output", mark: "✓", tone: "pass", text: "API routes       4 of 4 have a rule; 2 listed as public" },
  { kind: "output", tone: "plain", text: "Results: 2 failed · 2 held · 0 not tested · 0 notes" },
  { kind: "output", tone: "dim", text: "Receipt: .validationroom/receipt.json (app-only run, no database tests)" },
  { kind: "output", tone: "fail-bold", text: "Policy: failed: 2 rules failed." },
];

const SCRIPTS = [
  { label: "A Supabase app", folder: "~/expenses", lines: SUPABASE_SCRIPT, caption: "An example run on the test expenses app in the repo, which has one flaw planted on purpose. Timings are shortened." },
  { label: "Any other app", folder: "~/node-notes", lines: NODE_SCRIPT, caption: "An example run on a small Node app in the repo with no database, which has two flaws planted on purpose. Timings are shortened." },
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
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
          <span className="ml-2 font-mono text-xs text-[var(--subtle)]">{chosen.folder}</span>
          <div className="ml-auto flex gap-1" role="group" aria-label="Choose an example">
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
            <TerminalLine key={`${run}-${index}`} line={line} first={index === 0} />
          ))}
          {pending?.kind === "command" ? (
            <p className={`whitespace-pre ${shown === 0 ? "" : "mt-3"}`}>
              <span className="text-[var(--not-reproduced)]">$ </span>
              <span className="text-[var(--fg)]">{pending.text.slice(0, typed)}</span>
              <span className="vr-caret" />
            </p>
          ) : null}
          {finished ? (
            <p className="mt-3">
              <span className="text-[var(--not-reproduced)]">$ </span>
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

function TerminalLine({ line, first }: { line: Line; first: boolean }) {
  if (line.kind === "command") {
    return (
      <p className={`whitespace-pre ${first ? "" : "mt-3"}`}>
        <span className="text-[var(--not-reproduced)]">$ </span>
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
