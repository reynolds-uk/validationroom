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
    },
  },
  test: {
    include: [
      "spec/**/*.test.ts",
      "action/**/*.test.ts",
      "fixtures/**/*.test.ts",
      "packages/*/src/**/*.test.ts",
      "plugins/*/src/**/*.test.ts",
      "apps/web/**/*.test.ts",
    ],
    environment: "node",
  },
});
