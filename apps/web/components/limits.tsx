import { METHODOLOGY } from "@validationroom/sign";

const FAILURE_DETAIL = "For a failure:";

/**
 * What a result shows and doesn't show, printed wherever results are. A page
 * from the public log says less about a failure than a receipt in the job's
 * files does, so that line differs there.
 */
export function Limits({ publicLog = false }: { publicLog?: boolean }) {
  const shows = METHODOLOGY.shows.map((line) =>
    publicLog && line.startsWith(FAILURE_DETAIL)
      ? "For a failure: which rule broke. The request that got through is left out here, so this page shows nobody how to get in. It is in the job's own files."
      : line,
  );
  const doesNotShow = publicLog
    ? [...METHODOLOGY.doesNotShow, "Who can reach what. That is the access map, a separate check that isn't part of a receipt."]
    : METHODOLOGY.doesNotShow;
  return (
    <section className="vr-card mt-6 p-5 sm:p-6" aria-labelledby="limits-heading">
      <h2 id="limits-heading" className="text-sm font-semibold">
        What this shows <span className="font-normal text-[var(--subtle)]">(method {METHODOLOGY.id})</span>
      </h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[var(--muted)]">
        {shows.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h2 className="mt-5 text-sm font-semibold">What it doesn&rsquo;t show</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-[var(--muted)]">
        {doesNotShow.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
