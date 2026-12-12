/**
 * A repo as it is written in a receipt, e.g. `github.com/acme/expenses`.
 * Schemes, a trailing slash and `.git` are dropped so it can be compared with
 * a signing identity.
 */
export function normaliseRepo(repo: string): string {
  return withoutTrailingSlashes(
    repo
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, ""),
  ).replace(/\.git$/, "");
}

/** A loop, not a regular expression, so a long run of slashes can't slow it down. */
function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * True when a Sigstore identity belongs to the receipt's repo. A GitHub
 * Actions identity is a URL like
 * `https://github.com/acme/expenses/.github/workflows/verify.yml@refs/heads/main`,
 * so the host and the owner/repo path must match exactly, followed by a
 * slash or nothing at all. An identity that is not a URL (an email, say)
 * cannot be tied to a repo and is refused.
 */
export function identityMatchesRepo(identity: string | undefined, repo: string): boolean {
  if (identity === undefined) {
    return false;
  }
  const expected = normaliseRepo(repo);
  if (expected === "") {
    return false;
  }

  const text = identity.trim().toLowerCase();
  if (!text.startsWith("https://") && !text.startsWith("http://")) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }

  const path = url.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
  const candidate = path === "" ? url.hostname : `${url.hostname}/${path}`;
  return candidate === expected || candidate.startsWith(`${expected}/`);
}
