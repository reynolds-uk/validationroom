import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Contract } from "@validationroom/core";
import type { Receipt } from "@validationroom/core/types";
import type { ModelRole, Vendor } from "./model.js";
import type { ModelRoleSpec } from "./config.js";

export interface BuilderVendor {
  vendor: string;
  source: "contract" | "commit-trailers" | "agent-files" | "unknown";
}

/** Maps a vendor or agent name to the vendor it belongs to. */
export function normaliseVendor(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("anthropic") || lower.includes("claude")) {
    return "anthropic";
  }
  if (lower.includes("openai") || lower.includes("gpt") || lower.includes("chatgpt")) {
    return "openai";
  }
  if (lower.includes("google") || lower.includes("gemini")) {
    return "google";
  }
  return lower.replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "unknown";
}

function gitLog(cwd: string): string {
  try {
    return execFileSync("git", ["log", "-20", "--format=%B"], {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return "";
  }
}

function fromTrailers(log: string): BuilderVendor | undefined {
  const known = new Set(["anthropic", "openai", "google"]);
  const trailer = /^co-authored-by:\s*(.+)$/gim;
  for (const match of log.matchAll(trailer)) {
    const vendor = normaliseVendor(match[1] ?? "");
    // A human co-author is not a builder vendor; only known model vendors count.
    if (known.has(vendor)) {
      return { vendor, source: "commit-trailers" };
    }
  }

  const generated = /generated with[^\n]*\[(\w[^\]]*)\]/i.exec(log);
  if (generated?.[1] !== undefined) {
    const vendor = normaliseVendor(generated[1]);
    if (known.has(vendor)) {
      return { vendor, source: "commit-trailers" };
    }
  }
  return undefined;
}

function fromAgentFiles(cwd: string): BuilderVendor | undefined {
  if (existsSync(join(cwd, "CLAUDE.md")) || existsSync(join(cwd, ".claude"))) {
    return { vendor: "anthropic", source: "agent-files" };
  }
  if (existsSync(join(cwd, ".cursor"))) {
    return { vendor: "cursor", source: "agent-files" };
  }
  if (existsSync(join(cwd, ".lovable"))) {
    return { vendor: "lovable", source: "agent-files" };
  }

  const agents = join(cwd, "AGENTS.md");
  if (existsSync(agents)) {
    try {
      const content = readFileSync(agents, "utf-8").toLowerCase();
      if (content.includes("claude")) {
        return { vendor: "anthropic", source: "agent-files" };
      }
      if (content.includes("openai") || content.includes("chatgpt")) {
        return { vendor: "openai", source: "agent-files" };
      }
      if (content.includes("gemini") || content.includes("google")) {
        return { vendor: "google", source: "agent-files" };
      }
    } catch {
      // An unreadable file is not evidence either way.
    }
  }
  return undefined;
}

/**
 * Who built the app, from the most deliberate signal to the least: the
 * contract's `builder:` field, then commit trailers, then agent files.
 */
export function detectBuilderVendor(options: {
  cwd: string;
  contract?: Contract;
  readGitLog?: (cwd: string) => string;
}): BuilderVendor {
  const explicit = options.contract?.app.builder;
  if (explicit !== undefined && explicit.length > 0) {
    return { vendor: normaliseVendor(explicit), source: "contract" };
  }

  const trailers = fromTrailers((options.readGitLog ?? gitLog)(options.cwd));
  if (trailers !== undefined) {
    return trailers;
  }

  return fromAgentFiles(options.cwd) ?? { vendor: "unknown", source: "unknown" };
}

/** Two vendors are the minimum the spec allows. */
export function assertTwoVendors(models: ModelRoleSpec[]): void {
  const vendors = new Set(models.map((model) => model.vendor));
  if (vendors.size < 2) {
    throw new Error(
      `At least two model vendors are needed, but only ${vendors.size} ${
        vendors.size === 1 ? "is" : "are"
      } configured. Set keys for two of Anthropic, OpenAI and Google, or AI_GATEWAY_API_KEY.`,
    );
  }
}

/**
 * Builds the receipt's independence block. `cross_vendor` is only true when
 * the builder is known and at least one model comes from another vendor; an
 * unknown builder can never be proven independent.
 */
export function buildIndependence(
  builder: BuilderVendor,
  models: ModelRoleSpec[],
): Receipt["independence"] {
  const vendors = new Set(models.map((model) => model.vendor));
  return {
    builder_vendor: builder.vendor,
    builder_vendor_source: builder.source,
    models: models.map((model) => ({
      vendor: model.vendor satisfies Vendor,
      model: model.model,
      roles: model.roles satisfies ModelRole[],
    })),
    cross_vendor:
      builder.vendor !== "unknown" &&
      vendors.size >= 2 &&
      [...vendors].some((v) => v !== builder.vendor),
  };
}
