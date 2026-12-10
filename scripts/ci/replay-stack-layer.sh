#!/usr/bin/env bash
# Run in a disposable, clean, detached checkout at the recorded child tip.
set -euo pipefail
if [[ $# != 3 || -n $(git status --porcelain) ]] || git symbolic-ref -q HEAD >/dev/null; then
  echo 'usage: replay-stack-layer.sh OLD_PARENT OLD_CHILD NEW_BASE (clean detached checkout)' >&2
  exit 2
fi
parent=$(git rev-parse --verify --end-of-options "${1}^{commit}")
child=$(git rev-parse --verify --end-of-options "${2}^{commit}")
base=$(git rev-parse --verify --end-of-options "${3}^{commit}")
[[ $(git rev-parse HEAD) == "$child" ]]
git merge-base --is-ancestor "$parent" "$child"
[[ -z $(git rev-list --merges "$parent..$child") ]]
expected=$(git merge-tree --write-tree --merge-base="$parent" "$base" "$child")
git rebase --no-update-refs --onto "$base" "$parent"
[[ $(git rev-parse 'HEAD^{tree}') == "$expected" ]]
git range-diff "$parent..$child" "$base..HEAD"
