import { METHODOLOGY } from "@validationroom/sign";

/** What a result shows and doesn't show, printed wherever results are. */
export function Limits() {
  return (
    <section className="vr-card mt-6 p-5 sm:p-6" aria-labelledby="limits-heading">
      <h2 id="limits-heading" className="text-sm font-semibold">
        What this shows <span className="font-normal text-[var(--subtle)]">(method {METHODOLOGY.id})</span>
      </h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[var(--muted)]">
        {METHODOLOGY.shows.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h2 className="mt-5 text-sm font-semibold">What it doesn&rsquo;t show</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[var(--muted)]">
        {METHODOLOGY.doesNotShow.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
