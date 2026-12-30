# Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `blocked` / `invalid-input` | Bad path, SHA, or option. | Pass full 40- or 64-character SHAs and 1-20 safe relative POSIX test paths. |
| `blocked` / `dependency-missing` | Tests import packages absent from the worktrees. | Use `--dependency-policy link-primary` with matching lockfiles, or `approved-setup` with explicit argv arrays. |
| `blocked` / `worktree-failed` | Git cannot create worktrees, or another run holds the repository lock. | Check the repository and temp directory. Wait for the other run to finish. |
| `blocked` / `git-write-denied` | Git admin-directory writes are denied by sandbox policy. | Allow Git metadata writes or run outside the restricted sandbox. |
| `inconclusive` / `base-setup-error` | A hook or shared setup failed on base. | Fix or isolate the hook; hook failures never prove the test body caught the bug. |
| `inconclusive` / `base-collection-error` | The test file cannot load on base. | Check imports, syntax, and dependency policy. |
| `inconclusive` / `timeout` | The run exceeded `timeoutMs`. | Raise `timeoutMs` or select a narrower test ID with `--test file#id`. |
| `inconclusive` / `output-limit` | Output exceeded 1 MiB. | Reduce verbose logging or run a narrower selection. |
| `inconclusive` / `flaky` | Repeated runs differed. | Stabilise the test or investigate ordering and randomness. |
| `not_verified` / `no-production-change` | Only test files changed. | Include the production fix. |
| `not_verified` / `candidate-still-fails` | The test still fails on candidate. | Fix the failure in the candidate commit. |
| `inconclusive` / `non-assertion-failure` | `--strict-assertions` is enabled and base threw a non-assertion exception. | Use an explicit assertion or disable strict assertions. |
| `error` / `cleanup-failed` | Temp worktrees could not be removed. | Check permissions and run `git worktree prune`. |

See the full [reason-code handbook](/reason-codes).
