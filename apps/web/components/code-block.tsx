"use client";

import { useEffect, useRef, useState } from "react";

function legacyCopy(text: string) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand("copy");
  } finally {
    document.body.removeChild(area);
  }
}

/** Copies text, and says so for a moment afterwards. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      legacyCopy(text);
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }
  return { copied, copy };
}

/** Commands or a short file, with a copy button. */
export function CodeBlock({ code, label, prompt = false }: { code: string; label: string; prompt?: boolean }) {
  const { copied, copy } = useCopy();
  return (
    <div className="flex items-start gap-3 rounded-md border border-[var(--border-strong)] py-2.5 pl-4 pr-2.5">
      <pre
        className={`min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap py-1 font-mono leading-6 [overflow-wrap:anywhere] sm:whitespace-pre ${prompt ? "text-[14px] sm:text-[15px]" : "text-[13px]"}`}
        tabIndex={0}
        aria-label={label}
      >
        <code>
          {prompt ? (
            <span aria-hidden="true" className="select-none text-[var(--subtle)]">
              ${" "}
            </span>
          ) : null}
          {code}
        </code>
      </pre>
      <button
        type="button"
        onClick={() => copy(code)}
        className="h-8 w-14 sm:w-[4.5rem] shrink-0 rounded text-[13px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--fg)]"
        aria-label={`Copy: ${label}`}
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}
