import type { Receipt } from "@validationroom/core/types";

// Example data for the site. M6 replaces this with receipts read from the log.
export const sampleReceipt: Receipt = {
  subject: {
    repo: "github.com/acme/expenses",
    commit: "9f2c1e7a4b6d8c0f3a5e7b9d1c3f5a7e9b0d2c4e",
    schema_hash: "sha256:3f9ad2c47b1e8065d4a2f9c3b7e1058a6d4f2c9b1e7a3d5c8f0b2e4a6c8d0f1b3",
    contract_hash:
      "sha256:71c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c6e8b0d2f4a6c8",
    target: "ci",
  },
  run: {
    id: "vr_01JEG9ZK4T7Q2W8N5X3B6C0D1E",
    at: "2026-12-10T19:00:00Z",
    runner: "github-actions",
    duration_s: 142,
  },
  independence: {
    builder_vendor: "anthropic",
    builder_vendor_source: "commit-trailers",
    models: [
      { vendor: "anthropic", model: "claude-sonnet-4-5", roles: ["rules", "hypotheses"] },
      { vendor: "openai", model: "gpt-5", roles: ["rules", "hypotheses"] },
      { vendor: "google", model: "gemini-2-5-pro", roles: ["explain"] },
    ],
    cross_vendor: true,
  },
  plugins: [
    {
      id: "vr/supabase-isolation",
      version: "0.1.0",
      digest: "sha256:9d1f4c2a7b8e0f3a5c7e9d1b3f5a7c9e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a",
    },
    {
      id: "vr/supabase-anon",
      version: "0.1.0",
      digest: "sha256:2a4c6e8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c",
    },
    {
      id: "vr/supabase-storage",
      version: "0.1.0",
      digest: "sha256:5c7e9d1b3f5a7c9e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c6e",
    },
    {
      id: "vr/next-route-auth",
      version: "0.1.0",
      digest: "sha256:8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c6e8b0d",
    },
  ],
  results: [
    {
      rule: "expenses-owner-only",
      outcome: "proven_fail",
      detail: "Persona B read 3 of A's rows through select.",
      evidence: "ev_7",
    },
    {
      rule: "expenses-admin-read",
      outcome: "not_reproduced",
      detail: "An admin read both personas' rows as the rule allows.",
    },
    {
      rule: "no-public-data",
      outcome: "not_reproduced",
      detail: "Anonymous reads of expenses and profiles returned no rows.",
    },
    {
      rule: "receipts-bucket",
      outcome: "not_reproduced",
      detail: "Anonymous download and list were refused.",
    },
    {
      rule: "api-requires-login",
      outcome: "not_reproduced",
      detail: "Anonymous calls to both routes returned 401.",
    },
  ],
  summary: {
    proven_fail: 1,
    not_reproduced: 4,
    advisory: 0,
    not_tested: 0,
    not_applicable: 0,
  },
  valid_while: "subject.commit, schema_hash and contract_hash are unchanged",
  expires_at: "2027-01-09T19:00:00Z",
  spec_version: "0.1",
  attestation: "sigstore",
  methodology: "vr-core/0.2",
  app: {
    name: "expenses-portal",
    url: "https://expenses.acme.example",
    owner: "Finance operations",
    data: "personal",
  },
};

// Receipts carry rule ids. The website shows the plain-English rule alongside them.
export const sampleRuleText: Record<string, string> = {
  "expenses-owner-only": "Staff can only see and change their own expenses.",
  "expenses-admin-read": "Admins can see everyone's expenses.",
  "no-public-data": "Anonymous visitors can't read expenses or profiles.",
  "receipts-bucket": "Receipt files are private to the person who uploaded them.",
  "api-requires-login": "The expenses API requires a signed-in user.",
};

export const sampleReceiptId = sampleReceipt.run.id;
