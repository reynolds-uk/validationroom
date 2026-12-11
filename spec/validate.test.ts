import { describe, it, expect } from "vitest";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";

const root = resolve(__dirname, "..");

function loadSchema(name: string) {
  return JSON.parse(readFileSync(resolve(root, "spec", name), "utf-8"));
}

function loadYaml(path: string) {
  return yaml.load(readFileSync(path, "utf-8"));
}

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const contractSchema = loadSchema("contract.schema.json");
const validate = ajv.compile(contractSchema);

const fixtureContracts = [
  "fixtures/expenses/variants/isolation-broken/flawed/validationroom.yaml",
  "fixtures/expenses/variants/isolation-broken/fixed/validationroom.yaml",
  "fixtures/expenses/variants/anon-read/flawed/validationroom.yaml",
  "fixtures/expenses/variants/anon-read/fixed/validationroom.yaml",
  "fixtures/expenses/variants/storage-open/flawed/validationroom.yaml",
  "fixtures/expenses/variants/storage-open/fixed/validationroom.yaml",
  "fixtures/expenses/variants/route-unauth/flawed/validationroom.yaml",
  "fixtures/expenses/variants/route-unauth/fixed/validationroom.yaml",
];

describe("contract.schema.json", () => {
  for (const contractPath of fixtureContracts) {
    it(`validates ${contractPath}`, () => {
      const contract = loadYaml(resolve(root, contractPath));
      const valid = validate(contract);
      if (!valid) {
        console.error(validate.errors);
      }
      expect(valid).toBe(true);
    });
  }

  it("rejects a contract with no rules", () => {
    const invalid = { version: "0.1", app: { name: "test" }, rules: [] };
    expect(validate(invalid)).toBe(false);
  });

  it("rejects a contract with wrong version", () => {
    const invalid = {
      version: "0.2",
      app: { name: "test" },
      rules: [{ id: "r1", type: "isolation", table: "public.t", owner: "uid", operations: ["select"] }],
    };
    expect(validate(invalid)).toBe(false);
  });

  it("rejects a contract missing the app field", () => {
    const invalid = {
      version: "0.1",
      rules: [{ id: "r1", type: "isolation", table: "public.t", owner: "uid", operations: ["select"] }],
    };
    expect(validate(invalid)).toBe(false);
  });

  it("rejects a rule with an unknown type", () => {
    const invalid = {
      version: "0.1",
      app: { name: "test" },
      rules: [{ id: "r1", type: "unknown_type" }],
    };
    expect(validate(invalid)).toBe(false);
  });
});
