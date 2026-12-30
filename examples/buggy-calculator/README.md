# Buggy calculator demo

This small module has one regression: `add(2, 3)` returns `-1` instead of `5`.

Run the demo from the repository root:

```sh
# Copy the example into a temporary Git repository with two commits.
node scripts/demo.mjs
```

Or do it by hand in a scratch copy:

```sh
mkdir /tmp/stark-demo && cp -r examples/buggy-calculator/. /tmp/stark-demo
cd /tmp/stark-demo
git init -q && git add -A && git commit -qm "base: buggy add"
git rev-parse HEAD   # base commit

# Fix the bug, then commit.
sed -i 's/return a - b/return a + b/' src/calculator.mjs
git add -A && git commit -qm "candidate: fix add"
git rev-parse HEAD   # candidate commit

stark-proof prove --repo . --base <base-sha> --candidate <candidate-sha> \
  --test test/calculator.test.mjs#add returns the sum
```

Expected result: verdict `verified`, reason `fail-to-pass`.
