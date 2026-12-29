# Stark Solution

**StarkProof** is a local regression-verification tool for DeepSeek Harness (DSH). Given two immutable Git commits and explicitly selected Node.js tests, it runs the same tests against each revision in separate detached worktrees. It reports `verified` only when the tests fail with assertion failures on the base commit and pass on the candidate commit.

The implementation uses Node.js built-ins and Git; it requires no model API, hosted service, or runtime package dependencies. The repository is a DSH bundle and can be installed from GitHub into a DSH profile.

## What it does

1. Validates full commit hashes, relative test paths, and execution limits.
2. Prepares temporary detached worktrees without changing the source checkout.
3. Runs only the selected Node.js test files with bounded time and output.
4. Classifies both TAP results conservatively and returns a versioned JSON report (or Markdown from the CLI).
5. Removes its worktrees. Cleanup failure prevents a verdict from being returned.

| Verdict | Meaning |
| --- | --- |
| `verified` | Selected tests had assertion failures on the base and passed on the candidate. |
| `not_verified` | Both runs were comparable, but that exact transition did not occur. |
| `inconclusive` | Tests were not discovered, timed out, were cancelled, or their output could not be classified safely. |

This is a test-result comparison, not a proof of program correctness. It supports the built-in Node.js test runner only; it does not install project dependencies or infer test commands.

## Requirements

- Node.js 22 or newer
- Git
- For the DSH plugin: DSH `>=0.4.0-rc.2 <0.5.0`

## Install in a DSH profile

With the DSH CLI installed, add the public Git repository to a profile:

```sh
dsh plugin --profile demo add github:starkexpo2k-cell/dsh-stark-solution
dsh --profile demo --dump-config
dsh --profile demo
```

For reproducible installs, pin the Git dependency to a reviewed full commit SHA (or a published release tag):

```sh
dsh plugin --profile demo add 'github:starkexpo2k-cell/dsh-stark-solution#<full-commit-sha>'
```

The profile dump should include the `stark-solution` bundle layer. In an active DSH agent turn, call the `stark_proof` tool with `repoPath`, `baseCommit`, `candidateCommit`, and one or more `testFiles`. DSH asks for one-shot approval before repository test code runs; approval text identifies the repository, commits, selected paths, and execution risk. Only `allowed-once` proceeds.

## Use the standalone CLI

The CLI can also be run without DSH:

```sh
node bin/stark-proof.mjs \
  --repo . \
  --base <full-base-commit-sha> \
  --candidate <full-candidate-commit-sha> \
  --test test/regression.test.mjs
```

Repeat `--test` to select multiple files. JSON is the default output; pass `--format markdown` for a compact summary. Exit codes: `0` verified, `1` not verified, `2` inconclusive, and `3` for invalid input or an execution/setup/cleanup error. CLI use is an explicit local command and does not request DSH approval.

## DSH plugin-market availability

The package declares `dsh.bundle`, a DSH engine range, and public repository metadata, which are the inputs the DSH reference market-index generator needs to discover this Git-hosted bundle. DSH's **Discover** feature is an experimental custom-index client: DSH ships no plugin index source, and adding a bundle to this repository does not automatically publish it to a central catalog or guarantee acceptance by an index maintainer.

To list the Git repository in an index you control:

1. In a DSH source checkout, put `https://github.com/starkexpo2k-cell/dsh-stark-solution` on its own line in `plugins.txt`.
2. Run the official generator:

   ```sh
   pnpm --filter @deepseek-ai/dsh-plugin-market-generator start \
     --input plugins.txt --output site/index.json --title "Stark Solution plugins"
   ```
3. Host `site/index.json` and any generated `site/icons/` files over HTTPS.
4. In DSH, enable **Custom plugin indexes**, open **Discover**, and add the HTTPS URL for `index.json`.

The generator lists Git bundles from the default branch and release tags. For a curated community index, submit the repository through that index's documented review process; listing is controlled by its maintainers. See the [DSH bundle publishing guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md), [plugin-market guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md), and [reference generator documentation](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/plugin-market-generator/README.md).

## Safety and scope

Git worktrees isolate checked-out revisions, **not** operating-system privileges or network access. Selected tests execute as the current user and can read, write, or run anything that account can. Use only repositories and tests you trust. Time and combined output are bounded; no sandbox is claimed.

StarkProof currently verifies Node TAP outcomes only. It does not install dependencies, run arbitrary project scripts, infer base/candidate revisions, mutate commits, or contact hosted services. The DSH plugin uses host one-shot approval; the standalone CLI is intentionally operator-invoked.

## Development

```sh
npm test
node bin/stark-proof.mjs --help
npm pack --dry-run
```

The test suite includes an end-to-end CLI run that creates two Git commits, evaluates the selected test on both worktrees, and checks the resulting report. A DSH CLI/profile smoke test requires an installed compatible DSH runtime; unit tests exercise the Cordis plugin contract and approval behavior without that external host.

See [docs/development.md](docs/development.md) for implementation boundaries. The project retains its Apache-2.0 license.