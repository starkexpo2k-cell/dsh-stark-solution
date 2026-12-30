# Market metadata

`plugins.txt` lists the public repository for the DSH plugin market generator. `index.json` is the checked-in output for this repository's own custom index in format 1, with icons under `icons/`. `tests/market.test.mjs` validates `index.json` with `parseMarketIndex` from `@deepseek-ai/dsh-plugin-market-index` against the GitHub Pages index URL.

To regenerate with the official generator from a DSH source checkout:

```sh
pnpm --filter @deepseek-ai/dsh-plugin-market-generator start \
  --input market/plugins.txt --output site/index.json --title "Stark Solution plugins"
```

Public listing in third-party or upstream indexes is controlled by their maintainers and is not implied by these files.
