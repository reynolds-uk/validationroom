// Signs a release: one SLSA provenance statement naming every package tarball
// by its SHA-256, signed with Sigstore keyless from the GitHub Actions
// identity, the same way receipts are signed. Anyone can check a tarball came
// from this repository's release workflow at this tag:
//   npx sigstore verify (or cosign verify-blob-attestation) with the bundle.
// Usage: node scripts/sign-release.mjs <folder of .tgz files> <tag>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { signStatementWithSigstore } from "../packages/sign/dist/index.js";

const [folder, tag] = process.argv.slice(2);
if (folder === undefined || tag === undefined) {
  console.error("Usage: node scripts/sign-release.mjs <folder> <tag>");
  process.exit(2);
}

const tarballs = readdirSync(folder).filter((name) => name.endsWith(".tgz")).sort();
if (tarballs.length === 0) {
  console.error(`No .tgz files in ${folder}.`);
  process.exit(2);
}

const env = process.env;
const repo = env.GITHUB_REPOSITORY ?? "reynolds-uk/validationroom";
const server = env.GITHUB_SERVER_URL ?? "https://github.com";
const workflow = env.GITHUB_WORKFLOW_REF ?? `${repo}/.github/workflows/release.yml@refs/tags/${tag}`;

const statement = {
  _type: "https://in-toto.io/Statement/v1",
  subject: tarballs.map((name) => ({
    name,
    digest: { sha256: createHash("sha256").update(readFileSync(join(folder, name))).digest("hex") },
  })),
  predicateType: "https://slsa.dev/provenance/v1",
  predicate: {
    buildDefinition: {
      buildType: "https://actions.github.io/buildtypes/workflow/v1",
      externalParameters: {
        workflow: { ref: `refs/tags/${tag}`, repository: `${server}/${repo}`, path: ".github/workflows/release.yml" },
      },
      internalParameters: { github: { event_name: env.GITHUB_EVENT_NAME ?? "push" } },
      resolvedDependencies: [
        { uri: `git+${server}/${repo}@refs/tags/${tag}`, digest: { gitCommit: env.GITHUB_SHA ?? "" } },
      ],
    },
    runDetails: {
      builder: { id: `${server}/${workflow}` },
      metadata: {
        invocationId: `${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID ?? ""}/attempts/${env.GITHUB_RUN_ATTEMPT ?? "1"}`,
      },
    },
  },
};

const bundle = await signStatementWithSigstore(statement);
const out = join(folder, `validationroom-${tag}.intoto.jsonl`);
writeFileSync(out, `${JSON.stringify(bundle)}\n`);
writeFileSync(join(folder, "SHA256SUMS"), statement.subject.map((s) => `${s.digest.sha256}  ${s.name}`).join("\n") + "\n");
console.log(`Signed ${tarballs.length} tarballs: ${out}`);
