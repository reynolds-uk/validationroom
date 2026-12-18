import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Contract } from "@validationroom/core";
import type { ModelRoleSpec } from "./config.js";
import {
  buildIndependence,
  describeEyes,
  detectBuilderVendor,
  isRejectedKey,
  normaliseVendor,
} from "./independence.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "vr-independence-"));
  dirs.push(dir);
  return dir;
}

const CONTRACT: Contract = {
  version: "0.1",
  app: { name: "test" },
  rules: [
    {
      id: "r",
      type: "isolation",
      table: "public.expenses",
      owner: "user_id",
      operations: ["select"],
    },
  ],
};

const MODELS: ModelRoleSpec[] = [
  { vendor: "anthropic", model: "cheap", roles: ["rules", "hypotheses"] },
  { vendor: "openai", model: "cheap", roles: ["explain"] },
];

describe("detectBuilderVendor", () => {
  it("prefers the contract's builder field", () => {
    const builder = detectBuilderVendor({
      cwd: tempDir(),
      contract: { ...CONTRACT, app: { name: "test", builder: "Claude" } },
      readGitLog: () => "Co-Authored-By: OpenAI <noreply@openai.com>",
    });
    expect(builder).toEqual({ vendor: "anthropic", source: "contract" });
  });

  it("reads commit trailers next", () => {
    const builder = detectBuilderVendor({
      cwd: tempDir(),
      contract: CONTRACT,
      readGitLog: () => "feat: something\n\nCo-Authored-By: Claude <noreply@anthropic.com>",
    });
    expect(builder).toEqual({ vendor: "anthropic", source: "commit-trailers" });
  });

  it("ignores a human co-author in the trailers", () => {
    const builder = detectBuilderVendor({
      cwd: tempDir(),
      contract: CONTRACT,
      readGitLog: () => "feat: something\n\nCo-Authored-By: David Reynolds <david@example.com>",
    });
    expect(builder).toEqual({ vendor: "unknown", source: "unknown" });
  });

  it("falls back to agent files", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "CLAUDE.md"), "# notes\n");
    const builder = detectBuilderVendor({ cwd: dir, contract: CONTRACT, readGitLog: () => "" });
    expect(builder).toEqual({ vendor: "anthropic", source: "agent-files" });
  });

  it("reads a 'Generated with' line when there's no trailer", () => {
    const builder = detectBuilderVendor({
      cwd: tempDir(),
      contract: CONTRACT,
      readGitLog: () => "fix\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    });
    expect(builder).toEqual({ vendor: "anthropic", source: "commit-trailers" });
  });

  it("reads the other agents' files", () => {
    const cases: [string, string, string][] = [
      [".cursor", "", "cursor"],
      [".lovable", "", "lovable"],
      ["AGENTS.md", "Built with OpenAI Codex.", "openai"],
      ["AGENTS.md", "Gemini CLI notes", "google"],
      ["AGENTS.md", "Claude Code notes", "anthropic"],
    ];
    for (const [name, content, vendor] of cases) {
      const dir = tempDir();
      writeFileSync(join(dir, name), content);
      expect(
        detectBuilderVendor({ cwd: dir, contract: CONTRACT, readGitLog: () => "" }),
        name + content,
      ).toEqual({ vendor, source: "agent-files" });
    }
    const plain = tempDir();
    writeFileSync(join(plain, "AGENTS.md"), "Rules for contributors.");
    expect(detectBuilderVendor({ cwd: plain, contract: CONTRACT, readGitLog: () => "" })).toEqual({
      vendor: "unknown",
      source: "unknown",
    });
  });

  it("says unknown when there is no evidence", () => {
    const builder = detectBuilderVendor({
      cwd: tempDir(),
      contract: CONTRACT,
      readGitLog: () => "",
    });
    expect(builder).toEqual({ vendor: "unknown", source: "unknown" });
  });
});

describe("normaliseVendor", () => {
  it("maps model and agent names to vendors", () => {
    expect(normaliseVendor("Claude Opus")).toBe("anthropic");
    expect(normaliseVendor("ChatGPT")).toBe("openai");
    expect(normaliseVendor("Gemini")).toBe("google");
    expect(normaliseVendor("Cursor")).toBe("cursor");
  });
});


describe("buildIndependence", () => {
  it("marks a cross-vendor run", () => {
    const independence = buildIndependence(
      { vendor: "anthropic", source: "commit-trailers" },
      MODELS,
    );
    expect(independence.cross_vendor).toBe(true);
    expect(independence.models.map((model) => model.vendor)).toEqual(["anthropic", "openai"]);
  });

  it("marks a single-vendor run as not cross-vendor", () => {
    const independence = buildIndependence({ vendor: "openai", source: "contract" }, [
      MODELS[1] as ModelRoleSpec,
    ]);
    expect(independence.cross_vendor).toBe(false);
  });

  it("never claims independence for an unknown builder", () => {
    const independence = buildIndependence({ vendor: "unknown", source: "unknown" }, MODELS);
    expect(independence.cross_vendor).toBe(false);
  });
});

describe("describeEyes", () => {
  const unknown = { vendor: "unknown", source: "unknown" } as const;
  const claude = { vendor: "anthropic", source: "agent-files" } as const;

  it("says there is no model, and that a free one can be added", () => {
    const eyes = describeEyes(unknown, []);
    expect(eyes.level).toBe("none");
    expect(eyes.independent).toBe(false);
    expect(eyes.line).toBe("No AI model. The rules come from the app's own structure.");
    expect(eyes.advice).toContain("/connect");
    expect(eyes.advice).toContain("free models");
  });

  it("warns when the only model is from the vendor that built the app", () => {
    const eyes = describeEyes(claude, ["anthropic"]);
    expect(eyes.level).toBe("same");
    expect(eyes.independent).toBe(false);
    expect(eyes.line).toBe(
      "One AI model, from Anthropic, which also built this app. Nothing independent chose what to test.",
    );
    expect(eyes.advice).toContain("a different AI checks the rules");
  });

  it("says one model is not the builder's when that is known, and only then", () => {
    const other = describeEyes(claude, ["openrouter"]);
    expect(other.level).toBe("one");
    expect(other.independent).toBe(true);
    expect(other.line).toBe("One AI model, from OpenRouter. It is not the vendor that built this app (Anthropic).");

    const blind = describeEyes(unknown, ["openai"]);
    expect(blind.independent).toBe(false);
    expect(blind.line).toBe("One AI model, from OpenAI.");
    expect(blind.advice).toContain("builder: under app:");
  });

  it("says two vendors check each other, and whether one is not the builder", () => {
    const two = describeEyes(claude, ["anthropic", "google"]);
    expect(two.level).toBe("many");
    expect(two.independent).toBe(true);
    expect(two.line).toBe(
      "2 AI vendors, Anthropic and Google. Each checks the other's rules. At least one is not the vendor that built this app (Anthropic).",
    );
    expect(two.advice).toBeUndefined();

    const three = describeEyes(unknown, ["anthropic", "google", "opencode", "google"]);
    expect(three.line).toBe("3 AI vendors, Anthropic, Google and OpenCode Zen. Each checks the other's rules.");
    expect(three.independent).toBe(false);
    expect(three.advice).toContain("builder:");
  });

  it("agrees with the receipt's cross_vendor for two or more vendors", () => {
    for (const vendors of [["anthropic", "google"], ["anthropic", "openai", "google"]] as const) {
      for (const builder of [unknown, claude]) {
        const models = vendors.map((vendor) => ({ vendor, model: "m", roles: ["rules" as const] }));
        expect(describeEyes(builder, vendors).independent).toBe(buildIndependence(builder, models).cross_vendor);
      }
    }
  });
});

describe("isRejectedKey", () => {
  it("tells a refused key from any other failure", () => {
    for (const message of ["invalid x-api-key", "Incorrect API key provided", "401 Unauthorized", "API key not valid"]) {
      expect(isRejectedKey(message), message).toBe(true);
    }
    for (const message of ["fetch failed", "rate limit exceeded (429)", "model overloaded", "timeout after 30000ms"]) {
      expect(isRejectedKey(message), message).toBe(false);
    }
  });
});

describe("the builder, from the top of the repository", () => {
  it("finds an agent's files there when the app is in a folder below", () => {
    const top = mkdtempSync(join(tmpdir(), "vr-top-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: top });
      writeFileSync(join(top, "CLAUDE.md"), "notes");
      const app = join(top, "apps", "server");
      mkdirSync(app, { recursive: true });
      expect(detectBuilderVendor({ cwd: app, readGitLog: () => "" })).toEqual({
        vendor: "anthropic",
        source: "agent-files",
      });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });
});
