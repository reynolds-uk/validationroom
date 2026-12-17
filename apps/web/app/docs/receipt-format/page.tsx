import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "Receipt format",
  description: "Every field of a ValidationRoom receipt, and how it maps to the in-toto test-result statement.",
  alternates: { canonical: "/docs/receipt-format" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="receipt-format.md" />;
}
