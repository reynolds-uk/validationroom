import { getReadStore, LogNotConfiguredError } from "@/lib/log/supabase";
import { badgeSvg, buildPassport, type PassportStatus } from "@/lib/passport";
import { samplePassportRepo, samplePassportRuns } from "@/lib/sample-passport";

export const dynamic = "force-dynamic";

async function statusFor(owner: string, repo: string): Promise<PassportStatus> {
  if (owner === "example" && repo === "expenses") {
    return buildPassport(samplePassportRepo, samplePassportRuns).status;
  }
  try {
    const name = `github.com/${owner}/${repo}`;
    const entries = (await getReadStore().list()).filter((entry) => entry.repo === name);
    return buildPassport(
      name,
      entries.map((entry) => ({
        id: entry.id,
        commit: entry.commit,
        createdAt: entry.createdAt,
        receipt: entry.receipt,
      })),
    ).status;
  } catch (error) {
    if (error instanceof LogNotConfiguredError) {
      return "none";
    }
    throw error;
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ owner: string; repo: string }> },
): Promise<Response> {
  const { owner, repo } = await params;
  return new Response(badgeSvg(await statusFor(owner, repo)), {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      // Short, so a badge follows a new receipt within minutes.
      "cache-control": "public, max-age=300, s-maxage=300",
    },
  });
}
