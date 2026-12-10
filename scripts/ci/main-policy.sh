#!/usr/bin/env bash
# Run on a trusted administrator workstation after pr-required lands on main.
set -euo pipefail
repo=Proto-UI/Proto-UI
api="repos/$repo"
rule="$api/rulesets/13904505"
mode=${1:-plan}
case "$mode" in plan|apply|verify) ;; *) exit 2;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
read_policy() {
  gh api "$api" | jq '{allow_squash_merge,allow_merge_commit,allow_rebase_merge}' > "$tmp/repo"
  gh api "$rule" | jq '{name,target,enforcement,conditions,rules}' > "$tmp/rule"
}
read_policy
jq '.allow_squash_merge=true | .allow_merge_commit=false | .allow_rebase_merge=false' "$tmp/repo" > "$tmp/repo.next"
jq -e '
  select(.target=="branch" and .enforcement=="active" and .conditions.ref_name.include==["refs/heads/main"] and .conditions.ref_name.exclude==[]) |
  select(([.rules[]|select(.type=="pull_request")]|length)==1) |
  (.rules[]|select(.type=="pull_request").parameters) |= (.required_approving_review_count=0 | .allowed_merge_methods=["squash"]) |
  if any(.rules[];.type=="required_status_checks") then . else .rules += [{type:"required_status_checks",parameters:{strict_required_status_checks_policy:true,required_status_checks:[]}}] end |
  (.rules[]|select(.type=="required_status_checks").parameters.required_status_checks) |= (map(select(.context!="pr-required"))+[{context:"pr-required",integration_id:15368}])' "$tmp/rule" > "$tmp/rule.next"
for target in repo rule; do
  if ! diff -u "$tmp/$target" "$tmp/$target.next"; then
    if [[ $mode == verify ]]; then exit 1; fi
  fi
done
if [[ $mode != apply ]]; then exit 0; fi
# GitHub Actions must have emitted the gate on the exact current PR revision.
pr=${2:?supply the pull request that introduced the gate}
gh api "$api/pulls/$pr" --jq '.merged and .base.ref=="main"' | grep -qx true
head=$(gh api "$api/pulls/$pr" --jq '.head.sha')
gh api --paginate "$api/commits/$head/check-runs?check_name=pr-required&per_page=100" --jq '.check_runs[]|select(.app.id==15368 and .status=="completed")|[.id,.conclusion]|@tsv' | sort -nr | head -1 | cut -f2 | grep -qx success
gh api "$api/contents/.github/workflows/ci.yml?ref=main" --jq '.content' | base64 -d > "$tmp/ci.yml"
grep -qx '  pr-required:' "$tmp/ci.yml"
# Send only the edited rules field. GitHub retains omitted top-level fields,
# including administrator-only bypass actors. Re-read before mutation.
gh api "$rule" | jq '{name,target,enforcement,conditions,rules}' | cmp - "$tmp/rule"
jq '{rules}' "$tmp/rule.next" | gh api -X PUT "$rule" --input - --silent
gh api -X PATCH "$api" --input "$tmp/repo.next" --silent
bash "$0" verify
