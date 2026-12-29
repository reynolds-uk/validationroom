"use client";

import { useId, useRef, useState } from "react";

import { useCopy } from "@/components/code-block";

export type CodeTab = {
  id: string;
  label: string;
  code: string;
  /** The file the code goes in, shown above it and never copied with it. */
  file?: string;
};

export function CodeTabs({ tabs }: { tabs: CodeTab[] }) {
  const [selected, setSelected] = useState(0);
  const { copied, copy } = useCopy();
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = tabs.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
    if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    setSelected(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="overflow-hidden rounded-md border border-[var(--border-strong)]">
      <div className="flex items-center border-b border-[var(--border-strong)] bg-[var(--code-bg)]">
        <div
          role="tablist"
          aria-label="Usage examples"
          className="flex min-w-0 flex-1 flex-wrap items-center px-1"
        >
          {tabs.map((tab, index) => {
            const active = index === selected;
            return (
              <button
                key={tab.id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                role="tab"
                type="button"
                id={`${baseId}-tab-${tab.id}`}
                aria-selected={active}
                aria-controls={`${baseId}-panel-${tab.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setSelected(index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className={`h-11 shrink-0 border-b-2 px-3 text-[13px] transition-colors duration-150 ${
                  active
                    ? "border-[var(--fg)] text-[var(--fg)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative">
        <button
          type="button"
          onClick={() => copy(tabs[selected].code)}
          className="absolute right-2.5 top-2.5 z-10 h-8 w-[4.5rem] rounded bg-[var(--bg)] text-[13px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--fg)]"
          aria-label="Copy code to clipboard"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${baseId}-panel-${tab.id}`}
          aria-labelledby={`${baseId}-tab-${tab.id}`}
          hidden={index !== selected}
          className="p-4"
        >
          {tab.file === undefined ? null : (
            <p className="mb-3 pr-20 text-[13px] text-[var(--muted)]">
              In <span className="font-mono">{tab.file}</span>
            </p>
          )}
          <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[13px] leading-6 sm:whitespace-pre" tabIndex={0}>
            <code>{tab.code}</code>
          </pre>
        </div>
      ))}
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}
