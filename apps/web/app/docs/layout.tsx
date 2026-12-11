export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vr-container py-12 sm:py-16">
      <article className="prose-vr mx-auto max-w-[46rem]">{children}</article>
    </div>
  );
}
