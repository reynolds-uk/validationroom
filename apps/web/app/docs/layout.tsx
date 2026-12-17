import { DocsNav, DocsOnThisPage, DocsPager } from "@/components/docs-nav";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vr-container py-8 lg:py-12">
      <div className="grid gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_12rem] xl:gap-12">
        <aside className="lg:sticky lg:top-8 lg:max-h-[calc(100vh-4rem)] lg:self-start lg:overflow-y-auto lg:pr-2">
          <DocsNav />
        </aside>
        <div className="min-w-0">
          <article id="docs-article" className="prose-vr max-w-[46rem]">
            {children}
          </article>
          <div className="max-w-[46rem]">
            <DocsPager />
          </div>
        </div>
        <aside className="hidden xl:sticky xl:top-8 xl:block xl:self-start">
          <DocsOnThisPage />
        </aside>
      </div>
    </div>
  );
}
