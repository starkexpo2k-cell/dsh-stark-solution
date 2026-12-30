## Summary

Describe the problem and the change in one or two sentences. Link the issue with `Fixes #NNN` when applicable.

## Type of change

- [ ] Bug fix
- [ ] New feature or adapter
- [ ] Documentation
- [ ] Tests or fixtures
- [ ] Chore, CI, or build
- [ ] Breaking change (describe migration below)

## What changed

List the main code, documentation, and test changes.

## Verification

- [ ] `npm ci`
- [ ] `npm run check`
- [ ] `npm run docs:build`
- [ ] `npm run mutate:core` (when verdict or mutation behavior changes)

Describe any check you could not run and why.

## Rules checklist

- [ ] I read `CONTRIBUTING.md` and followed the Code of Conduct.
- [ ] The pull request is focused on one logical change and links its issue.
- [ ] Tests cover the changed behavior; bug fixes include a regression test.
- [ ] Documentation and `CHANGELOG.md` are updated for user-visible changes.
- [ ] Fail-closed behavior, reason codes, schema, path safety, redaction, and approval handling are not weakened.
- [ ] No secrets, private logs, `lib/`, `coverage/`, reports, build output, or archives are committed.
- [ ] No tracked file is executable (`git ls-files -s | grep 100755` prints nothing).
- [ ] Substantial AI assistance, if any, is disclosed here, and I understand and tested every line.

## Notes for reviewers

Mention design tradeoffs, open questions, or external checks that could not be run here (for example a live DSH profile or publishing).
