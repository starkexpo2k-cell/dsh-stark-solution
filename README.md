# Stark Solution

[![CI](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/ci.yml/badge.svg)](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/ci.yml)
[![DSH](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/dsh.yml/badge.svg)](https://github.com/starkexpo2k-cell/dsh-stark-solution/actions/workflows/dsh.yml)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/starkexpo2k-cell/dsh-stark-solution/badge)](https://securityscorecards.dev/viewer/?uri=github.com/starkexpo2k-cell/dsh-stark-solution)
[![npm](https://img.shields.io/npm/v/dsh-stark-solution.svg)](https://www.npmjs.com/package/dsh-stark-solution)
[![Node.js](https://img.shields.io/node/v/dsh-stark-solution.svg)](package.json)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**StarkProof** is a local-first regression proof tool for coding agents and DeepSeek Harness (DSH). Given two immutable Git commits and explicitly selected tests, it runs the selected tests on both revisions in disposable detached worktrees and returns `verified` only when the test fails for an assertion (or exception) on base and passes on candidate.

No model API, hosted service, or runtime package dependency is used. The package is a DSH bundle (`dsh.bundle`) and also ships a standalone CLI and a typed core library.

![StarkProof runs a selected test on two commits and prints verdict verified with reason fail-to-pass.](docs/assets/demo.gif)

## 60-second quickstart

Requirements: Node.js `^24.22.3 || >=26.13.1`, Git, and DSH `>=0.4.0-rc.2 <0.5.0-0` for the plugin.

```sh
npx --yes -p dsh-stark-solution stark-proof prove \
  --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/regression.test.mjs#test-name
```

Or clone and run the bundled demo:

```sh
git clone https://github.com/starkexpo2k-cell/dsh-stark-solution
cd dsh-stark-solution
npm ci
npm run demo
```

## Verdicts

| Verdict | Exit code | Meaning |
| --- | --- | --- |
| `verified` | 0 | The selected test failed on base and passed on candidate, with no invalidating condition. |
| `not_verified` | 1 | Both sides ran, but that transition did not occur (pass/pass, fail/fail, regression, skipped, missing test, no production change). |
| `inconclusive` | 2 | Evidence is not safe to classify: setup/collection error, timeout, output limit, runner crash, exit-code mismatch, retry, flaky repeat, control divergence, order dependence. |
| `blocked` | 3 | The proof did not run: invalid input, approval rejected/cancelled/unavailable, cancellation, dependency missing, no tests discovered, worktree failure. |
| `error` | 4 | Internal error, including cleanup failure. A cleanup failure never returns a verdict. |

`verified` covers **only the selected tests**. It is not proof of whole-patch correctness.

## DSH plugin profile

```sh
dsh plugin --profile demo add dsh-stark-solution
# or from a packed tarball:
dsh plugin --profile demo add ./dsh-stark-solution-1.0.0.tgz
dsh --profile demo --dump-config
```

The dump must contain `# == dsh-stark-solution` with `id: stark-solution`. The plugin registers the `stark_proof` tool and requires DSH one-shot approval before any repository test code runs. Only approval outcome `allowed-once` proceeds; `rejected`, `cancelled`, and `unavailable` return structured `blocked` results with codes `approval-rejected`, `approval-cancelled`, and `approval-unavailable`.

## CLI

```sh
stark-proof prove --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/regression.test.mjs --test 'test/unit.test.mjs#handles empty input'
```

Useful options: `--format json|markdown|ctrf|junit|sarif`, `--out FILE`, `--out-dir DIR`, `--timeout-ms N`, `--repeats N`, `--strict-assertions`, `--keep-logs`, `--control-run`, `--isolation-check`, `--dependency-policy none|link-primary|approved-setup`, `--profile`, `--also-run`. Other commands: `stark-proof explain FILE`, `stark-proof schema --version 2`, `stark-proof adapters`, `stark-proof mutate`, `stark-proof mcp --allow-unattended`.

Exit codes: `0` verified, `1` not_verified, `2` inconclusive, `3` blocked, `4` error, `64` CLI usage error.

### Config precedence

CLI flags > `<repo>/.stark-solution/config.json` > `~/.config/stark-proof/config.json` > built-in defaults.

## Built-in adapters

| Adapter | Profiles | Output |
| --- | --- | --- |
| `node-test-reporter-v2` | `node-test` | Internal NDJSON reporter |
| `pytest-junit-v1` | `pytest` | JUnit XML, exit code 5 means no tests collected |
| `vitest-json-v1` | `vitest` | Vitest JSON reporter |
| `jest-json-v1` | `jest` | Jest JSON reporter |
| `go-test-json-v1` | `go-test` | `go test -json` stream |
| `junit-xml-v1` | custom profiles | Generic JUnit XML fallback |

See [docs/adapters.md](docs/adapters.md) for classification rules, the per-fixture directory layout, and how to add an adapter with `npm run new-adapter -- --name <runner>`.

## Safety and scope

- Worktrees isolate checkout state, not operating-system privileges or network access. Tests run as the current user. Use only repositories and tests you trust.
- The primary checkout is never modified; proof worktrees and branches are removed even on failure, timeout, or cancellation.
- Dependency installation is never implicit. `link-primary` links existing dependency directories only when lockfiles match the primary checkout; `approved-setup` runs only the explicit setup argv arrays approved in the one-shot prompt.
- The repository runs one proof at a time per repository path. Concurrent requests wait or return `blocked` with `worktree-failed`.
- See [SECURITY.md](SECURITY.md), [docs/threat-model.md](docs/threat-model.md), [docs/hooks.md](docs/hooks.md), and [docs/compatibility-matrix.md](docs/compatibility-matrix.md).

## Development

```sh
npm ci
npm run build
npm run check            # build, lint, format, typecheck, reason codes, tests, eval, pack
npm run coverage         # overall thresholds plus 100% branch gate on verdict.ts
npm run mutate:core      # Stryker mutation audit of verdict.ts, threshold 60%
npm run docs:build       # VitePress documentation site
npm run dsh:smoke
```

Local hooks are optional: `npx lefthook install` enables lint-staged and commitlint.

See [docs/development.md](docs/development.md), [PRD.md](PRD.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## Documentation

- [Getting started](docs/getting-started.md)
- [CLI reference](docs/cli.md)
- [DSH plugin](docs/dsh.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Reason codes](docs/reason-codes.md)
- [Compatibility matrix](docs/compatibility-matrix.md)

## Release status

Version 1.0.0 is the source release candidate. npm publishing, live provenance, marketplace listings, and GitHub organization settings require external accounts or repository settings and are tracked in [ROADMAP.md](ROADMAP.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
