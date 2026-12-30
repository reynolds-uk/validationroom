import { describe, expect, it } from "vitest";
import {
  clientSecretsPlugin,
  journeyPlugin,
  tlsPlugin,
  yamlCheckPlugin,
  type ProbePlugin,
} from "@validationroom/core";
import {
  nextRouteAuthPlugin,
  routeIsolationPlugin,
  webhookSignaturePlugin,
  ownershipPlugin,
  privateContentPlugin,
} from "@validationroom/plugin-next-route-auth";
import { splinterPlugin } from "@validationroom/plugin-splinter";
import { supabaseAnonPlugin } from "@validationroom/plugin-supabase-anon";
import {
  protectedColumnsPlugin,
  supabaseIsolationPlugin,
  supabaseTeamsPlugin,
} from "@validationroom/plugin-supabase-isolation";
import { supabaseStoragePlugin } from "@validationroom/plugin-supabase-storage";
import { registry } from "../apps/web/lib/registry.js";

// The plugins page and /api/registry are built from apps/web/lib/registry.ts.
// This keeps that list the same as the plugins the CLI actually runs, so the
// site can't show a stale version, rule type or target.

const PROBES: ProbePlugin[] = [
  supabaseIsolationPlugin,
  supabaseTeamsPlugin,
  supabaseAnonPlugin,
  supabaseStoragePlugin,
  nextRouteAuthPlugin,
  routeIsolationPlugin,
  webhookSignaturePlugin,
  ownershipPlugin,
  privateContentPlugin,
  protectedColumnsPlugin,
  yamlCheckPlugin,
  journeyPlugin,
  tlsPlugin,
  clientSecretsPlugin,
];

describe("the plugin registry on the website", () => {
  it("lists every probe plugin the CLI runs, with the same version, rule types and targets", () => {
    for (const plugin of PROBES) {
      const entry = registry.find((candidate) => candidate.id === plugin.id);
      expect(entry, plugin.id).toBeDefined();
      expect(entry?.kind).toBe("probe");
      expect(entry?.version, plugin.id).toBe(plugin.version);
      expect(entry?.handles, plugin.id).toEqual(plugin.handles);
      expect(entry?.permissions, plugin.id).toEqual(plugin.permissions);
    }
  });

  it("lists the advisory plugin with its version", () => {
    const entry = registry.find((candidate) => candidate.id === splinterPlugin.id);
    expect(entry?.kind).toBe("advisory");
    expect(entry?.version).toBe(splinterPlugin.version);
  });

  it("lists nothing the CLI doesn't run", () => {
    const ids = new Set([...PROBES.map((plugin) => plugin.id), splinterPlugin.id]);
    expect(registry.filter((entry) => !ids.has(entry.id))).toEqual([]);
  });
});

describe("the MCP Registry entry", () => {
  it("names the published npm package at the same version, with a matching mcpName", async () => {
    const { readFileSync } = await import("node:fs");
    const server = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf-8")) as {
      name: string;
      version: string;
      description: string;
      packages: { identifier: string; version: string }[];
    };
    const cli = JSON.parse(
      readFileSync(new URL("../packages/cli/package.json", import.meta.url), "utf-8"),
    ) as { name: string; version: string; mcpName?: string };
    expect(cli.mcpName).toBe(server.name);
    expect(server.version).toBe(cli.version);
    expect(server.packages[0]?.identifier).toBe(cli.name);
    expect(server.packages[0]?.version).toBe(cli.version);
    expect(server.description.length).toBeLessThanOrEqual(100);
  });
});
