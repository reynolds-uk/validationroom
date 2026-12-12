import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Contract } from "@validationroom/core";
import type { ModelRoleSpec } from "./config.js";
import {
  buildIndependence,
  detectBuilderVendor,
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
