# Stark Solution

**StarkProof** is a local-first regression proof tool for coding agents and DeepSeek Harness (DSH). Given two immutable Git commits and explicitly selected tests, it runs the selected tests on both revisions in disposable detached worktrees and returns `verified` only when the test fails for an assertion (or exception) on base and passes on candidate.

No model API, hosted service, or runtime package dependency is used. The package is a DSH bundle (`dsh.bundle`) and also ships a standalone CLI and a typed core library.

## Verdicts

| Verdict | Exit code | Meaning |
| --- | --- | --- |
| `verified` | 0 | The selected test failed on base and passed on candidate, with no invalidating condition. |
| `not_verified` | 1 | Both sides ran, but that transition did not occur (pass/pass, fail/fail, regression, skipped, missing test, no production change). |
| `inconclusive` | 2 | Evidence is not safe to classify: setup/collection error, timeout, output limit, runner crash, exit-code mismatch, retry, flaky repeat, control divergence, order dependence. |
| `blocked` | 3 | The proof did not run: invalid input, approval rejected/cancelled/unavailable, cancellation, dependency missing, no tests discovered, worktree failure. |
| `error` | 4 | Internal error, including cleanup failure. A cleanup failure never returns a verdict. |

`verified` covers **only the selected tests**. It is not proof of whole-patch correctness.

## Install

Requirements: Node.js `^24.22.3 || >=26.13.1`, Git, and DSH `>=0.4.0-rc.2 <0.5.0-0` for the plugin.

```sh
npm install -g .            # or npm install -g dsh-stark-solution once published
stark-proof --help
```

### DSH plugin profile

```sh
dsh plugin --profile demo add github:starkexpo2k-cell/dsh-stark-solution
# or from a packed tarball:
dsh plugin --profile demo add ./dsh-stark-solution-0.2.0-rc.1.tgz
dsh --profile demo --dump-config
```

The dump must contain `# == dsh-stark-solution` with `id: stark-solution`. The plugin registers the `stark_proof` tool and requires DSH one-shot approval before any repository test code runs. Only approval outcome `allowed-once` proceeds; `rejected`, `cancelled`, and `unavailable` return structured `blocked` results with codes `approval-rejected`, `approval-cancelled`, and `approval-unavailable`.

### CLI

```sh
stark-proof prove --repo . --base <base-sha> --candidate <candidate-sha> \\
  --test test/regression.test.mjs --test 'test/unit.test.mjs#handles empty input'
```

Useful options: `--format json|markdown|ctrf|junit`, `--out FILE`, `--out-dir DIR`, `--timeout-ms N`, `--repeats N`, `--strict-assertions`, `--keep-logs`, `--control-run`, `--isolation-check`, `--dependency-policy none|link-primary|approved-setup`, `--profile`. Other commands: `stark-proof explain FILE`, `stark-proof schema --version 2`, `stark-proof adapters`.

Exit codes: `0` verified, `1` not_verified, `2` inconclusive, `3` blocked, `4` error, `64` CLI usage error. Extra commands: `stark-proof mutate` (test-strength audit, never changes the P0 verdict), `stark-proof mcp --allow-unattended` (stdio MCP server), and `--format sarif` (SARIF 2.1.0 export).

### Config precedence

CLI flags > `<repo>/.stark-solution/config.json` > `~/.config/stark-proof/config.json` > built-in defaults.

## DSH tool

`stark_proof` parameters: `repoPath`, `baseCommit`, `candidateCommit`, `tests` (`{ file, id? }[]`), optional `profile`, `dependencyPolicy`, `setupCommands`, `repeats` (1–5), `timeoutMs` (1000–600000), `strictAssertions`, `background`. Results are structured JSON; when `background` is true and the host provides a jobs service, the tool returns `{ kind: 'background', jobId }` and the job result contains the same tool result.

Reports are written to `~/.stark-solution/reports/<timestamp>-<verdict>.json`; the tool result never includes raw logs or excerpts.

## Safety and scope

- Worktrees isolate checkout state, not operating-system privileges or network access. Tests run as the current user. Use only repositories and tests you trust.
- The primary checkout is never modified; proof worktrees and branches are removed even on failure, timeout, or cancellation.
- Dependency installation is never implicit. `link-primary` links existing dependency directories only when lockfiles match the primary checkout; `approved-setup` runs only the explicit setup argv arrays approved in the one-shot prompt.
- Built-in adapters: `node-test-reporter-v2` (`node-test`) and `junit-xml-v1` (`pytest`, `vitest`, `jest`, `go-test`). Use `--profile PATH` for custom commands and `--also-run` for pass-to-pass context selections. See [docs/adapters.md](docs/adapters.md), [ROADMAP.md](ROADMAP.md), and [CHANGELOG.md](CHANGELOG.md).

## Development

```sh
npm run build
npm run typecheck
node --test "tests/**/*.test.mjs"
node scripts/eval.mjs        # F01-F28 fixture corpus; gate: false-verified = 0
npm run pack:check
npm run dsh:smoke
```

See [docs/development.md](docs/development.md), [PRD.md](PRD.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Apache-2.0. See [LICENSE](LICENSE).
