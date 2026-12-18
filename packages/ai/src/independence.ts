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

/** The top folder of the git repository that holds this folder, when there is one. */
function repoTop(cwd: string): string | undefined {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return top.length > 0 ? top : undefined;
  } catch {
    return undefined;
  }
}

/** True when an error from a model vendor means the key itself was refused. */
export function isRejectedKey(message: string): boolean {
  return /invalid x-api-key|invalid api key|incorrect api key|api key not valid|unauthori[sz]ed|authentication|\b401\b|\b403\b/i.test(
    message,
  );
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

  // The files an agent leaves are usually at the top of the repository, which
  // is not always the folder the app is in.
  const top = repoTop(options.cwd);
  return (
    fromAgentFiles(options.cwd) ??
    (top === undefined || top === options.cwd ? undefined : fromAgentFiles(top)) ?? {
      vendor: "unknown",
      source: "unknown",
    }
  );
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

const VENDOR_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  openrouter: "OpenRouter",
  opencode: "OpenCode Zen",
  cursor: "Cursor",
  lovable: "Lovable",
};

/** A vendor's name as people write it. */
export function vendorName(vendor: string): string {
  return VENDOR_NAMES[vendor] ?? vendor;
}

/** Where a free model can be had, said the same way everywhere. */
export const FREE_MODELS_NOTE = "Google, OpenRouter and OpenCode Zen have free models, so it needn't cost anything.";

export interface Eyes {
  /**
   * none: no model. same: one model, from the vendor that built the app.
   * one: one model, not known to be the builder's. many: two or more vendors.
   */
  level: "none" | "same" | "one" | "many";
  /** True when the builder is known and a different vendor took part. */
  independent: boolean;
  /** What looked at the rules, in one sentence. */
  line: string;
  /** What would make it better, when something would. */
  advice?: string;
}

/**
 * Who chose what to test, in plain words: how many AI vendors, and whether
 * any of them is not the one that built the app. Models only draft rules and
 * suggest test cases, so this describes the choosing, never a result.
 */
export function describeEyes(builder: BuilderVendor, vendors: readonly string[]): Eyes {
  const unique = [...new Set(vendors)];
  const known = builder.vendor !== "unknown";
  const builderName = vendorName(builder.vendor);
  const sayBuilder =
    "To record which AI built the app, add builder: under app: in validationroom.yaml (for example builder: anthropic).";

  if (unique.length === 0) {
    return {
      level: "none",
      independent: false,
      line: "No AI model. The rules come from the app's own structure.",
      advice: `Add one with /connect in a validationroom session: it then drafts rules from what you say the app must never do. ${FREE_MODELS_NOTE}`,
    };
  }
  const names = unique.map(vendorName);
  if (unique.length === 1) {
    const only = names[0] ?? "";
    if (known && unique[0] === builder.vendor) {
      return {
        level: "same",
        independent: false,
        line: `One AI model, from ${only}, which also built this app. Nothing independent chose what to test.`,
        advice: `Add a second vendor with /connect in a validationroom session, so a different AI checks the rules. ${FREE_MODELS_NOTE}`,
      };
    }
    return {
      level: "one",
      independent: known,
      line: known
        ? `One AI model, from ${only}. It is not the vendor that built this app (${builderName}).`
        : `One AI model, from ${only}.`,
      advice:
        `Add a second vendor with /connect in a validationroom session, and each checks the other's rules. ${FREE_MODELS_NOTE}` +
        (known ? "" : ` ${sayBuilder}`),
    };
  }
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
  const independent = known && unique.some((vendor) => vendor !== builder.vendor);
  return {
    level: "many",
    independent,
    line:
      `${unique.length} AI vendors, ${list}. Each checks the other's rules.` +
      (independent ? ` At least one is not the vendor that built this app (${builderName}).` : ""),
    ...(known ? {} : { advice: sayBuilder }),
  };
}
