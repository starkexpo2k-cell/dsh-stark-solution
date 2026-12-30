# Changelog

All notable changes to this project are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Package root exports `./lib/index.js` (Cordis plugin contract, no default export); `./plugin` remains `./lib/dsh/plugin.js`.
- Runtime locale loading from `locale/en.json`, with `meta.title` and `meta.description` for market display.
- Separate runner adapters: `pytest-junit-v1` (exit code 5 no-tests, exit code 2 collection error), `vitest-json-v1`, `jest-json-v1`, and `go-test-json-v1` (JSON event stream); generic `junit-xml-v1` remains for custom profiles.
- Per-fixture directories `tests/fixtures/<runner>/<Fxx-slug>/{generator.mjs,selection.json,expected.json}`: 28 node-test fixtures plus 18 each for pytest, vitest, jest, and go-test; `node scripts/gen-fixtures.mjs` regenerates them.
- Repository-wide lock per repository path, with timeout to `blocked: worktree-failed` and abort to `blocked: cancelled`.
- Widened selection provenance: `selection.provenance = "widened"` when a missing test ID is re-run at file level without blocking conditions.
- Mutation audit: hunk-revert mutants, JS/TS/JSX and Python operators (equality, boundary, arithmetic, boolean, return, string literal, drop call), and PRD statuses (`Killed`, `Survived`, `NoCoverage`, `Timeout`, `CompileError`, `Invalid`, `RuntimeError`, `Ignored`).
- Stryker configuration for `lib/core/verdict.js` with break threshold 60% (measured 82.65%).
- Coverage gates: overall lines 90%, branches 80%, functions 90%, plus 100% branch coverage for `lib/core/verdict.js`.
- ESLint flat config, Prettier, lint-staged, lefthook, commitlint, `.nvmrc`, `.all-contributorsrc`; TypeScript pinned to 6.0.3 so typescript-eslint runs with the TS 6 API while `tsc` builds the project.
- VitePress documentation site under `docs/` with getting-started, CLI, DSH, schema, threat-model, troubleshooting, contributing, and compatibility-matrix pages, plus `scripts/gen-compat-matrix.mjs` and Pages workflow.
- Adapter starter template and `npm run new-adapter -- --name <runner>`.
- Full workflow set: `ci.yml` (build, docs, lint, typecheck, format, OS × Node matrix 24/26, coverage, pack, CLI smoke, invariants, eval, report; `merge_group`), `dsh.yml` (0.4.0-rc.2 blocking and 0.4.1-alpha.1 advisory), `dependency-review.yml`, `secrets.yml`, `workflows-lint.yml`, `nightly.yml`, `release.yml` (tags `v*`, OIDC trusted publish without `NPM_TOKEN`, provenance attestation, SBOM, SHA256SUMS, GitHub release), `pages.yml`, `pr-hygiene.yml`, and a SHA-pinned Scorecard workflow.
- Issue forms in YAML (`bug.yml`, `feature.yml`, `adapter-request.yml`, `config.yml`), `VULNERABILITY_REPORT.yml`, labeler and release-note configurations, hook example scripts, demo GIF, and README badges and `npx` quickstart.
- Market index rewritten to format 1 with `latest` 1.0.0 and validated with `parseMarketIndex` in tests.

### Removed

- Dependabot version-update config, Release Please workflow, release-please config, and release-please manifest; releases are tag-driven and release changes are manual.

### Fixed

- Report tool version now matches package version 1.0.0.
- Cancellation during worktree setup reports `blocked: cancelled`, removes partially registered worktrees, and leaves the checkout unchanged.
- Report writer, approval, and proof failures in the DSH tool fail closed with structured results.

## [1.0.0] - 2026-12-30

### Added

- MCP stdio server (`stark-proof mcp --allow-unattended`) with initialize, tools/list, and stark_proof tools/call.
- SARIF 2.1.0 export (`--format sarif`) and machine-readable result locations.
- DSH Go presentation meta `toolCard()` capped at 8 KiB and hook examples.

### Changed

- Report schema v2 frozen; schema changes require a new schema version.

## [0.5.0] - 2026-12-30

### Added

- `stark-proof mutate` test-strength audit: hunk/line operator mutants (equality negate, boolean flip, return boolean), killed/survived/inconclusive vocabulary, weak-test reporting, max-mutant and time-budget limits. Mutation results never change the P0 verdict.

## [0.4.0] - 2026-12-30

### Added

- Plugin icon, market metadata (`market/plugins.txt`, `market/index.json`, icons), and market generation notes.
- Simplified Chinese locale and documentation.

## [0.3.0] - 2026-12-30

### Added

- JUnit XML parser and `junit-xml-v1` adapter with built-in `pytest`, `vitest`, `jest`, and `go-test` profiles.
- `{REPORT_FILE}` argv substitution, custom profile guides, infrastructure config diff detection for JUnit profiles, and `--also-run` pass-to-pass context selections.

## [0.2.0] - 2026-12-30

### Added

- Property-based contract, verdict, and redaction tests plus a generated reason-code handbook.
- English locale resource (`locale/en.json`), configuration guide, background job tests, docs checks.
- Release Please, Scorecard, and npm provenance publish workflows.

## [0.2.0-rc.1] - 2026-12-30

### Added

- TypeScript ESM core compiled to `lib/` with zero runtime dependencies (DEC-02).
- Fail-closed contract validation for full commit SHAs, relative test paths, and bounded options.
- Disposable detached worktrees that leave the primary checkout unchanged and clean up after every outcome.
- Hashed candidate test overlay applied to both sides, with self-authored and modified-test warnings.
- Verdict lattice (`verified`, `not_verified`, `inconclusive`, `blocked`, `error`) with reason-code enum.
- Report schema v2 (`schema/stark-proof-v2.json`), JSON, Markdown, CTRF, and JUnit renderers.
- Structured Node.js test reporter (`node-test-reporter-v2`) with assertion/exception kinds, hook errors, collection errors, dependency detection, timeout, output limit, exit mismatch, retry, ambiguity, and no-tests classification.
- Strict assertions mode, repeats, control run, isolation check, dependency policies (`none`, `link-primary`, `approved-setup`).
- Standalone CLI: `prove`, `explain`, `schema`, `adapters`, with config precedence and exit codes 0/1/2/3/4/64.
- DSH plugin `stark-solution` registering `stark_proof` with one-shot approval, structured results, background jobs, and no runtime DSH imports.
- F01-F28 evaluation corpus and `scripts/eval.mjs` enforcing `false-verified = 0`.
- Pack check, real DSH profile smoke script, buggy-calculator demo, and GitHub CI.
