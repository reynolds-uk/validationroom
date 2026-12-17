import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "Stop a release when a rule breaks",
  description: "Require the ValidationRoom check in GitHub and in Vercel, so a build that breaks a rule is not merged or released.",
  alternates: { canonical: "/docs/vercel" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="vercel.md" />;
}
