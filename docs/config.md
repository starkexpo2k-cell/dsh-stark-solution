# Configuration

StarkProof reads optional JSON config files. Precedence is:

1. CLI flags / DSH tool arguments
2. `<repo>/.stark-solution/config.json`
3. `~/.config/stark-proof/config.json`
4. Built-in defaults

Both files are optional. Unknown keys, wrong types, and invalid values are rejected before any test runs.

## Supported keys

| Key | Type | Meaning |
| --- | --- | --- |
| `profile` | string | Built-in profile id (`node-test`, `pytest`, `vitest`, `jest`, `go-test`) or path to a profile JSON file. |
| `dependencyPolicy` | `none` \| `link-primary` \| `approved-setup` | How dependencies reach the disposable worktrees. |
| `timeoutMs` | integer | Per-run timeout, 1000-600000 ms. |
| `repeats` | integer | Repeat each side 1-5 times. |
| `strictAssertions` | boolean | Require base failures to be assertion failures, not other exceptions. |
| `keepLogs` | boolean | Keep raw runner logs and record their path in the report. The report never embeds raw logs. |
| `format` | `json` \| `markdown` \| `ctrf` \| `junit` \| `sarif` | CLI output format (CLI only; default `json`). |
| `outDir` | string | Directory for timestamped report files. |

## Example repository config

```json
{
  "strictAssertions": true,
  "timeoutMs": 30000,
  "repeats": 2,
  "format": "markdown"
}
```

## Environment policy

Child test processes receive an allowlist of environment variables (`PATH`, `SystemRoot`, `WINDIR`, `TEMP`, `TMP`, `LANG`, `LC_ALL`) plus `TZ=UTC` and any values declared in a profile `envPolicy.set`. Secrets in the parent environment are not passed to tests.

## Profile files

```json
{
  "id": "my-node-tests",
  "adapter": "node-test-reporter-v2",
  "executable": "node",
  "argv": ["--test"],
  "envPolicy": { "set": { "NODE_ENV": "test" } },
  "timeoutMs": 60000
}
```

Profiles cannot contain shell command strings; `argv` is always passed without a shell.
