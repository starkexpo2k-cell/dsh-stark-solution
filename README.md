# Stark Solution

[![CI](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/ci.yml/badge.svg)](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/ci.yml)
[![DSH](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/dsh.yml/badge.svg)](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/dsh.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/starkexpo2k-cell/dsh-stark-solution/badge)](https://securityscorecards.dev/viewer/?uri=github.com/starkexpo2k-cell/dsh-stark-solution)
[![npm](https://img.shields.io/npm/v/dsh-stark-solution.svg)](https://www.npmjs.com/package/dsh-stark-solution)
[![Node.js](https://img.shields.io/node/v/dsh-stark-solution.svg)](package.json)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**StarkProof** gives a conservative, local answer to one question: did the selected regression test fail on the base commit and pass on the candidate commit for the right reason?

You pass two full Git commit hashes and explicit test selections. StarkProof runs the selected tests on both commits in disposable detached worktrees and returns `verified` only when a selected test fails for an assertion (or an exception, unless `--strict-assertions` is set) on base and passes on candidate, with no invalidating condition.

The tool is local-first and has zero runtime dependencies. It does not call a model, a hosted service, or the network. The package is a DeepSeek Harness (DSH) bundle (`dsh.bundle`) and also ships a standalone CLI and a typed core library.

![StarkProof runs a selected test on two commits and prints verdict verified with reason fail-to-pass.](docs/assets/demo.gif)

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Install](#install)
- [Usage](#usage)
- [Verdicts and exit codes](#verdicts-and-exit-codes)
- [Built-in adapters](#built-in-adapters)
- [Safety and scope](#safety-and-scope)
- [Documentation](#documentation)
- [Contributing and community](#contributing-and-community)
- [Release status](#release-status)
- [License](#license)

## Features

- **Fail-closed verdicts.** Every condition that makes evidence unsafe is classified as `inconclusive`, `blocked`, or `error`, never `verified`.
- **Same test on both revisions.** Candidate test file contents are hashed and overlaid onto the base worktree so the same test runs on both sides.
- **Primary checkout untouched.** Both revisions run in detached temporary worktrees. Worktrees and branches are removed after every outcome, including timeout and cancellation.
- **No implicit dependency install.** `none` runs as-is, `link-primary` links existing dependency directories only when lockfiles match, and `approved-setup` runs explicit argv arrays approved by the user.
- **Bounded and redacted output.** Time, output size, and excerpt size are limited. Common secret patterns are redacted from reports, excerpts, Markdown, and tool results.
- **One-shot DSH approval.** The `stark_proof` tool returns structured results and asks for approval before any repository test code runs.
- **Runner adapters.** Built-in coverage for Node.js test runner, pytest, Vitest, Jest, Go test, and a generic JUnit fallback for custom profiles.
- **Audit tools.** `stark-proof mutate` reports test strength without changing the P0 verdict. `stark-proof mcp --allow-unattended` exposes a stdio MCP server. SARIF 2.1.0, CTRF, JUnit XML, Markdown, and JSON reports are supported.

## Requirements

- Node.js `^24.22.3 || >=26.13.1` (ESM only; `.nvmrc` pins major 24)
- Git
- DSH `>=0.4.0-rc.2 <0.5.0-0` for the DSH plugin
- Optional for real adapter runs: pytest 7+, Vitest 1+, Jest 29+, Go with `go test -json`

The test suite and the adapter fixture suite run on Linux, macOS, and Windows with Node.js 24 and 26.

## Quick start

Run the bundled demo from a clone. It creates a temporary Git repository with one regression and prints the verified proof:

```sh
git clone https://github.com/starkexpo2k-cell/dsh-stark-solution
cd dsh-stark-solution
npm ci
npm run demo
```

Expected output:

```text
verified: fail-to-pass
```

Try the CLI on your own repository with two full commit hashes:

```sh
npx --yes -p dsh-stark-solution stark-proof prove \
  --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/regression.test.mjs#test-name
```

`npx` works after the package is published to npm. Until then, use a local clone and `node bin/stark-proof.mjs`, or install from a packed tarball.

## Install

### CLI

```sh
# From npm after publication
npm install -g dsh-stark-solution
stark-proof --help

# From this repository
git clone https://github.com/starkexpo2k-cell/dsh-stark-solution
cd dsh-stark-solution
npm ci
npm run build
node bin/stark-proof.mjs --help
```

### DSH plugin

```sh
# Primary install path after publication
dsh plugin --profile demo add dsh-stark-solution

# From a packed tarball
npm pack
dsh plugin --profile demo add ./dsh-stark-solution-1.0.0.tgz

# From a pinned repository checkout
dsh plugin --profile demo add github:starkexpo2k-cell/dsh-stark-solution
```

Then check the profile:

```sh
dsh --profile demo --dump-config
```

The dump must contain `# == dsh-stark-solution` with `id: stark-solution`.

A Git install runs the `prepare` build script. The user must allow build scripts in the profile's `pnpm-workspace.yaml`. Prefer the npm or tarball path when build scripts are not allowed.

The plugin registers `stark_proof`. It requires DSH one-shot approval before running repository tests. Only `allowed-once` proceeds. `rejected`, `cancelled`, and `unavailable` return structured `blocked` results with codes `approval-rejected`, `approval-cancelled`, and `approval-unavailable`.

## Usage

### CLI

```sh
stark-proof prove --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/regression.test.mjs --test 'test/unit.test.mjs#handles empty input'

stark-proof explain report.json
stark-proof schema --version 2
stark-proof adapters
stark-proof mutate --repo . --base <base-sha> --candidate <candidate-sha> --test test/regression.test.mjs
stark-proof mcp --allow-unattended
```

Useful `prove` options:

| Option | Meaning |
| --- | --- |
| `--format json\|markdown\|ctrf\|junit\|sarif` | Output format. JSON is the default. |
| `--out FILE`, `--out-dir DIR` | Write the report to a file or timestamped files. |
| `--timeout-ms N`, `--repeats N` | Bound each run and repeat each side. |
| `--strict-assertions` | Verify only assertion failures on base, not other exceptions. |
| `--control-run`, `--isolation-check` | Check determinism and order dependence. |
| `--dependency-policy none\|link-primary\|approved-setup` | Control dependency access in worktrees. |
| `--profile ID\|FILE` | Select a built-in profile or custom profile JSON. |
| `--also-run PATH[#ID]` | Add pass-to-pass context selections. |
| `--keep-logs` | Keep raw runner logs outside the report. |

### DSH tool

`stark_proof` parameters: `repoPath`, `baseCommit`, `candidateCommit`, `tests` (`{ file, id? }[]`), and optional `profile`, `dependencyPolicy`, `setupCommands`, `repeats` (1–5), `timeoutMs` (1000–600000), `strictAssertions`, `background`.

Reports are written to `~/.stark-solution/reports/<timestamp>-<verdict>.json`. Tool results never contain raw logs or excerpts. When `background` is true and the host provides a jobs service, the tool returns `{ kind: 'background', jobId }` and the job result contains the same tool result.

### Config precedence

CLI flags > `<repo>/.stark-solution/config.json` > `~/.config/stark-proof/config.json` > built-in defaults.

## Verdicts and exit codes

| Verdict | Exit code | Meaning |
| --- | --- | --- |
| `verified` | 0 | A selected test failed on base and passed on candidate, with no invalidating condition. |
| `not_verified` | 1 | Both sides ran, but that transition did not occur (pass/pass, fail/fail, regression, skipped, missing test, no production change). |
| `inconclusive` | 2 | Evidence is not safe to classify: setup or collection error, timeout, output limit, runner crash, exit-code mismatch, retry, flaky repeat, control divergence, order dependence. |
| `blocked` | 3 | The proof did not run: invalid input, approval rejected/cancelled/unavailable, cancellation, dependency missing, no tests discovered, worktree failure. |
| `error` | 4 | Internal error, including cleanup failure. A cleanup failure never returns a verdict. |

Exit code `64` means a CLI usage error. Usage errors do not produce a report.

`verified` covers **only the selected tests on the two listed commits**. It is not proof of whole-patch correctness.

## Built-in adapters

| Adapter id | Profiles | Output |
| --- | --- | --- |
| `node-test-reporter-v2` | `node-test` | Internal structured NDJSON reporter |
| `pytest-junit-v1` | `pytest` | JUnit XML; exit code 5 means no tests collected |
| `vitest-json-v1` | `vitest` | Vitest JSON reporter |
| `jest-json-v1` | `jest` | Jest JSON reporter |
| `go-test-json-v1` | `go-test` | `go test -json` event stream |
| `junit-xml-v1` | custom profiles | Generic JUnit XML fallback |

See [docs/adapters.md](docs/adapters.md) for classification rules, the per-fixture directory layout, and how to add an adapter with `npm run new-adapter -- --name <runner>`.

## Safety and scope

- Worktrees isolate checkout state, not operating-system privileges or network access. Tests run as the current user. Use only repositories and tests you trust.
- The primary checkout is never modified. Proof worktrees and branches are removed after success, failure, timeout, and cancellation.
- Dependencies are never installed silently. `link-primary` links existing dependency directories only when lockfiles match the primary checkout. `approved-setup` runs only the explicit setup argv arrays approved in the one-shot prompt.
- The repository runs one proof at a time per repository path. Concurrent requests wait or return `blocked` with `worktree-failed`.
- Reports and tools redact common secret patterns, but redaction is best-effort and not a guarantee.
- Repository files are tracked as non-executable (`100644`). npm sets execute permission on the installed `stark-proof` command.

Security reports go through [SECURITY.md](SECURITY.md), not public issues. See also [docs/threat-model.md](docs/threat-model.md), [docs/hooks.md](docs/hooks.md), and [docs/compatibility-matrix.md](docs/compatibility-matrix.md).

## Documentation

- [Documentation site](https://starkexpo2k-cell.github.io/dsh-stark-solution/)
- [Getting started](docs/getting-started.md)
- [CLI reference](docs/cli.md)
- [DSH plugin](docs/dsh.md)
- [Adapters](docs/adapters.md)
- [Configuration](docs/config.md)
- [Report schema](docs/schema.md)
- [Reason codes](docs/reason-codes.md)
- [Threat model](docs/threat-model.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Compatibility matrix](docs/compatibility-matrix.md)
- [Development](docs/development.md)
- [简体中文](docs/zh-Hans/README.md)

## Contributing and community

Contributions are welcome: bug reports, documentation fixes, adapter requests, tests, and focused code changes.

Before you start, read [CONTRIBUTING.md](CONTRIBUTING.md). It describes:

- How to report bugs, request features, and request adapters.
- How to claim an issue and when to open an issue before a pull request.
- Branch, commit, pull request, testing, and review rules.
- The AI contribution policy and the secret-handling rules.
- What CI checks must pass before merge.

Quick version:

1. Search existing issues first. Use the issue forms for bug reports, feature requests, and adapter requests.
2. Open an issue and wait for assignment before starting a large change. Trivial documentation fixes can go straight to a pull request.
3. Fork the repository, branch from `main`, make one focused change, and add tests.
4. Use a single-line Conventional Commit subject, for example `fix: reject relative revision refs`.
5. Run `npm run check` and `npm run docs:build`, fill in the pull request template, and link the issue.
6. Keep files non-executable and never commit secrets, private logs, `lib/`, `coverage/`, reports, or archives.

All participants must follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). For help and support, see [SUPPORT.md](SUPPORT.md).

The maintainer and decision process are described in [GOVERNANCE.md](GOVERNANCE.md). Notable changes are listed in [CHANGELOG.md](CHANGELOG.md) and planned work in [ROADMAP.md](ROADMAP.md).

## Release status

Version 1.0.0 is the source release candidate. npm publishing, live provenance, and marketplace listings require external accounts or repository settings. They are tracked in [ROADMAP.md](ROADMAP.md). The documentation site is built from `docs/` and deployed by the [Pages workflow](.github/workflows/pages.yml).

## License

Apache-2.0. See [LICENSE](LICENSE).
