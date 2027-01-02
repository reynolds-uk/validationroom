# Assurance case

Why we think ValidationRoom meets its security requirements, and the evidence for each claim. It builds on the [threat model](threat-model.md), which lists the assets, the actors and the controls, and on [SPEC.md](../SPEC.md) section 3, which sets the principles. Where a claim has a known gap, it says so.

## The requirements

Running ValidationRoom on an app must not reach the app's real data or change it, must not reach anything but the copy of the app on the same machine, and must not leak the keys it is given. Its results must come from real requests, not from a model, and a published result must be hard to forge or alter.

## Claims and evidence

**It only actively tests the machine it runs on.** Every entry point that takes a Supabase, app or database address calls `assertLoopbackUrl`, which accepts only `127.0.0.1`, `::1` and `localhost` and refuses everything else, including addresses that only look local. Evidence: unit tests and property tests that try thousands of generated addresses (`packages/core/src/loopback*.test.ts`), and the fixture gate, which records every network connection a full run opens on twelve sample apps and fails if any goes elsewhere (`fixtures/gate.test.ts`). The one exception, a passive TLS handshake for the `tls` rule and the encryption check, sends no request, verifies certificates, and from the website only reaches public addresses on port 443.

**It doesn't touch the app's real data.** Discovery reads catalog tables only. Probes act only on rows the run created, marked `VR-<run>-…`, and on a Supabase app teardown removes them. The access map asks the local app's own routes with `GET` requests, so an answer can include data already in the local copy; it keeps the names of the fields and no value, and writes a key that looks like data as `*` (`packages/core/src/access.ts`, with tests). On a Supabase app the map tries changes to a seeded row in transactions that are always rolled back (`packages/core/src/table-writes.ts`, with tests that every row is as it was). Neither the map nor the tests that go through the app's routes run when the app's own settings point at a hosted database (`packages/cli/src/app-env.ts`, with property tests). Evidence: the seed and teardown tests, the map's tests, and the fixture gate.

**It doesn't leak keys.** The service-role key is used only to make, put back and remove the run's own test rows, and isn't given to plugins or models. Reports and receipts hold rule ids, outcomes and short details, never response bodies or keys. Every prompt is checked for keys, tokens, passwords and seed markers just before it is sent, and refused if one is found (`packages/ai/src/prompt-guard.ts`, with unit and property tests). Gitleaks scans the repository on every push.

**Results come from evidence, not models.** Only a plugin's pure `judge()` sets an outcome. Models propose rules and test cases and write the summary; a rule they propose still has to fail a real request to be reported as failing, and anything that couldn't be tested is reported as not tested, never as a pass. Evidence: the fixture gate expects exact outcomes for every rule on every sample app, flawed and fixed, with no model involved.

**Published results are hard to forge or alter.** Receipts are signed in CI with Sigstore keyless, which ties the signature to the repository's workflow identity, and the signature is recorded in Sigstore's public transparency log. The receipt log only accepts signed bundles whose identity matches the repository, refuses updates and deletes, and chains entries by hash. Evidence: `packages/sign` tests and the log's database migration.

**The software people install is what this repository built.** Releases are built and published by GitHub Actions with npm trusted publishing, so each package on npm carries npm's provenance, and the GitHub release has the same files, their checksums and a Sigstore-signed SLSA statement. Actions are pinned by commit hash, the lockfile is frozen, Dependabot proposes updates and OSV-Scanner checks dependencies on every push.

## Weaknesses addressed

The design and the code guard against the common weaknesses that matter for a tool like this: requests to places they shouldn't go (CWE-918), exposure of secrets in output and logs (CWE-200, CWE-532), disabled certificate checks (CWE-295), regular expressions that can take quadratic time on crafted input (CWE-1333), check-then-use races on files (CWE-367), and injection into shell commands (CWE-78; external commands are run with argument lists, never a shell string). CodeQL checks for these and more on every push, and its findings are fixed or, where a finding is by design, explained.

## Known gaps

The project has one maintainer, so changes aren't yet reviewed by a second person. There hasn't been an independent security review. Plugins run with the user's privileges on their machine, so a malicious plugin is a risk the permission checks reduce but don't remove; only install plugins you trust. These are on the [roadmap](../ROADMAP.md).
