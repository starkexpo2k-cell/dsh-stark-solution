#!/bin/sh
# Generic agent Stop hook: run StarkProof on the last commit against its parent.
# Exit 0 to allow, exit 2 to block when the proof is not verified.
set -eu

if [ -z "${STARK_PROOF_BASE:-}" ] || [ -z "${STARK_PROOF_TEST:-}" ]; then
  echo "stark-proof hook: set STARK_PROOF_BASE and STARK_PROOF_TEST" >&2
  exit 0
fi

candidate="$(git rev-parse HEAD)"
report="${TMPDIR:-/tmp}/stark-proof-stop-$$.json"

set +e
stark-proof prove --repo . --base "$STARK_PROOF_BASE" --candidate "$candidate" \
  --test "$STARK_PROOF_TEST" --out "$report" >/dev/null
status=$?
set -e
trap 'rm -f "$report"' EXIT

if [ "$status" -eq 0 ]; then
  exit 0
fi
echo "stark-proof: verdict is not verified; inspect $report or rerun with --format markdown." >&2
exit 2
