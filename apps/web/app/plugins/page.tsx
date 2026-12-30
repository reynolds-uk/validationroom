import type { Metadata } from "next";

import { registry } from "@/lib/registry";

export const metadata: Metadata = {
  title: "Plugins",
  description:
    "The plugins that run each ValidationRoom rule type, with their versions, the rule types they test and what each is allowed to reach.",
  alternates: { canonical: "/plugins" },
};

export default function PluginsPage() {
  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="max-w-[46rem]">
        <h1 className="vr-heading text-3xl font-semibold sm:text-4xl">Plugins</h1>
        <p className="mt-4 text-[17px] leading-7 text-[var(--muted)]">
          An entry names the rule types a plugin proves and the targets it may reach. The runner
          enforces the manifest for every plugin and every target, and a plugin never receives a
          service key.
        </p>
        <p className="mt-4 rounded-md border border-[var(--border)] px-4 py-3 text-sm text-[var(--muted)]">
          The same entries are served as JSON at{" "}
          <code className="font-mono text-xs">/api/registry</code>. Third-party plugins are listed
          after review.
        </p>
      </div>

      <ul className="mt-8 grid gap-4 md:grid-cols-2">
        {registry.map((plugin) => (
          <li key={plugin.id} className="vr-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-mono text-sm">{plugin.id}</h2>
              <span className="font-mono text-xs text-[var(--muted)]">v{plugin.version}</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{plugin.description}</p>
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
              <dt className="text-[var(--muted)]">Kind</dt>
              <dd className="font-mono">{plugin.kind}</dd>
              <dt className="text-[var(--muted)]">Source</dt>
              <dd className="font-mono">{plugin.firstParty ? "first-party" : plugin.id.startsWith("example/") ? "our example, not published" : "third-party"}</dd>
              {plugin.status === "planned" ? (
                <>
                  <dt className="text-[var(--muted)]">Status</dt>
                  <dd className="font-mono">planned</dd>
                </>
              ) : null}
              {plugin.handles ? (
                <>
                  <dt className="text-[var(--muted)]">Proves</dt>
                  <dd className="font-mono">{plugin.handles.join(", ")}</dd>
                </>
              ) : null}
              {plugin.permissions ? (
                <>
                  <dt className="text-[var(--muted)]">Targets</dt>
                  <dd className="font-mono">{plugin.permissions.targets.join(", ")}</dd>
                  <dt className="text-[var(--muted)]">Seeding</dt>
                  <dd className="font-mono">
                    {plugin.permissions.needsServiceRole ? "service role" : "no service role"}
                  </dd>
                </>
              ) : null}
              {plugin.npm ? (
                <>
                  <dt className="text-[var(--muted)]">Package</dt>
                  <dd className="break-all font-mono">{plugin.npm}</dd>
                </>
              ) : null}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
