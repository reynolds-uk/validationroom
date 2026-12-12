import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Test the source, not a stale build, and without requiring a build first.
      "@validationroom/core/types": fileURLToPath(
        new URL("./packages/core/src/types/index.ts", import.meta.url),
      ),
      "@validationroom/core": fileURLToPath(
        new URL("./packages/core/src/index.ts", import.meta.url),
      ),
      "@validationroom/sign": fileURLToPath(
        new URL("./packages/sign/src/index.ts", import.meta.url),
      ),
      "@validationroom/ai": fileURLToPath(new URL("./packages/ai/src/index.ts", import.meta.url)),
      "@validationroom/mcp": fileURLToPath(new URL("./packages/mcp/src/index.ts", import.meta.url)),
      // Plugins are imported by the CLI. Test their source so a clean checkout
      // (no dist/) runs the same as a built one.
      "@validationroom/plugin-next-route-auth": fileURLToPath(
        new URL("./plugins/next-route-auth/src/index.ts", import.meta.url),
      ),
      "@validationroom/plugin-splinter": fileURLToPath(
        new URL("./plugins/splinter/src/index.ts", import.meta.url),
      ),
      "@validationroom/plugin-supabase-anon": fileURLToPath(
        new URL("./plugins/supabase-anon/src/index.ts", import.meta.url),
      ),
      "@validationroom/plugin-supabase-isolation": fileURLToPath(
        new URL("./plugins/supabase-isolation/src/index.ts", import.meta.url),
      ),
      "@validationroom/plugin-supabase-storage": fileURLToPath(
        new URL("./plugins/supabase-storage/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: [
      "spec/**/*.test.ts",
      "action/**/*.test.ts",
      "fixtures/**/*.test.ts",
      "packages/*/src/**/*.test.ts",
      "plugins/*/src/**/*.test.ts",
      "examples/*/src/**/*.test.ts",
      "apps/web/**/*.test.ts",
    ],
    environment: "node",
    // `pnpm coverage` measures the shipped code only: package and plugin
    // sources, not tests, types or the website.
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts", "plugins/*/src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/types/**", "**/index.ts"],
      reporter: [["text", { skipFull: true, maxCols: 1000 }], "text-summary", "json-summary"],
      // The unit tests alone. The fixtures job runs every test against a local
      // Supabase and holds statements to 89% and branches to 79% (package.json).
      thresholds: { statements: 84 },
    },
  },
});
