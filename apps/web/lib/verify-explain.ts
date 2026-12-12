// Plain words for the result of checking a receipt, shared by the receipt
// page and the /verify page. The checks themselves are in @validationroom/sign
// (checkReceipt) and lib/log/verify.ts (verifyLogEntry); this only says what
// they found.

export type VerifyStatus = "valid" | "stale" | "expired" | "invalid";
export type Level = "pass" | "note" | "fail";

export interface VerifyFacts {
  status: VerifyStatus;
  /** True when a signature bundle was present and verified. */
  signed: boolean;
  /** True when the receipt carried a signature bundle at all. */
  hasBundle: boolean;
  /** The certificate identity that signed it, when it verified. */
  identity?: string;
  /** Whether the receipt is in the public log, when that was checked. */
  inLog?: { id: string; chainOk: boolean };
  expiresAt?: string;
  problems: string[];
  notes: string[];
}

export interface VerifyExplanation {
  headline: string;
  level: Level;
  lines: { level: Level; text: string }[];
}

const HEADLINE: Record<VerifyStatus, { text: string; level: Level }> = {
  valid: { text: "The receipt checks out", level: "pass" },
  stale: { text: "The receipt checks out, but a newer one replaces it", level: "note" },
  expired: { text: "The receipt checks out, but it has expired", level: "note" },
  invalid: { text: "The receipt doesn't check out", level: "fail" },
};

function sentence(text: string): string {
  const trimmed = text.trim();
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

/** Where a GitHub Actions identity says the receipt was signed from, if it is one. */
export function describeIdentity(identity: string): string {
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(\.github\/workflows\/[^@]+)@(.+)$/.exec(
    identity,
  );
  if (match === null) {
    return identity;
  }
  const [, repo, workflow, ref] = match;
  return `the ${workflow} workflow in ${repo}, on ${ref}`;
}

export function explainVerify(facts: VerifyFacts): VerifyExplanation {
  const lines: VerifyExplanation["lines"] = [];

  if (facts.signed && facts.identity !== undefined) {
    lines.push({
      level: "pass",
      text: `The signature verifies with Sigstore. It was made by ${describeIdentity(facts.identity)}.`,
    });
  } else if (!facts.hasBundle) {
    lines.push({
      level: "note",
      text: "There is no signature, so this only shows what the file says. A receipt made in CI is signed; one made on a laptop usually isn't.",
    });
  }

  if (facts.inLog !== undefined) {
    lines.push(
      facts.inLog.chainOk
        ? {
            level: "pass",
            text: `It is in the public log as ${facts.inLog.id}, and the log's hash chain up to it is unbroken.`,
          }
        : {
            level: "fail",
            text: `It is in the public log as ${facts.inLog.id}, but the log's hash chain doesn't add up.`,
          },
    );
  }

  for (const problem of facts.problems) {
    lines.push({ level: "fail", text: sentence(problem) });
  }
  for (const note of facts.notes) {
    lines.push({ level: "note", text: sentence(note) });
  }

  const headline =
    facts.status === "valid" && !facts.hasBundle
      ? { text: "The receipt reads correctly, but it isn't signed", level: "note" as const }
      : HEADLINE[facts.status];
  return { headline: headline.text, level: headline.level, lines };
}

/** A receipt id from what someone pasted: the id itself, or a /r/<id> link. */
export function receiptIdFrom(input: string): string {
  const trimmed = input.trim();
  const match = /\/r\/([^/?#\s]+)/.exec(trimmed);
  return decodeURIComponent(match?.[1] ?? trimmed);
}
