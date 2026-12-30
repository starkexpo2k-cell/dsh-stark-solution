# DSH plugin

The package is a DSH bundle (`dsh.bundle`) and a Cordis plugin. The package root exports `name`, `inject`, and `apply`, with no default export.

```sh
dsh plugin --profile demo add dsh-stark-solution
dsh --profile demo --dump-config
dsh --profile demo --dump-config-schema > schema.json
```

## Install paths

1. **npm** (primary): `dsh plugin --profile <p> add dsh-stark-solution`
2. **Tarball**: `dsh plugin --profile <p> add ./dsh-stark-solution-1.0.0.tgz`
3. **GitHub (pinned)**: installs sources and runs `prepare`; the user must allow build scripts in the profile's `pnpm-workspace.yaml` (`allowBuilds: { dsh-stark-solution: true }`).

## Tool

The plugin registers `stark_proof` and requires one-shot user approval before running repository tests. Only `allowed-once` proceeds. `rejected`, `cancelled`, and `unavailable` return structured `blocked` results.

Arguments: `repoPath`, `baseCommit`, `candidateCommit`, `tests`, and optional `profile`, `dependencyPolicy`, `setupCommands`, `repeats`, `timeoutMs`, `strictAssertions`, `background`.

Reports are written to `~/.stark-solution/reports/<timestamp>-<verdict>.json`. Tool results never contain raw logs or excerpts.

## Compatibility

`engines.dsh` is `>=0.4.0-rc.2 <0.5.0-0`. `dsh.verified` lists the exact versions tested in CI: `0.4.0-rc.2` (blocking) and `0.4.1-alpha.1` (advisory). See the [compatibility matrix](/compatibility-matrix).

## Marketplace discovery

DSH ships no central third-party plugin index. A repository can be listed in any custom index you add, including ours at `https://starkexpo2k-cell.github.io/dsh-stark-solution/market/index.json`. Listing is not an audit.
