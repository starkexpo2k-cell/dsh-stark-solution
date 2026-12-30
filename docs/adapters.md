# Adapters and profiles

StarkProof adapts a runner by producing an invocation plan and parsing a structured result. It never infers commands or runs a shell.

## Built-in adapters

| Adapter id | Profiles | Output source |
| --- | --- | --- |
| `node-test-reporter-v2` | `node-test` | Internal structured NDJSON reporter (`src/adapters/node-test-reporter.ts`) |
| `junit-xml-v1` | `pytest`, `vitest`, `jest`, `go-test` | JUnit XML written to a temporary file |

Default commands:

- `pytest`: `pytest -q --junitxml={REPORT_FILE} <files...>`
- `vitest`: `vitest run --reporter=junit --outputFile={REPORT_FILE} <files...>`
- `jest`: `jest --ci --reporters=default --reporters=jest-junit <files...>` with `JEST_JUNIT_OUTPUT_FILE={REPORT_FILE}`
- `go-test`: `gotestsum --junitfile {REPORT_FILE} -- <files...>` (package paths)

## JUnit classification

- `<failure>` with an assertion/expectation type or message → `failed` with `failureKind: assertion`; other failure types → `exception`. Timeout-style failures are flagged as exceptions.
- `<error>` or setup failures → `errored` and `setup-error` (inconclusive).
- `<skipped>` → `skipped`.
- Selected tests missing from the XML → `not-run`; if all are missing → blocked `no-tests-discovered`.
- Malformed or missing XML, exit-code disagreement, and in-run retry markers are classified fail-closed (`unclassified`, `runner-crash`, `exit-code-mismatch`, `in-run-retry`).

## Custom profiles

A profile is a JSON file passed with `--profile PATH` (or `profile` in config) or to the DSH tool:

```json
{
  "id": "my-pytest",
  "adapter": "junit-xml-v1",
  "executable": "python3",
  "argv": ["-m", "pytest", "-q", "--junitxml={REPORT_FILE}", "{FILES}"],
  "envPolicy": { "allowed": ["PATH", "HOME"], "set": { "PYTHONDONTWRITEBYTECODE": "1" } },
  "timeoutMs": 60000
}
```

Placeholders: `{REPORT_FILE}` is replaced in argv and in `envPolicy.set` values; `{FILES}` expands the selected files as one argv element. `argv` is always executed without a shell.

## Writing an adapter

Implement `RunnerAdapter` from `src/core/types.ts`:

- `id`, `version`, `runner` metadata, `builtInProfiles`
- `infrastructureFiles(selection)` — test configuration paths that must not differ between revisions
- `buildPlan(selection, profile, context)` — explicit executable and argv, plus environment allowlist
- `parse(raw, plan, selection)` — fail-closed classification into `RunResult`

Register the adapter in `src/adapters/index.ts`, add fixture coverage, and keep `node scripts/eval.mjs` at `false-verified=0`.

## Pass-to-pass context

`--also-run PATH[#ID]` adds selections that appear beside the qualifying fail-to-pass result. A pass-to-pass test alone never verifies, and a context test that regresses on candidate prevents `verified` with `candidate-regression`.
