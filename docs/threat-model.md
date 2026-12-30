# Threat model

- **Worktrees are not a sandbox.** Selected test code runs with the user's operating-system permissions. Approval is the primary control, and the approval text states this every time.
- **No silent installs.** `link-primary` links existing dependency directories only after a lockfile match. `approved-setup` runs only explicit user-approved argv arrays.
- **Minimal environment.** Test child processes get an allowlist of environment variables plus `TZ=UTC` and declared profile values. Secrets in the parent environment are not passed to tests.
- **Output discipline.** Excerpts are capped at 2 KiB and redacted. Raw logs stay in the temporary StarkProof root and are deleted with it unless `--keep-logs` is set. Model-facing tool results exclude raw output because DSH session logs may be uploaded.
- **Path safety.** Test paths reject absolute paths, `..`, backslashes, NUL bytes, and symlinks. Worktree cleanup validates the temporary root before removal.
- **No network code.** The core has zero runtime dependencies and imports no network modules. Tests enforce this invariant.
- **Supply chain.** Releases are built from tags through GitHub Actions with provenance, SBOM, checksums, SHA-pinned actions, dependency review, and a harden-runner style least-privilege workflow set.
- **Reporting a vulnerability.** See `SECURITY.md`; use private vulnerability reporting with 90-day disclosure.
