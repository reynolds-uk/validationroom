import { describe, expect, it } from "vitest";

import { describeIdentity, explainVerify, receiptIdFrom, type VerifyFacts } from "./verify-explain";

const IDENTITY =
  "https://github.com/reynolds-uk/validationroom/.github/workflows/validationroom.yml@refs/heads/main";

const base: VerifyFacts = {
  status: "valid",
  signed: true,
  hasBundle: true,
  identity: IDENTITY,
  problems: [],
  notes: [],
};

describe("describeIdentity", () => {
  it("names the workflow, repo and branch of a GitHub Actions identity", () => {
    expect(describeIdentity(IDENTITY)).toBe(
      "the .github/workflows/validationroom.yml workflow in reynolds-uk/validationroom, on refs/heads/main",
    );
  });

  it("leaves any other identity as it is", () => {
    expect(describeIdentity("someone@example.com")).toBe("someone@example.com");
  });
});

describe("explainVerify", () => {
  it("says a signed receipt in the log checks out", () => {
    const explained = explainVerify({ ...base, inLog: { id: "vr_1", chainOk: true } });
    expect(explained.headline).toBe("The receipt checks out");
    expect(explained.level).toBe("pass");
    expect(explained.lines).toEqual([
      {
        level: "pass",
        text: "The signature verifies with Sigstore. It was made by the .github/workflows/validationroom.yml workflow in reynolds-uk/validationroom, on refs/heads/main.",
      },
      {
        level: "pass",
        text: "It is in the public log as vr_1, and the log's hash chain up to it is unbroken.",
      },
    ]);
  });

  it("says an unsigned receipt only shows what the file says", () => {
    const explained = explainVerify({ ...base, signed: false, hasBundle: false, notes: ["x"] });
    expect(explained.headline).toBe("The receipt reads correctly, but it isn't signed");
    expect(explained.level).toBe("note");
    expect(explained.lines[0]).toMatchObject({ level: "note" });
    expect(explained.lines[0]?.text).toContain("There is no signature");
    expect(explained.lines[1]).toEqual({ level: "note", text: "X." });
  });

  it("turns problems into failures and keeps the headline for each status", () => {
    const invalid = explainVerify({
      ...base,
      status: "invalid",
      signed: false,
      problems: ["the signature did not verify: bad"],
      inLog: { id: "vr_2", chainOk: false },
    });
    expect(invalid.headline).toBe("The receipt doesn't check out");
    expect(invalid.level).toBe("fail");
    expect(invalid.lines).toContainEqual({
      level: "fail",
      text: "The signature did not verify: bad.",
    });
    expect(invalid.lines).toContainEqual({
      level: "fail",
      text: "It is in the public log as vr_2, but the log's hash chain doesn't add up.",
    });
    expect(explainVerify({ ...base, status: "stale" }).level).toBe("note");
    expect(explainVerify({ ...base, status: "expired" }).headline).toContain("expired");
  });
});

describe("receiptIdFrom", () => {
  it("takes an id or a receipt link", () => {
    expect(receiptIdFrom(" vr_01ABC ")).toBe("vr_01ABC");
    expect(receiptIdFrom("https://validationroom.com/r/vr_01ABC?x=1")).toBe("vr_01ABC");
  });
});
