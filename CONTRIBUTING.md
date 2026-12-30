# Contributing to Stark Solution

Thank you for your interest in StarkProof. This guide explains how to report problems, propose changes, open a pull request, and pass review. It follows the community practices used by GitHub, Microsoft VS Code, Node.js, and Google open-source projects, adapted for this repository.

By contributing, you agree that your contributions are licensed under the Apache License 2.0, as described in [LICENSE](LICENSE), and that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md). There is no separate Contributor License Agreement.

## Contents

- [Ways to contribute](#ways-to-contribute)
- [Before you start](#before-you-start)
- [Reporting issues](#reporting-issues)
- [Security reports](#security-reports)
- [Pull request rules](#pull-request-rules)
- [Development setup](#development-setup)
- [Coding standards](#coding-standards)
- [Tests and fixtures](#tests-and-fixtures)
- [Commit messages](#commit-messages)
- [Review and merge process](#review-and-merge-process)
- [AI contribution policy](#ai-contribution-policy)
- [Documentation](#documentation)
- [Releases](#releases)
- [Getting help](#getting-help)

## Ways to contribute

You can help without writing core code:

- Report reproducible bugs with the bug report form.
- Request features with a concrete use case.
- Request a test runner adapter with its machine-readable output format.
- Improve documentation, examples, and translations.
- Add fixtures, edge-case tests, or mutation tests.
- Review pull requests and answer usage questions.
- Use the issue reactions instead of posting `+1` comments.

## Before you start

1. Search open and closed issues and pull requests first.
2. Use the issue forms. Do not open a blank issue.
3. For a bug, include a minimal reproduction and the exact verdict and reason codes.
4. For a new feature, public API change, schema change, verdict change, exit-code change, or approval change, open an issue first and wait for maintainer feedback before writing code.
5. For a large or risky change, open a draft pull request early so design feedback comes before detailed work.
6. Keep one logical change per issue and per pull request. Do not mix unrelated refactoring with a bug fix.
7. To claim an issue, comment with a short plan. Wait for a maintainer to assign it to you. Do not open a pull request for an unassigned feature issue unless a maintainer asks you to.

## Reporting issues

Use the templates in `.github/ISSUE_TEMPLATE/`:

- **Bug report** (`bug.yml`): version, Node.js version, operating system, command, expected result, actual result, verdict, and reason codes.
- **Feature request** (`feature.yml`): the blocked workflow, the proposed behavior, the area, and schema or reason-code impact.
- **Adapter request** (`adapter-request.yml`): runner name and version, machine-readable output, how to select one test ID, exit codes, and setup behavior.

Issue rules:

- One issue per problem or request. Do not list several unrelated bugs in one issue.
- Search before posting. Add details to an existing issue only when it is the same problem.
- Provide a minimal reproduction repository or a small test file when possible.
- Include the StarkProof version, Node.js version, DSH version if applicable, operating system, exact command, and report verdict with reason codes.
- Use reactions instead of `+1` comments.
- Never paste secrets, tokens, private repository contents, or unredacted logs. Redact paths and values first.
- Do not report security vulnerabilities in public issues. Use [SECURITY.md](SECURITY.md).
- Do not post AI-generated bulk comments, speculative bug lists, or unsolicited patches from bots or agents. See [AI contribution policy](#ai-contribution-policy).

Maintainers may close issues that are off-topic, duplicates, missing a reproduction, or outside the scope of the project. Off-topic or abusive comments are moderated under the Code of Conduct.

## Security reports

Do not open a public issue for a vulnerability. Report it privately through GitHub Security Advisories:

https://github.com/starkexpo2k-cell/dsh-stark-solution/security/advisories/new

Include affected versions, a minimal reproduction, and impact. Do not include live secrets or private repository contents. See [SECURITY.md](SECURITY.md) for scope and the disclosure process.

## Pull request rules

Pull requests are the normal way to change `main`. The repository owner may bypass rules only for initial repository setup or an emergency, and should document the reason.

### Before opening a pull request

- Start from the latest `main`.
- Create a topic branch in your fork with a short name such as `fix/broken-test-detection`, `feat/new-adapter`, or `docs/clarify-schema`.
- Link the pull request to an issue when one exists. Use `Fixes #123` when the pull request closes the issue.
- Open a draft pull request for work in progress if you want early feedback.
- Rebase or merge `main` into your branch as needed. Do not force push to `main`.

### Pull request content

- Keep the pull request focused on one logical change. Small, reviewable pull requests merge faster.
- Fill in `.github/pull_request_template.md`.
- Use a Conventional Commit style title, for example `fix: reject relative revision refs`. The `semantic-pr` check enforces this.
- Explain the problem, the change, and the tests you ran.
- Add or update tests for every behavior change.
- Update documentation for user-visible behavior changes.
- Add an entry under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for user-visible changes.
- Do not include unrelated formatting, generated build output, or refactoring.
- Do not weaken fail-closed checks, reason-code mapping, schema validation, path safety, redaction, or approval handling.
- Never commit secrets, tokens, private logs, `lib/`, `coverage/`, `reports/`, `docs/.vitepress/dist/`, or npm tarballs.
- Keep all tracked files non-executable (mode `100644`). Run `git ls-files -s | grep 100755` and confirm it prints nothing. npm sets execute permission on the installed `stark-proof` command, so repository scripts do not need the executable bit. Some import tools reject repositories with executable files.
- Do not edit generated files by hand: `docs/reason-codes.md` is generated by `npm run docs:reason-codes`.
- Do not change `schema/stark-proof-v2.json` or reason-code enums without an issue and a new schema version plan. The v2 schema is frozen.

### Pull request checks

All pull requests must pass the checks in `.github/workflows/`:

- `CI / build`, `CI / docs`, `CI / lint`, `CI / typecheck`, `CI / format`
- `CI / test` on Ubuntu, Windows, and macOS with Node.js 24 and 26
- `CI / coverage` (overall line/function 90%, branch 80%; `verdict.ts` 100% branches)
- `CI / pack`, `CI / cli-smoke`, `CI / invariants`, `CI / eval` (must report `false-verified=0`), `CI / report`
- `DSH / config` and `DSH / composition` for `0.4.0-rc.2` (blocking) and `0.4.1-alpha.1` (advisory)
- `gitleaks` secret scan, `actionlint` and `zizmor` workflow checks, and `dependency-review`
- `semantic-pr` for the pull request title

Run the local checks before asking for review:

```sh
npm ci
npm run check
npm run docs:build
npm run mutate:core
```

## Development setup

Requirements:

- Node.js `^24.22.3 || >=26.13.1` and npm
- Git
- Optional: Python 3 and pytest, Go, and DSH for real-runner checks. The adapter fixture tests use fake runners and do not need these tools.

```sh
git clone https://github.com/starkexpo2k-cell/dsh-stark-solution
cd dsh-stark-solution
git switch main
npm ci
npm run build
npm run demo
```

Optional local hooks. `npx lefthook install` installs the pre-commit and commit-msg hooks. The pre-commit hook runs lint-staged and gitleaks when available; the commit-msg hook runs commitlint.

```sh
npx lefthook install
npm run format
```

Useful commands:

| Command | Purpose |
| --- | --- |
| `npm run build` | Compile `src/` to `lib/` with TypeScript. |
| `npm run typecheck` | Run `tsc --noEmit`. |
| `npm run lint` | Run ESLint on the repository. |
| `npm run format` / `npm run format:check` | Apply or check Prettier formatting. |
| `npm run coverage` | Run the full test suite with coverage gates and the verdict branch gate. |
| `npm run check` | Build, lint, format check, typecheck, reason-code check, coverage, tests, eval, and pack check. |
| `npm run mutate:core` | Run Stryker on `lib/core/verdict.js` with a 60% break threshold. |
| `npm run docs:build` | Build the VitePress documentation site. |
| `npm run docs:reason-codes` | Regenerate `docs/reason-codes.md`. |
| `npm run dsh:smoke` | Pack the tarball and add it to a real DSH profile in a temporary `DSH_HOME`. |
| `npm run new-adapter -- --name <runner>` | Create an adapter starter and fixture directory. |
| `npm run compat:matrix` | Regenerate `docs/compatibility-matrix.md` from package metadata. |
| `node scripts/eval.mjs` | Run the fixture evaluation corpus; `false-verified` must be 0. |
| `npm run pack:check` | Pack and check expected files and exports. |

TypeScript `6.0.3` is pinned so `typescript-eslint` uses the TypeScript 6 API while `tsc` builds the project.

## Coding standards

- Use TypeScript ESM only (`"type": "module"`). Import compiled files with `.js` extensions.
- Keep the runtime dependency count at zero. Do not add a runtime package without maintainer agreement.
- Do not import network modules or call `fetch` in runtime source. Tests enforce this invariant.
- Never use a shell for test or Git commands. Pass argv arrays to the process runner.
- Preserve fail-closed behavior. Unknown runner output must become `unclassified`, never `verified`.
- Validate all input at the contract boundary. Reject relative refs, unsafe paths, symlinks, NUL bytes, and out-of-range options.
- Keep environment variables minimal. Child test processes get an allowlist plus `TZ=UTC` and declared profile values.
- Bound output and redact secrets in reports, excerpts, Markdown, tool results, and SARIF.
- Do not let mutation results change the P0 verdict.
- Keep the DSH tool JSON Schema inside the supported subset; `tests/plugin.test.mjs` checks this.
- Keep the approval requirement one-shot and fail-closed. Only `allowed-once` may proceed.
- Keep code formatted with Prettier and free of ESLint errors.
- Follow existing file and function style. Prefer small, explicit functions over clever abstractions.

## Tests and fixtures

Every behavior change needs a test. Bug fixes need a regression test that fails before the fix and passes after it.

- Node test runner files live in `tests/*.test.mjs`.
- Fixtures live in `tests/fixtures/<runner>/<Fxx-slug>/` with `generator.mjs`, `selection.json`, and `expected.json`.
- `node scripts/gen-fixtures.mjs` regenerates the fixture directories.
- `node scripts/eval.mjs` enforces `false-verified = 0` on the node-test corpus.
- Adapter additions need at least 17 fixture directories for the new adapter and registration in `tests/adapters-fixtures.test.mjs`.
- `lib/core/verdict.js` has a 100% branch coverage gate. Add tests for every new verdict branch.
- Overall coverage gates are 90% lines, 90% functions, and 80% branches.
- New tests must be deterministic, offline, and safe to run on Linux, macOS, and Windows.
- Use temporary directories under the OS temp directory and clean them up. Do not depend on files outside the repository.

## Commit messages

- Use one line in Conventional Commit format: `<type>(optional-scope): <summary>`.
- Allowed types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`, `build`, `revert`.
- Use the imperative mood and no trailing period. Keep the subject at or under 100 characters.
- Examples: `fix: remove partially registered worktrees on cancel`, `docs: explain adapter fixture layout`.
- Put details in the pull request description, not in multi-line commit footers.
- Do not add AI attribution or generated-by footers.
- Commitlint enforces the format.

## Review and merge process

- A maintainer reviews each pull request. Expect feedback on correctness, fail-closed behavior, tests, documentation, and scope.
- Required checks must pass on the latest commit before merge.
- The branch must be up to date with `main` when the ruleset requires it.
- Address review comments with new commits. Do not force push to `main`.
- All review conversations must be resolved before merge.
- When rules require reviews, at least one maintainer approval is needed. Stale approvals are dismissed after new commits. For a solo-maintainer repository, the ruleset may require zero approvals until a second maintainer is added.
- Keep pull request titles and descriptions accurate. Update the description if the change scope changes.
- Merging uses squash merge or rebase merge to keep linear history, or the merge queue when enabled. Do not merge with failing or pending required checks.
- Maintainers may close pull requests that are stale, out of scope, or not understandable without a clear problem statement.

## AI contribution policy

AI-assisted contributions are allowed when a human contributor takes full responsibility for them.

- You must understand every line you submit. Do not submit code you cannot explain or maintain.
- Test the change locally and report the real test results.
- Disclose substantial AI assistance in the pull request description. Say which parts were assisted and what you checked.
- Do not use AI tools to create issues, comments, reviews, or pull requests at scale without maintainer approval first.
- Do not let an agent open unsolicited pull requests. Start from a real issue or a maintainer-approved task.
- Do not fabricate links, test output, benchmark results, or reproductions.
- Do not paste secrets, private code, or user data into external AI services when preparing a contribution.
- Maintainers may close low-quality or unreviewable AI-generated contributions.

## Documentation

- User-facing documentation lives in `docs/` and is built with VitePress (`npm run docs:build`).
- Keep `README.md` accurate for installation, quick start, commands, and links.
- Keep [docs/adapters.md](docs/adapters.md), [docs/config.md](docs/config.md), [docs/cli.md](docs/cli.md), and [docs/dsh.md](docs/dsh.md) in sync with code.
- Do not edit `docs/reason-codes.md` by hand. Change the reason catalogue and run `npm run docs:reason-codes`; `tests/docs.test.mjs` checks that the file is current.
- Update `docs/compatibility-matrix.md` with `npm run compat:matrix` when supported versions or adapters change.
- Update the Simplified Chinese README when the quick start or command surface changes enough to mislead readers.
- Keep examples tested. Do not claim a command works if it has not been run.

## Releases

- Releases follow Semantic Versioning and [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
- Dependabot and Release Please automation are disabled in this repository.
- Maintainers prepare version changes and changelog entries manually in a pull request.
- Pushing a `v*` tag runs `.github/workflows/release.yml`. The workflow publishes to npm with trusted publishing (OIDC, no `NPM_TOKEN`), creates provenance and an SBOM, writes `SHA256SUMS`, and creates a GitHub release.
- Maintainers publish releases. Contributors must not publish packages, push tags, or change release settings.
- Report schema changes require a new schema version. Do not change v2 in place.

## Getting help

- Usage questions and bug reports: open an issue or read [SUPPORT.md](SUPPORT.md).
- Security problems: follow [SECURITY.md](SECURITY.md). Do not open a public issue.
- DSH platform problems: report them to the DeepSeek Harness project.
- Governance and decision process: see [GOVERNANCE.md](GOVERNANCE.md).
- Full guides: [README.md](README.md) and [docs/](docs/index.md).
