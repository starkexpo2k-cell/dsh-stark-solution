# Market metadata

`plugins.txt` lists the public repository for the DSH plugin market generator. `index.json` is the checked-in output for this repository's own custom index, with icons under `icons/`.

To regenerate with the official generator from a DSH source checkout:

```sh
pnpm --filter @deepseek-ai/dsh-plugin-market-generator start \
  --input market/plugins.txt --output site/index.json --title "Stark Solution plugins"
```

Public listing in third-party or upstream indexes is controlled by their maintainers and is not implied by these files.
