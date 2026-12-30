# StarkProof Product Requirements (summary)

This file records the normative product decisions kept in the repository. It summarizes PRD v2.0 as implemented by this project.

## Problem

Coding agents report tests as fixed or claim regressions are resolved without trustworthy evidence. StarkProof gives one conservative, local, auditable answer for **explicitly selected tests** on **two immutable commits**.

## Core rules

1. The base and candidate revisions must be full 40- or 64-character commit SHAs; refs and branch names are rejected.
2. Selected test files are relative POSIX paths inside the repository; traversal and absolute paths are rejected.
3. Both revisions run in detached temporary worktrees; the primary checkout is never changed. Worktrees are cleaned up on success, failure, timeout, and cancellation.
4. Candidate test-file content is overlaid onto the base worktree so the same test runs on both sides. Base and candidate hashes are recorded; warnings flag self-authored or modified tests.
5. Verdict precedence is `error` > `blocked` > `inconclusive` > `not_verified` > `verified`.
6. `verified` requires at least one selected test with a qualifying fail-to-pass transition: base failed with an assertion failure (or exception unless `--strict-assertions`) and candidate passed, with no invalidating condition.
7. Exit codes: 0 verified, 1 not_verified, 2 inconclusive, 3 blocked, 4 error, 64 CLI usage.
8. Output is bounded by time and a combined output ceiling; timeouts, output limits, crashes, exit-code mismatch, retries, flakiness, order dependence, and collection/setup errors are inconclusive, never verified.
9. Secrets matched by redaction patterns are masked in reports, excerpts, Markdown, and tool results.
10. Dependencies are never installed silently: `none`, `link-primary` (existing dependency directory, lockfile parity required), or `approved-setup` (explicit argv arrays approved by the user).
11. The DSH tool requires one-shot approval and returns structured results only. Cleanup failures yield `error`/`cleanup-failed`.
12. Report schema v2 is versioned and validated against `schema/stark-proof-v2.json`.

## Decisions

- **DEC-02**: TypeScript ESM compiled to `lib/`, zero runtime dependencies.
- **DEC-04**: Exit code mapping above.
- **DEC-07**: Requirements live in this repository as `PRD.md`.
- **DEC-01/03/05/06/08–15**: fail-closed validation, report schema v2, overlay rule, approval fail-closed mapping, bounded output, worktree isolation, no implicit setup, reproducibility, fixture corpus F01–F28 with `false-verified = 0` gate, DSH bundle contract (root export exposes `name`, `inject`, `apply`, no default export).

## Milestones

- **M0 (0.2.0-rc)**: core, Node adapter, CLI, report v2, DSH plugin, fixture corpus, pack and DSH smoke.
- **M1 (0.2.0)**: property tests, redaction coverage, background jobs, i18n, config docs, reason-code handbook, docs site, release automation.
- **M2 (0.3.0)**: JUnit XML and pytest/Vitest/Jest/Go adapters, dependency policies, infrastructure diff, `--also-run` context.
- **M3 (0.4.0)**: icon/locale market metadata, Chinese docs, changelog.
- **M4 (0.5.0)**: `stark-proof mutate` (test-strength audit; never changes P0 verdict), determinism fixtures.
- **M5 (1.0.0)**: schema freeze, MCP server `--allow-unattended`, hook examples, presentation meta, SARIF export.
