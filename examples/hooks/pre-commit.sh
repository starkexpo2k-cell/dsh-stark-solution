#!/bin/sh
# Pre-commit recipe: fail the commit unless the selected test is verified on the staged tree.
# Stage changes first, write a tree object, and prove it against the committed base.
set -eu

if [ -z "${STARK_PROOF_BASE:-}" ] || [ -z "${STARK_PROOF_TEST:-}" ]; then
  echo "stark-proof pre-commit: set STARK_PROOF_BASE and STARK_PROOF_TEST" >&2
  exit 0
fi

tree="$(git write-tree)"
candidate="$(git commit-tree "$tree" -p "$STARK_PROOF_BASE" -m 'stark-proof staged candidate')"
trap 'git update-ref -d refs/stark-proof/tmp 2>/dev/null || true' EXIT
git update-ref refs/stark-proof/tmp "$candidate"

if stark-proof prove --repo . --base "$STARK_PROOF_BASE" --candidate "$candidate" --test "$STARK_PROOF_TEST" >/dev/null; then
  git update-ref -d refs/stark-proof/tmp
  exit 0
fi
echo "stark-proof: staged change is not verified; commit blocked." >&2
exit 1
