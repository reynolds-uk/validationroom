import type { Metadata } from "next";

import { RepoDoc } from "@/components/repo-doc";

export const metadata: Metadata = {
  title: "With any coding agent",
  description: "Have Cursor, Codex, Copilot, Gemini CLI, Claude Code or any other coding agent check who can reach what after each change, with one paragraph in AGENTS.md or over MCP.",
  alternates: { canonical: "/docs/agents" },
};

export const dynamic = "force-static";

export default function Page() {
  return <RepoDoc file="mcp.md" />;
}
