import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Test the source, not a stale build, and without requiring a build first.
      "@validationroom/core": fileURLToPath(
        new URL("./packages/core/src/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    include: [
      "spec/**/*.test.ts",
      "fixtures/**/*.test.ts",
      "packages/*/src/**/*.test.ts",
      "plugins/*/src/**/*.test.ts",
    ],
    environment: "node",
  },
});
