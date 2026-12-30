# Hook examples

DSH hooks can remind an agent to call `stark_proof` before claiming a regression is fixed. Hooks never grant approval; the tool still asks for one-shot approval.

Example DSH hook prompt snippet:

```yaml
hooks:
  - event: beforeAssistantReply
    prompt: |
      If you claim a bug is fixed, call stark_proof with the full base and candidate commit SHAs
      and the exact regression test you selected. Do not claim verified unless the tool result
      verdict is "verified". Always repeat that only the selected tests are covered.
```

Example policy for unattended MCP use (only outside an interactive DSH turn):

```sh
stark-proof mcp --allow-unattended
```

Without `--allow-unattended` the MCP command exits with a usage error. The CLI and MCP server are operator-invoked; they do not request DSH approval. Worktrees are not a security sandbox.

## Agent hook scripts

Ready-to-adapt scripts live in `examples/hooks/`:

- `examples/hooks/stop-hook.mjs` — reads a JSON hook event from stdin (for example Claude Code `Stop`), runs `stark-proof prove`, and prints `{ "decision": "allow" }` or `{ "decision": "block", "reason": "..." }`. Configure with `STARK_PROOF_BASE` and `STARK_PROOF_TEST`.
- `examples/hooks/stop-hook.sh` — generic shell Stop hook; exits `2` to block when the verdict is not `verified`.
- `examples/hooks/pre-commit.sh` — Git pre-commit recipe: writes a tree object for the staged index, creates a temporary commit on top of `STARK_PROOF_BASE`, proves it, and blocks the commit unless verified.

Hook scripts call the CLI, so they do not request DSH approval. Approval remains mandatory inside DSH tool calls. Examples are scripts to review and adapt, not an installed hook framework.

## Git alias recipe

```sh
git config --global alias.stark '!f() { base=${1:-HEAD~1}; shift || true; stark-proof prove --repo . --base "$(git rev-parse "$base")" --candidate "$(git rev-parse HEAD)" "$@"; }; f'
git stark HEAD~1 --test test/regression.test.mjs#name
```

## Husky recipe

```sh
npm install -D husky
npx husky init
cat > .husky/pre-commit <<'EOF'
#!/bin/sh
STARK_PROOF_BASE=${STARK_PROOF_BASE:-$(git rev-parse HEAD)} STARK_PROOF_TEST=${STARK_PROOF_TEST:-test/regression.test.mjs} examples/hooks/pre-commit.sh
EOF
```

CI also runs `gitleaks` through `.github/workflows/secrets.yml`; local use is optional with `npx lefthook install`.
