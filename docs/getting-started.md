# Getting started

## Requirements

- Node.js `^24.22.3 || >=26.13.1`
- Git
- DSH `>=0.4.0-rc.2 <0.5.0-0` for the plugin

## 60-second quickstart

```sh
git clone https://github.com/starkexpo2k-cell/dsh-stark-solution
cd dsh-stark-solution
npm ci
npm run demo
```

Run the CLI on your own repository with two full commit SHAs:

```sh
npx --yes -p dsh-stark-solution stark-proof prove \
  --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/regression.test.mjs
```

## Install the DSH plugin

```sh
dsh plugin --profile demo add dsh-stark-solution
dsh --profile demo --dump-config
```

A tarball install also works:

```sh
npm pack
dsh plugin --profile demo add ./dsh-stark-solution-1.0.0.tgz
```

A pinned Git install runs the `prepare` build script and needs explicit `allowBuilds` permission in the profile's `pnpm-workspace.yaml`. See [DSH plugin](/dsh).

## Next steps

- [CLI reference](/cli)
- [Adapters](/adapters)
- [Configuration](/config)
- [Reason codes](/reason-codes)
