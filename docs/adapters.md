# Adapters and profiles

StarkProof adapts a runner by producing an invocation plan and parsing structured output. It never infers commands or runs a shell.

## Built-in adapters

| Adapter id | Profiles | Output source |
| --- | --- | --- |
| `node-test-reporter-v2` | `node-test` | Internal structured NDJSON reporter (`src/adapters/node-test-reporter.ts`) |
| `pytest-junit-v1` | `pytest` | JUnit XML written to a temporary file; exit code 5 = no tests collected |
| `vitest-json-v1` | `vitest` | Vitest JSON reporter (`--reporter=json --outputFile`) |
| `jest-json-v1` | `jest` | Jest JSON reporter (`--json --outputFile`) |
| `go-test-json-v1` | `go-test` | `go test -json` event stream |
| `junit-xml-v1` | custom profiles only | Generic JUnit XML fallback |

Default commands:

- `pytest`: `pytest -q --junitxml={REPORT_FILE} <files...>`; exit code `5` with no per-test results classifies as `blocked` / `no-tests-discovered`.
- `vitest`: `vitest run --reporter=json --outputFile={REPORT_FILE} <files...>`
- `jest`: `jest --ci --json --outputFile={REPORT_FILE} <files...>`
- `go-test`: `go test -json <packages...>`; JSON events are parsed as a stream, and build/setup output becomes `setup-error`.

## Classification rules

- Assertion failures → `failed` with `failureKind: assertion`; other failures → `exception`. Timeout-style failures are exceptions.
- Setup errors, collection errors, and runner crashes are `errored` and inconclusive.
- `<skipped>` / skipped JSON status → `skipped`.
- Selected tests missing from results → `not-run`; if all are missing → `blocked` / `no-tests-discovered`.
- Malformed or missing report files, exit-code disagreement, and in-run retry markers are classified fail-closed (`unclassified`, `runner-crash`, `exit-code-mismatch`, `in-run-retry`). A malformed report can never produce `verified`.
- When every selected test is `not-run` and no blocking condition exists, the proof widens to side file-level execution and records `selection.provenance = "widened"`.

## Fixture layout

Each adapter fixture lives in its own directory:

```text
tests/fixtures/<runner>/<Fxx-slug>/
  generator.mjs   # runs the fixture and returns the StarkProof report
  selection.json  # tests passed to the CLI
  expected.json   # { "verdict": "...", "codes": [...], "never": ["verified"] }
```

`node-test` has 28 directories (F01–F28). `pytest`, `vitest`, `jest`, and `go-test` each have 18 directories (F01–F18) driven through a fake runner binary so they run on every platform without the real tools. Regenerate all fixtures with `node scripts/gen-fixtures.mjs`. `node scripts/eval.mjs` enforces `false-verified = 0` over the node-test corpus.

## Custom profiles

A profile is a JSON file passed with `--profile PATH` (or `profile` in config) or to the DSH tool:

```json
{
  "id": "my-pytest",
  "adapter": "pytest-junit-v1",
  "executable": "python3",
  "argv": ["-m", "pytest", "-q", "--junitxml={REPORT_FILE}", "{FILES}"],
  "envPolicy": { "allowed": ["PATH", "HOME"], "set": { "PYTHONDONTWRITEBYTECODE": "1" } },
  "timeoutMs": 60000
}
```

Placeholders: `{REPORT_FILE}` is replaced in argv and in `envPolicy.set` values; `{FILES}` expands the selected files as one argv element. `argv` is always executed without a shell.

## Writing an adapter

```sh
npm run new-adapter -- --name my-runner
```

The script copies `templates/adapter/` into `src/adapters/<name>.ts` and a first fixture directory under `tests/fixtures/<name>/`. Then:

- Implement `RunnerAdapter` from `src/core/types.ts`: `id`, `version`, `runner` metadata, `builtInProfiles`, `infrastructureFiles`, `buildPlan`, `parse`.
- Keep `parse` fail-closed; malformed output must become `unclassified`, never `verified`.
- Register the adapter in `src/adapters/index.ts`.
- Add at least 17 fixture directories under `tests/fixtures/<name>/` and run `node --test tests/adapters-fixtures.test.mjs`.

## Pass-to-pass context

`--also-run PATH[#ID]` adds selections that appear beside the qualifying fail-to-pass result. A pass-to-pass test alone never verifies, and a context test that regresses on candidate prevents `verified` with `candidate-regression`.
