# Development

## Runtime

The implementation targets Node.js 22 or newer and Git. The verification core uses Node's built-in modules; it does not install dependencies or invoke a shell command string.

Run the unit tests with:

```sh
npm test
```

## Boundaries

- `src/contract.mjs` validates immutable revisions and selected relative test paths, then owns the fail-closed verdict rule.
- Git worktree preparation, runner output parsing, proof orchestration, reports, CLI, and DSH integration are added in separate implementation stages.
- The DSH adapter must use its host's one-shot approval service before running repository tests.
- No PRD or private planning artifact belongs in this repository.

## Support policy

DSH is in developer preview and can introduce breaking changes. The plugin will declare a supported DSH engine range and must be smoke-tested against an actual DSH profile before release. A passing core test suite is not a DSH integration test.
