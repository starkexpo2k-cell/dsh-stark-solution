# Hook examples

DSH hooks can remind an agent to call `stark_proof` before claiming a regression is fixed. Hooks never grant approval; the tool still asks for one-shot approval.

Example hook prompt snippet:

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
