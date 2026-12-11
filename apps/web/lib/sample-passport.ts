import type { Receipt } from "@validationroom/core/types";

import type { PassportRun } from "./passport";
import { sampleReceipt } from "./sample-receipt";

// Example passport for the site: the sample receipt's run found a failure,
// and the next commit fixed it. Made up, like the sample receipt.

const fixedReceipt: Receipt = {
  ...sampleReceipt,
  subject: { ...sampleReceipt.subject, commit: "c41d9e0b7a2f5c8e1d4b7a0f3c6e9b2d5a8c1e4f" },
  run: { ...sampleReceipt.run, id: "vr_01JEHB2M8R4V6Y1P3S5U7W9X0Z", at: "2026-12-11T09:30:00Z" },
  results: sampleReceipt.results.map((result) =>
    result.outcome === "proven_fail"
      ? {
          rule: result.rule,
          outcome: "not_reproduced" as const,
          detail: "Persona B's reads of A's rows returned nothing.",
        }
      : result,
  ),
  summary: { ...sampleReceipt.summary, proven_fail: 0, not_reproduced: 5 },
  expires_at: "2027-01-10T09:30:00Z",
};

export const samplePassportRepo = "github.com/acme/expenses";

export const samplePassportRuns: PassportRun[] = [
  {
    id: fixedReceipt.run.id,
    commit: fixedReceipt.subject.commit,
    createdAt: fixedReceipt.run.at,
    receipt: fixedReceipt,
  },
  {
    id: sampleReceipt.run.id,
    commit: sampleReceipt.subject.commit,
    createdAt: sampleReceipt.run.at,
    receipt: sampleReceipt,
  },
];
