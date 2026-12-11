import { defineConfig } from "vitest/config";

export default defineConfig({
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
