#!/usr/bin/env bash
# Brings an open refresh pull request up to date with master
# (TL-test-speed-2). The playouts and full-game refreshes each change their
# own seed list and both regenerate tests/generated/known-failures-by-area.json,
# so once one merges the other conflicts on that table. Run on the latest
# master, this carries <branch>'s change to its <list> over and regenerates
# the table, then lets scripts/open-refresh-pr.sh push it as the branch's
# one commit, with the pull request's own title and body.
#
#   scripts/follow-refresh-pr.sh <branch> <list>
#
# REGENERATE is the command that rewrites the table (default: the known
# failures test with UPDATE_KNOWN_FAILURES=1). Does nothing when <branch> has
# no open pull request. When master changed the list in a way the branch's
# change no longer applies to, it says so on the pull request and leaves it
# for the next run to refresh.
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "usage: $0 <branch> <list>" >&2
  exit 2
fi
branch=$1
list=$2
table=tests/generated/known-failures-by-area.json

number=$(gh pr list --head "$branch" --base master --state open --json number --jq '.[0].number // empty')
if [ -z "$number" ]; then
  echo "$branch has no open pull request: nothing to follow."
  exit 0
fi

git fetch --quiet origin "refs/heads/$branch"
# The branch's change to its list since it left master (none when its run
# changed only the table, which is regenerated below).
change=$(git diff "HEAD...FETCH_HEAD" -- "$list")
if [ -n "$change" ] && ! printf '%s\n' "$change" | git apply --3way --whitespace=nowarn; then
  git checkout --quiet HEAD -- "$list"
  gh pr comment "$number" --body "Master changed \`$list\` since this refresh, and its change no longer applies there: the next run refreshes the list from master. Close this pull request, or merge master into it and regenerate \`$table\` by hand."
  echo "$branch's change to $list does not apply to master: left as it is."
  exit 0
fi
git reset --quiet -- "$list"

# The check still fails on an entry with no area; the pull request shows it.
bash -c "${REGENERATE:-UPDATE_KNOWN_FAILURES=1 npx vitest run tests/known-failures/known-failures.test.ts}" || true
if git diff --quiet HEAD -- "$list" "$table"; then
  gh pr comment "$number" --body "Master now holds everything this refresh changed in \`$list\` and \`$table\`: close this pull request."
  echo "$branch changes nothing master lacks: said so on its pull request."
  exit 0
fi

dir=$(mktemp -d)
gh pr view "$number" --json title --jq .title > "$dir/title"
gh pr view "$number" --json body --jq .body > "$dir/body.md"
bash "$(dirname "$0")/open-refresh-pr.sh" "$branch" "$(cat "$dir/title")" "$dir/body.md" "$list" "$table"
