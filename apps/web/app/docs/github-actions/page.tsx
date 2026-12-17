import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "In GitHub Actions",
  description: "Run ValidationRoom on every push and pull request with the GitHub Action, with or without Supabase.",
  alternates: { canonical: "/docs/github-actions" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="action.md" />;
}
