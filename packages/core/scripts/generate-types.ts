#!/usr/bin/env node
/**
 * Generates TypeScript types from spec/ JSON Schemas into packages/core/src/types/.
 * Run via: pnpm --filter @validationroom/core generate-types
 */
import { compileFromFile } from "json-schema-to-typescript";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "../../..");
const outDir = resolve(__dirname, "../src/types");

mkdirSync(outDir, { recursive: true });

const schemas = [
  { file: "contract.schema.json", out: "contract.ts" },
  { file: "app-model.schema.json", out: "app-model.ts" },
  { file: "receipt.schema.json", out: "receipt.ts" },
  { file: "plugin-manifest.schema.json", out: "plugin-manifest.ts" },
];

for (const { file, out } of schemas) {
  const schemaPath = resolve(root, "spec", file);
  const outPath = resolve(outDir, out);
  const ts = await compileFromFile(schemaPath, {
    bannerComment: "/* eslint-disable */\n// Generated from spec/" + file + " — do not edit by hand.",
    additionalProperties: false,
  });
  writeFileSync(outPath, ts);
  console.log(`Generated ${out}`);
}

// Write index re-exporting all generated types
const indexLines = schemas.map(({ out }) => {
  const mod = out.replace(/\.ts$/, "");
  return `export * from "./${mod}.js";`;
});
writeFileSync(
  resolve(outDir, "index.ts"),
  `// Re-exports all generated schema types.\n${indexLines.join("\n")}\n`,
);
console.log("Generated index.ts");
