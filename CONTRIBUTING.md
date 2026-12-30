# Contributing

Thanks for helping improve StarkProof.

1. Open an issue for bugs or behavior changes before large pull requests.
2. Fork the repository and create a topic branch.
3. Keep changes focused. Add tests for changed behavior. Do not weaken fail-closed checks.
4. Use Conventional Commit subjects in one line, for example `fix: reject relative revision refs`.
5. Run the checks:

```sh
npm ci
npm run check
npm run docs:build
npm run mutate:core
```

`npm run check` runs build, lint, format check, typecheck, reason-code check, coverage gates, the test suite, `node scripts/eval.mjs` (must report `false-verified=0`), and pack checks. `npm run mutate:core` runs the Stryker mutation audit of `lib/core/verdict.js`. `npm run format` applies Prettier; `npx lefthook install` enables the optional local hooks.

By contributing, you agree that your contributions are licensed under the Apache License 2.0 and that you follow the [Code of Conduct](CODE_OF_CONDUCT.md).

Do not include secrets, private test logs, or live approval tokens in issues, fixtures, or commits.
