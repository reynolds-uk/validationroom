# Receipt format

A receipt is the evidence a run leaves behind. It is an in-toto Statement in a DSSE envelope, and its predicate is a ValidationRoom receipt. The canonical schema is `spec/receipt.schema.json`; this page explains what the fields mean.

## Envelope

- Statement type: `https://in-toto.io/Statement/v1`.
- DSSE payload type: `application/vnd.in-toto+json`.
- Predicate type: `https://validationroom.com/spec/receipt/v0.1`.

The statement's subject names the app at the commit, for example `github.com/acme/expenses@9f2c…`. Its sha256 digest binds the receipt's own `subject` block through canonical JSON (sorted keys). It is a binding digest, not a hash of the source tree.

The DSSE envelope holds the base64 payload and one or more signatures. `packages/sign` builds and checks it. A local run writes the predicate on its own, marked `local-unsigned`. A CI run signs it with Sigstore keyless and writes the bundle next to it.

## Predicate fields

| Field                   | Meaning                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `subject.repo`          | The repository. `local` when git has no remote.                                                 |
| `subject.commit`        | The commit the run describes.                                                                   |
| `subject.schema_hash`   | sha256 of the serialised app model.                                                             |
| `subject.contract_hash` | sha256 of the contract file's text.                                                             |
| `subject.target`        | `local` or `ci`.                                                                                |
| `run.id`                | The run id, also the log id.                                                                    |
| `run.at`                | When the run started, ISO 8601.                                                                 |
| `run.runner`            | `local` or `github-actions`.                                                                    |
| `run.duration_s`        | How long the run took.                                                                          |
| `independence`          | The builder vendor, how it was found, every model with its roles, and `cross_vendor`.           |
| `plugins`               | Each probe plugin's id, version and manifest digest, and each advisory plugin's id and version. |
| `results`               | One entry per rule, and one per advisory note.                                                  |
| `summary`               | Counts for the five outcomes.                                                                   |
| `valid_while`           | The sentence that says what keeps it valid.                                                     |
| `expires_at`            | 30 days after the run.                                                                          |
| `spec_version`          | `"0.1"`.                                                                                        |
| `attestation`           | `local-unsigned` or `sigstore`.                                                                 |
| `methodology`           | The method the run followed, e.g. `vr-core/0.2`. Its statement of what a result shows is fixed. |
| `mode`                  | `"app-only"` when the app has no Supabase project, so no database tests were run. Absent on a Supabase run. |
| `app`                   | The app's name, and the URL, owner and data class its contract declares. Declared, not checked. |

## Results

Each result has a `rule`, an `outcome` and optional `detail`, `reason` and `evidence`.

The five outcomes are `proven_fail`, `not_reproduced`, `advisory`, `not_tested` and `not_applicable`. There is no overall pass or fail and no verdict on the app. `proven_fail` means a probe reproduced the failure. `not_reproduced` means the probes ran and did not. `not_tested` means they could not run, and `reason` says why. `advisory` is a note from an advisory plugin or the AI step, and it never stands in for a rule's outcome.

In an app-only run, a rule that needs a database (isolation, role access, private, storage, protected columns, route isolation, and a check or journey that calls `supabase:`) is `not_applicable` with the reason "This app has no Supabase project." That is decided once, by the runner, before any plugin runs. It is not a pass. Read `mode` before reading a summary: an app-only receipt with no `proven_fail` says nothing about the database.

An advisory result uses a finding id rather than a contract rule id. It cannot overwrite a rule result.

## Validity and expiry

A receipt describes one commit, one schema and one contract. Change any of them and it is stale. It also expires 30 days after the run whatever happens. The expiry is inclusive: at `expires_at` the receipt is expired.

`validationroom check` reports one of four states:

- `valid`: the signature verified (or the receipt is local and unsigned), it has not expired, and the commit matches.
- `stale`: the current commit is different.
- `expired`: the expiry has passed.
- `invalid`: a check failed, such as a bad signature or a malformed bundle.

It checks the signature offline where it has a bundle and a verifier, compares the commit with the current one, and can look up log inclusion through `GET /api/verify` when given an id.

## What a receipt does not contain

No keys, tokens, request bodies, response values or personal data. Evidence is a structural fingerprint plus seed markers. The independence block lists model vendors and ids, not prompts. The contract and app model are bound by hash, and the log stores the signed bundle, which is public by design.

## Verifying one yourself

```bash
npx validationroom check receipt.dsse.json --commit <sha>
```

The page at `/r/<id>` shows the same fields, the chain inclusion and the signing identity, and runs the full check (signature, identity, expiry, staleness) as it loads, in plain words. `/verify` takes a receipt id or link, or a receipt file, and checks a file with `POST /api/verify`: the file is checked on the server and not stored, and the answer says whether the same receipt is in the public log.
