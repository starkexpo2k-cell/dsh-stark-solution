# Contributing

Read [CONTRIBUTING.md](../CONTRIBUTING.md) first. It defines the issue rules, issue claim protocol, pull request rules, commit format, review process, AI policy, and security rules.

## Quick checklist

1. Search existing issues.
2. Use the issue form for bugs, features, or adapter requests.
3. Open an issue and wait for assignment before a large change. Comment with your plan to claim an issue.
4. Fork the repository and branch from `main`.
5. Keep one logical change per pull request and link the issue.
6. Add tests and update docs and `CHANGELOG.md` for user-visible changes.
7. Use a single-line Conventional Commit title.
8. Keep tracked files at mode `100644`.
9. Run `npm run check` and `npm run docs:build`.
10. Fill in the pull request template and resolve all review conversations.

## Commands

```sh
npm ci
npm run check
npm run docs:build
npm run mutate:core
```

`npm run check` runs build, lint, format check, typecheck, reason-code check, coverage, the test suite, `node scripts/eval.mjs` (`false-verified=0`), and pack checks. `npm run mutate:core` runs the Stryker mutation audit of `lib/core/verdict.js`.

## Adding an adapter

```sh
npm run new-adapter -- --name my-runner
```

The command creates a starter adapter source file and a fixture directory. Implement `buildPlan` and `parse` from `src/core/types.ts`, register the adapter in `src/adapters/index.ts`, and add at least 17 fixture directories under `tests/fixtures/<runner>/`. See the [adapters guide](/adapters).

## Fixtures

Fixtures live in `tests/fixtures/<runner>/<name>/` with `generator.mjs`, `selection.json`, and `expected.json` (`{ "verdict": "...", "codes": [...], "never": ["verified"] }`). Run `node scripts/gen-fixtures.mjs` after editing the corpus definitions.
