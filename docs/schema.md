# Report schema

Reports follow schema v2, described by `schema/stark-proof-v2.json` (JSON Schema Draft 2020-12). The schema is frozen: `schema/stark-proof-v2.freeze.json` records its SHA-256 hash. Any change requires schema version 3. Additive changes need a new minor schema version; breaking changes need a new major schema version.

The published URL is `https://starkexpo2k-cell.github.io/dsh-stark-solution/schema/stark-proof-v2.json`.

Print the schema locally:

```sh
stark-proof schema --version 2
```

## Top-level fields

`$schema`, `schemaVersion`, `tool`, `createdAt`, `verdict`, `reasons`, `warnings`, `repository`, `revisions`, `change`, `selection`, `testOverlay`, `commandProfile`, `dependencyPolicy`, `runs`, `tests`, `determinism`, `environment`, `mutation`, `cleanup`.

## Formats

- JSON (default): the schema-validated report.
- Markdown: verdict, reasons with fix hints, transition table, overlay table, environment, runs, cleanup.
- CTRF: common test report format summary.
- JUnit XML: CI test panels.
- SARIF 2.1.0: code scanning export.

The format list is validated by `--format json|markdown|ctrf|junit|sarif`.
