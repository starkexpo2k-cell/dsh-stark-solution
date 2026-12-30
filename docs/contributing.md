# Contributing

See `CONTRIBUTING.md` in the repository for setup, commit convention, and the claim-an-issue protocol.

## Commands

```sh
npm ci
npm run build
npm run lint
npm run format:check
npm run typecheck
npm run coverage
node --test "tests/**/*.test.mjs"
node scripts/eval.mjs
npm run pack:check
npm run dsh:smoke
```

## Adding an adapter

```sh
npm run new-adapter -- --name my-runner
```

The command creates a starter adapter source file and a fixture directory. Implement `buildPlan` and `parse` from `src/core/types.ts`, register the adapter in `src/adapters/index.ts`, and add at least 17 fixture directories under `tests/fixtures/<runner>/`. See the [adapters guide](/adapters).

## Fixtures

Fixtures live in `tests/fixtures/<runner>/<name>/` with `generator.mjs`, `selection.json`, and `expected.json` (`{ "verdict": "...", "codes": [...], "never": ["verified"] }`). Run `node scripts/gen-fixtures.mjs` after editing the corpus definitions.
