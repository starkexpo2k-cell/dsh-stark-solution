# Security Policy

## Supported versions

Security fixes are made on the latest released minor line.

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Security Advisories:

https://github.com/starkexpo2k-cell/dsh-stark-solution/security/advisories/new

Do not open a public issue for a vulnerability. Include affected versions, a minimal reproduction, and impact. Do not include live secrets or private repository contents.

## Scope

StarkProof runs selected tests in disposable Git worktrees as the current operating-system user. Worktrees isolate checkout state, not privileges or network access. Reports and tool results redact common secret patterns, but redaction is best-effort and must not be treated as a guarantee.

Report approval bypasses, path traversal in test selection, primary-checkout modification, worktree cleanup failures that still return `verified`, and secret redaction failures in reports.
