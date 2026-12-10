import type { NextConfig } from "next";

// Production builds from main only. Preview deployments are disabled per AGENTS.md cost rules.
// The git.deploymentEnabled option is a Vercel-specific config, not a Next.js option.
// It is set in vercel.json (to be added in M6).
const nextConfig: NextConfig = {};

export default nextConfig;
