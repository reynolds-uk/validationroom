import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "Write your own check",
  description: "Write a check or a journey in a few lines of YAML: one request, or several steps as different test users.",
  alternates: { canonical: "/docs/checks" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="checks.md" />;
}
