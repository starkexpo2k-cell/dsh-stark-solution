# Development

## Runtime

The implementation targets Node.js 22 or newer and Git. The verification core uses Node's built-in modules; it does not install dependencies or invoke a shell command string.

Run the unit tests with:

```sh
npm test
```

The standalone CLI accepts one repository, two full commit hashes, and one or more explicit test paths:

```sh
node bin/stark-proof.mjs --repo . --base <base-hash> --candidate <candidate-hash> --test test/regression.test.mjs
```

It emits JSON by default; `--format markdown` emits a compact summary. Exit codes are `0` for `verified`, `1` for `not_verified`, `2` for `inconclusive`, and `3` for blocked/error conditions.

## Boundaries

- `src/contract.mjs` validates immutable revisions and selected relative test paths, then owns the fail-closed verdict rule.
- `src/process.mjs` runs explicit argv without a shell and bounds time/output.
- `src/worktrees.mjs` resolves full commit hashes and creates isolated temporary worktrees with explicit cleanup.
- `src/node-runner.mjs` runs explicitly selected Node tests with a small environment allowlist and fail-closed TAP classification.
- `src/proof.mjs` runs the selected test set on both detached revisions, classifies the comparison, and refuses to return a verdict if cleanup fails.
- `src/report.mjs` renders versioned JSON evidence or a concise Markdown summary; `bin/stark-proof.mjs` exposes the explicit local CLI.
- `src/plugin.mjs` registers the DSH tool and requires one-shot approval before it starts a proof.
- The package root exports the Cordis plugin contract (`name`, `inject`, `apply`); the DSH bundle manifest and patch load that module.
- Test execution uses the current operating-system account; Git worktrees are not a security sandbox. Run only on repositories and test code you trust.
- The DSH package bundle is declared by `dsh.bundle` and `cordis.patch.yml`.
- No PRD or private planning artifact belongs in this repository.

## Support policy

DSH is in developer preview and can introduce breaking changes. The package declares a supported DSH engine range; it still needs a smoke test against an actual DSH profile before release. A passing core test suite is not a DSH integration test.
