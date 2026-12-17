import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "With Claude Code or Cursor",
  description: "Run ValidationRoom from a coding agent over MCP: draft the rules, run a verify and read the results.",
  alternates: { canonical: "/docs/agents" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="mcp.md" />;
}
