# Stark Solution

Stark Solution is a local-first verification plugin for DeepSeek Harness. Its first capability, **StarkProof**, checks whether a selected regression test fails on a base revision and passes on a candidate revision.

The core uses Node.js and Git only; the DSH integration is an optional host plugin. No model API, hosted service, or runtime dependency is required.

## Development

Requirements: Node.js 22 or newer and Git.

```sh
npm test
```

Run StarkProof locally with two full commit hashes and an explicit Node.js test file:

```sh
node bin/stark-proof.mjs --repo . --base <base-commit> --candidate <candidate-commit> --test test/regression.test.mjs
```

The CLI emits a versioned JSON report by default; add `--format markdown` for a concise summary. The DSH tool requires one-shot approval before running the selected tests. Test code runs with the current operating-system account's permissions; Git worktrees are not a security sandbox.

See [docs/development.md](docs/development.md) for the architecture and implementation plan. The project keeps its original Apache-2.0 license.