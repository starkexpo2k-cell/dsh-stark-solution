# Development

## Toolchain

- Node.js `^24.22.3 || >=26.13.1` (ESM only)
- TypeScript (compiled from `src/` to `lib/`; `lib/` is the published output)
- Git
- Zero runtime dependencies; dev dependencies include Ajv and DSH/Cordis packages for tests

```sh
npm ci
npm run build
npm run typecheck
node --test "tests/**/*.test.mjs"
node scripts/eval.mjs
npm run pack:check
npm run dsh:smoke
```

`npm run dsh:smoke` packs the tarball, adds it to a real DSH profile in a temporary `DSH_HOME`, and checks that `dsh --profile ci --dump-config` contains `# == dsh-stark-solution`.

## Layout

- `src/core/` — contract validation, change classification, overlay, verdict lattice, report v2, redaction, execution, proof orchestrator, writer, schema loader.
- `src/git/` — no-shell process runner (timeout, abort, output ceiling, Windows tree kill), revision helpers, disposable worktrees.
- `src/adapters/node-test.ts` — structured NDJSON reporter and parser (`node-test-reporter-v2`).
- `src/cli/` — argument parsing, config precedence, `prove` / `explain` / `schema` / `adapters`.
- `src/dsh/` — Cordis plugin (`name`, `inject`, `apply`), approval request, tool result schemas and rendering.
- `schema/stark-proof-v2.json` — report JSON Schema Draft 2020-12.
- `tests/fixtures/corpus.mjs` — F01–F28 evaluation corpus; `scripts/eval.mjs` enforces `false-verified = 0`.

## Boundaries

- The DSH tool parameters and output schema stay inside the DSH JSON Schema subset; limits are enforced in `execute` by the core contract.
- `stark_proof` requires one-shot approval; CLI use is operator-invoked and does not ask DSH for approval.
- Test execution uses the current operating-system account; Git worktrees are not a security sandbox.
- Cleanup failure always yields `error` with `cleanup-failed`; a `verified` verdict is never reported if cleanup failed.
- The product requirements are tracked in [PRD.md](../PRD.md) in this repository.

## Support policy

DSH is in developer preview and can introduce breaking changes. The package declares a supported DSH engine range and a verified-version list; run `npm run dsh:smoke` after changing DSH dependencies.
