# Plugin SDK

A plugin is how ValidationRoom checks one kind of thing. The runner hands it scoped clients, it probes the app, and it reads what came back. There are two kinds: probe plugins, which can prove a rule, and advisory plugins, which can only add notes.

The tool only runs the plugins it comes with. It can't load one from outside, so a new plugin is a pull request to this repository. For something particular to one app, a check in a few lines of YAML is simpler: see [checks.md](checks.md).

The interface is in `packages/core/src/plugin/types.ts` and `advisory.ts`. The example plugin in `examples/plugin-hello` is a complete probe plugin you can copy.

## Probe plugins

```ts
interface ProbePlugin {
  id: string; // "vr/supabase-isolation"
  version: string; // "0.1.0"
  handles: RuleType[]; // the rule types it tests, such as isolation or route_auth
  permissions: {
    targets: ("supabase-rest" | "supabase-storage" | "app-http" | "public-tls" | "app-files")[];
    needsServiceRole: boolean; // must be false for probe plugins
  };
  plan(rule: Rule, model: AppModel, hypotheses: Hypothesis[]): ProbeCase[];
  run(c: ProbeCase, ctx: ProbeContext): Promise<ProbeObservation>;
  judge(rule: Rule, obs: ProbeObservation[]): RuleJudgement; // pure and deterministic
}
```

`plan` turns a contract rule into cases. A case has an id that is unique within the plugin, the rule it belongs to, the persona that acts, a one-line description, and opaque parameters. Hypotheses are extra parameters from the AI step. A plugin may use them to add a case, but they never reach the judge.

`run` performs one case with the context. The context has an `anon` client, one client per seeded persona (`vr_a`, `vr_b`, `vr_admin`), and an HTTP client pinned to the app's origin. Each client carries its own session in a closure. A plugin cannot read a key or token from it, and the service-role key is never passed in. When a probe changes or adds a row, `repair` puts the run's own rows back, so that one broken rule doesn't spoil the next one's test.

`judge` reads the observations and returns exactly one outcome: `proven_fail`, `not_reproduced`, `not_tested` or `not_applicable`. It is a pure function of the observations. It never sees model output. If an observation errored, the runner will not accept `not_reproduced` from the judge.

The runner enforces the manifest. A plugin that calls a target it did not declare has its rule marked `not_tested`. A plugin that asks for the service role is refused before the run starts. A plugin that throws, plans nothing or returns a bad outcome produces `not_tested`, never a pass.

## Advisory plugins

```ts
interface AdvisoryPlugin {
  id: string;
  version: string;
  analyse(model: AppModel, context: AdvisoryContext): Promise<Advisory[]> | Advisory[];
}

interface Advisory {
  id: string; // stable, e.g. "splinter:rls_disabled_in_public"
  detail: string; // plain English
}
```

The advisory context has one function, `query(sql)`. It runs SQL against the local database inside a read-only transaction with a statement timeout. A plugin cannot write through it. Advisory findings are recorded with the `advisory` outcome. They cannot replace a probe's outcome or change a summary count for any other state.

`vr/splinter` is the first-party advisory plugin. It runs the vendored Supabase splinter lints and maps each row to one note.

## Adding a plugin

1. Make a package with `@validationroom/core` as a dependency. Export the plugin object from `src/index.ts`.
2. Point the package `types` at `./src/index.ts` so the CLI can typecheck against the source. Build to `dist` for runtime.
3. Write unit tests with fake persona clients and fake HTTP responses. Cover a leak and a no-leak case, plus one failure case such as an errored request.
4. Run `pnpm typecheck && pnpm lint && pnpm test`.
5. Add it to `PLUGINS` in `packages/cli/src/main.ts`, to `apps/web/lib/registry.ts` and to `apps/web/lib/what-it-tests.ts`. `fixtures/registry.test.ts` and `what-it-tests.test.ts` keep them the same. Then open a pull request.
6. Give the plugin its own version, starting at `0.1.0`, and raise it whenever what it tests or how it judges changes. Receipts record it, so the same version has to mean the same behaviour.

## Rules for plugins

- Never put a key, token, response body or personal data in an observation, a receipt or a log. The runner redacts bodies, but the safest body is the one you never keep.
- Never let model output decide an outcome. Only `judge` does, and it reads observations.
- Keep to the targets you declare. Use the persona clients rather than building your own requests with a key.
- Write error messages for the person running the check. Name the table, bucket or route, and say what happened.
- Do not overclaim. An outcome is one rule's result, not a verdict on the app.

## Reference

- `packages/core/src/plugin/types.ts`: probe types.
- `packages/core/src/plugin/advisory.ts`: advisory types and runner.
- `packages/core/src/plugin/permissions.ts`: what the runner scopes.
- `examples/plugin-hello`: a small probe plugin with tests.
- `plugins/splinter`: an advisory plugin.
