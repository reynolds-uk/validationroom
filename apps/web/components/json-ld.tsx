/**
 * Structured data for search engines and AI systems (schema.org JSON-LD).
 * The data is built from constants in the code, never from user input; "<" is
 * still escaped so nothing in it can close the script tag.
 */
export function JsonLd({ data }: { data: unknown }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
