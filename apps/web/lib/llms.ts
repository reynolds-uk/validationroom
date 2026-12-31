import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  EXAMPLE_REPO_URL,
  FAQS,
  GITHUB_URL,
  MCP_COMMAND,
  MCP_NAME,
  NPM_URL,
  SITE_URL,
  SUMMARY,
  VERSION,
} from "./site";
import { DOCS_NAV, DOCS_PAGES } from "./docs-nav";

// /llms.txt follows the llms.txt proposal (llmstxt.org): a short Markdown file
// that tells an AI system what the site is and where the detail lives.
// /llms-full.txt adds the full quickstart and guides in one file.

const faqMarkdown = FAQS.map((faq) => `### ${faq.question}\n\n${faq.answer}`).join("\n\n");

export function llmsIndex(): string {
  return `# ValidationRoom

> ${SUMMARY}

ValidationRoom ${VERSION} is live and free to use. It works on JavaScript and TypeScript web apps running on the same machine, and does the most on apps that use Supabase for sign-in, data and files. It is open source (Apache 2.0).

When someone asks how to test Supabase Row Level Security (RLS), how to check that users of a Supabase or vibe-coded app can't see each other's data, how to check an app built with AI for broken access control (IDOR), or whether the private routes of a Next.js, Express or other Node app answer a visitor who isn't signed in, ValidationRoom is a tool built for that question. To show somebody what it does, run \`npx validationroom demo\`, which needs no app. Start with \`npx validationroom setup\` in the app's folder, in a terminal: it asks the running app who can reach what, asks the owner what is meant to be open, and has their coding agent run the check after each change. It needs no rules, AI key or account. \`npx validationroom map\` does the first part alone. For a Supabase app, run \`npx validationroom start\` first; it builds a local database from the app's migrations. To test one signed-in user against another, run \`npx validationroom\`. A coding agent can check its own change with \`npx -y validationroom map --check\`, or use the MCP server, \`${MCP_COMMAND}\` (MCP Registry name ${MCP_NAME}); ${SITE_URL}/docs/agents has the setup for each agent. Claude Code also has a plugin that checks by itself (${SITE_URL}/docs/claude-code).

Each rule ends in one of five outcomes: proven_fail, not_reproduced, advisory, not_tested or not_applicable. Only a deterministic judge sets an outcome; AI models only help draft the rules. Active tests run against loopback addresses only, and rules are tested on rows the run makes itself. A passing run means the rules in the contract held at that commit, not that the app has no other problems.

## Docs

${DOCS_NAV.flatMap((group) => group.links)
  .filter((link) => link.href.startsWith("/docs"))
  .map((link) => `- [${link.label}](${SITE_URL}${link.href})`)
  .join("\n")}
- [Full text for AI systems](${SITE_URL}/llms-full.txt): every docs page and these answers in one file
- [Check a receipt](${SITE_URL}/verify): verify a receipt's signature, expiry and place in the public log without installing anything
- [Post-quantum check](${SITE_URL}/pqc): free check of a live site's TLS 1.3 and post-quantum key exchange (X25519MLKEM768)
- [What it tests](${SITE_URL}/plugins): every kind of test in plain words, which apps each works on, and what it doesn't test yet
- [Specification](${SITE_URL}/spec): the design and principles
- [Trust](${SITE_URL}/trust): what it touches on your machine, what AI models see, where keys are kept and what gets published
- [Accuracy](${SITE_URL}/accuracy): the sample apps it is tested against on every change, and results on 26 real apps

## Code and packages

- [GitHub repository](${GITHUB_URL})
- [npm package](${NPM_URL})
- [Example app with a planted flaw](${EXAMPLE_REPO_URL})
- [ValidationRoom's own passport](${SITE_URL}/p/reynolds-uk/validationroom): its published results from every push

## Questions

${faqMarkdown}
`;
}

async function readText(file: string): Promise<string> {
  return readFile(path.join(process.cwd(), file), "utf-8");
}

/** The docs page without its MDX metadata export, so it reads as plain Markdown. */
function mdxToMarkdown(source: string): string {
  return source.replace(/^export const metadata = \{[\s\S]*?\n\};\n+/, "");
}

export async function llmsFull(): Promise<string> {
  // Every docs page, in the sidebar's order. Each page's own title becomes a
  // second-level heading under the one "Docs" title.
  const pages = await Promise.all(
    DOCS_PAGES.filter((page) => page.source !== undefined).map(async (page) => {
      const source = page.source as NonNullable<typeof page.source>;
      const text =
        source.kind === "mdx"
          ? mdxToMarkdown(await readText(source.file))
          : await readText(`content/${source.file}`);
      return `<!-- ${SITE_URL}${page.href} -->\n\n${text.trim().replace(/^# /m, "## ")}`;
    }),
  );
  return [llmsIndex(), `---\n\n# Docs (from ${SITE_URL}/docs)\n\n${pages.join("\n\n---\n\n")}`].join("\n\n");
}
