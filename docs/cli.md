# CLI reference

`stark-proof` runs selected regression tests on two immutable Git commits and prints a report.

## Commands

| Command | Purpose |
| --- | --- |
| `stark-proof prove` | Run a proof on two commits. |
| `stark-proof explain FILE` | Render Markdown from a saved JSON report. |
| `stark-proof schema --version 2` | Print the report JSON Schema. |
| `stark-proof adapters` | List adapters, built-in profiles, and validated runner ranges. |
| `stark-proof mutate` | Audit test strength with mutation operators. Never changes the P0 verdict. |
| `stark-proof mcp --allow-unattended` | Start the stdio MCP server. The flag is required. |

## prove options

- `--repo PATH`
- `--base FULL_HASH`
- `--candidate FULL_HASH`
- `--test PATH[#ID]` (repeatable)
- `--also-run PATH[#ID]` (pass-to-pass context selections)
- `--profile ID|FILE`
- `--dependency-policy none|link-primary|approved-setup`
- `--repeats 1-5`
- `--timeout-ms MILLISECONDS`
- `--strict-assertions`
- `--control-run`
- `--isolation-check`
- `--keep-logs`
- `--out FILE`
- `--out-dir DIR`
- `--format json|markdown|ctrf|junit|sarif`

## Exit codes

`0 verified`, `1 not_verified`, `2 inconclusive`, `3 blocked`, `4 error`, `64 usage error`.

Usage errors produce no report. Reports cover only the selected tests on the two listed commits.
