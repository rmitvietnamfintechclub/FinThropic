#!/usr/bin/env bash
# Fail when a file of the hold-out set is committed (PBI-012.5, #99).
#
# The 20 hold-out questions are run once, in W11, to give the final accuracy (PBI-012.2, #96).
# If they were in this public repository, anyone tuning the pipeline could see them and the final
# number would no longer be honest. Only their fingerprint, eval/holdout.sha256, may be committed.
#
# Checks the names of every file git tracks, not only under eval/: a copy in fixtures/, docs/ or
# web/ would leak the set just the same. Matches "holdout", "hold-out", "hold_out" and "hold out"
# in any letter case.
#
# Run from anywhere in the repository:  bash scripts/check-holdout.sh

set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

allowed="eval/holdout.sha256"
# This script's own name matches too, so it is allowed as well.
self="scripts/check-holdout.sh"

leaked="$(git ls-files | grep -i -E 'hold[-_ ]?out' | grep -v -x -F -e "$allowed" -e "$self" || true)"

if [ -n "$leaked" ]; then
  echo "::error::Hold-out files must stay outside the repository. Only $allowed may be committed."
  echo "Remove these files from the branch (and from its history if they were pushed):"
  printf '%s\n' "$leaked" | sed 's/^/  /'
  exit 1
fi

echo "OK: no hold-out file is committed (only $allowed is allowed)."
