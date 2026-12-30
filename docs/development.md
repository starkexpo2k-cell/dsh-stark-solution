# Development

## Toolchain

- Node.js `^24.22.3 || >=26.13.1` (ESM only); `.nvmrc` pins major 24
- TypeScript (compiled from `src/` to `lib/`; `lib/` is the published output)
- Git
- Zero runtime dependencies; dev dependencies include Ajv, ESLint, Prettier, VitePress, Stryker, and DSH/Cordis packages for tests

```sh
npm ci
npm run build
npm run lint
npm run format:check
npm run typecheck
node --test "tests/**/*.test.mjs"
node scripts/eval.mjs
npm run coverage
npm run mutate:core
npm run docs:build
npm run pack:check
npm run dsh:smoke
npm run check
```

TypeScript `6.0.3` is pinned so `typescript-eslint` uses the TypeScript 6 API while `tsc` builds the project.

`npm run dsh:smoke` packs the tarball, adds it to a real DSH profile in a temporary `DSH_HOME`, and checks that `dsh --profile ci --dump-config` contains `# == dsh-stark-solution`.

## Layout

- `src/core/` — contract validation, change classification, overlay, verdict lattice, report v2, redaction, execution, proof orchestrator, repository lock, mutation audit, writer, schema loader.
- `src/git/` — no-shell process runner (timeout, abort, output ceiling, Windows tree kill), revision helpers, disposable worktrees.
- `src/adapters/` — `node-test`, `pytest`, `vitest`, `jest`, `go-test`, generic JUnit fallback, and shared JSON reporter helpers.
- `src/cli/` — argument parsing, config precedence, `prove` / `explain` / `schema` / `adapters` / `mutate` / `mcp`.
- `src/dsh/` — Cordis plugin (`name`, `inject`, `apply`), runtime locale loading, approval request, tool result schemas and rendering.
- `schema/stark-proof-v2.json` — report JSON Schema Draft 2020-12 with frozen hash.
- `tests/fixtures/<runner>/<Fxx-slug>/` — per-fixture directories with `generator.mjs`, `selection.json`, `expected.json`; `scripts/gen-fixtures.mjs` regenerates them and `scripts/eval.mjs` enforces `false-verified = 0`.
- `templates/adapter/` and `scripts/new-adapter.mjs` — starter adapter and fixture generator.

## Boundaries

- The DSH tool parameters and output schema stay inside the DSH JSON Schema subset; limits are enforced in `execute` by the core contract.
- `stark_proof` requires one-shot approval; CLI use is operator-invoked and does not ask DSH for approval.
- Test execution uses the current operating-system account; Git worktrees are not a security sandbox.
- Cleanup failure always yields `error` with `cleanup-failed`; a `verified` verdict is never reported if cleanup failed.
- Behavior and scope decisions are documented in `README.md`, `CHANGELOG.md`, and `docs/`.

## Support policy

DSH is in developer preview and can introduce breaking changes. The package declares a supported DSH engine range and a verified-version list; run `npm run dsh:smoke` after changing DSH dependencies.

## CI and release

- `.github/workflows/ci.yml` runs build, docs build, lint, typecheck, format, the OS × Node test matrix, coverage, pack, CLI smoke, invariants, eval, and the test report job on pull requests, `main`, and `merge_group`.
- `.github/workflows/dsh.yml` runs real DSH configuration and composition checks for `0.4.0-rc.2` (blocking) and `0.4.1-alpha.1` (advisory).
- `.github/workflows/release.yml` publishes on `v*` tags with npm trusted publishing (OIDC, no `NPM_TOKEN`), build provenance attestation, SBOM, SHA-256 checksums, and a GitHub release.
- `dependency-review.yml`, `secrets.yml`, `workflows-lint.yml`, `scorecard.yml`, and `nightly.yml` cover supply chain, secret scanning, workflow linting, Scorecard, and nightly repeat runs.
- `pr-hygiene.yml` runs labeler, size labels, semantic PR titles, first-interaction greeting, stale handling, and thread locking.

Dependabot version updates and Release Please automation are disabled; releases are tag-driven through `release.yml`.

The repository ruleset that requires these checks must be configured in GitHub repository settings; it is not controllable from repository files.
