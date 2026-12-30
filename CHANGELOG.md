# Changelog

All notable changes to this project are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
