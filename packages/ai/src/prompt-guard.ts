/**
 * A last check on every prompt before it leaves the machine (SPEC §3.4). The
 * prompts are built from the app model, the contract, the owner's answers and
 * judged results, none of which should hold a key, a token, a password or a
 * test row. If one ever does, the request is refused and nothing is sent.
 */

const PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: "a JSON Web Token", pattern: /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/ },
  { name: "a Supabase secret key", pattern: /sb_secret_[A-Za-z0-9_-]{8,}/ },
  { name: "a Supabase publishable key", pattern: /sb_publishable_[A-Za-z0-9_-]{8,}/ },
  { name: "an Anthropic key", pattern: /sk-ant-[A-Za-z0-9_-]{8,}/ },
  { name: "an OpenAI or OpenRouter key", pattern: /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{20,}/ },
  { name: "a Google API key", pattern: /\bAIza[A-Za-z0-9_-]{30,}/ },
  { name: "a GitHub token", pattern: /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}/ },
  { name: "an AWS access key", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { name: "a private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  {
    name: "a database URL with a password",
    pattern: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:/@]+:[^\s@/]+@/i,
  },
  { name: "a bearer token", pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/ },
  // Seed markers look like VR-<run>-<TAG>. A prompt with one in it would mean
  // test-row data had reached it, which no prompt builder should allow.
  { name: "a seeded test row", pattern: /\bVR-vr_[a-z0-9]+-[A-Z]+\b/ },
];

/** The kinds of secret or row data found in a text, if any. */
export function findSecrets(text: string): string[] {
  return PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ name }) => name);
}

/** Throws, so nothing is sent, when the system text or prompt holds a secret or row data. */
export function assertPromptClean(request: { system: string; prompt: string }, to: string): void {
  const found = findSecrets(`${request.system}\n${request.prompt}`);
  if (found.length > 0) {
    throw new Error(
      `Refused to send a prompt to ${to}: it looks like it contains ${found.join(" and ")}. ` +
        "Nothing was sent. Please report this at https://github.com/reynolds-uk/validationroom/security.",
    );
  }
}
