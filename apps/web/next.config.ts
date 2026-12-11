import createMDX from "@next/mdx";
import type { NextConfig } from "next";
import remarkGfm from "remark-gfm";

const nextConfig: NextConfig = {
  pageExtensions: ["ts", "tsx", "mdx"],
  eslint: {
    // The repo lints apps/web from the root ESLint config in `pnpm lint`.
    ignoreDuringBuilds: true,
  },
};

// MDX renders the docs pages. The spec page renders SPEC.md at build time.
const withMDX = createMDX({
  options: {
    remarkPlugins: [remarkGfm],
  },
});

export default withMDX(nextConfig);
