#!/usr/bin/env bash
# Opens, or updates, the pull request a scheduled playouts run proposes its
# refreshed known list in (TL-playout-list). The playouts and full-game
# playouts workflows run it after `--write-weekly` or `--write-known`.
#
#   scripts/open-refresh-pr.sh <branch> <title> <body-file> <file>...
#
# Does nothing when the files did not change. Otherwise it commits them to
# <branch> (on the checked-out commit, force-pushed, so the branch always
# holds one commit: on the commit the games played, or on master when
# scripts/follow-refresh-pr.sh brings it up to date), and opens a pull request to master,
# or edits the one already open from <branch>. It leaves a branch a person
# has pushed to (to tag entries) and comments on its pull request instead.
#
# With REFRESH_BY_APP=true, GH_TOKEN is the refresh GitHub App's and the
# checkout pushes with it: the pull request starts its own `test` and
# `pr-body` checks (pr-body.yml skips a bot's), and the script stops there.
# A pull request a workflow opens with its own token starts no workflow of
# its own (GitHub's rule against runs that start runs), so the PR would never
# get the required `test` and `pr-body` checks. Without the App it dispatches
# CI on the branch, which reports `test` on the branch's head, and records
# `pr-body` as skipped there, as pr-body.yml does for every PR a bot opens.
#
# Needs GH_TOKEN with contents and pull-requests write (and, without the App,
# actions and checks write and the repository setting that lets GitHub
# Actions create pull requests).
set -euo pipefail

if [ $# -lt 4 ]; then
  echo "usage: $0 <branch> <title> <body-file> <file>..." >&2
  exit 2
fi
branch=$1
title=$2
body=$3
shift 3

if git diff --quiet -- "$@"; then
  echo "The known list did not change: no pull request."
  exit 0
fi

bot_email="41898282+github-actions[bot]@users.noreply.github.com"
# A person who tagged entries on the open pull request keeps their commits:
# say so there, and leave the branch for them to merge first. No `grep -q`: it
# stops reading at the first match, which can kill git log, and pipefail then
# turns the match into a no.
if git fetch --quiet origin "refs/heads/$branch" 2>/dev/null &&
  git log --format=%ae HEAD..FETCH_HEAD | grep -vFx "$bot_email" >/dev/null; then
  gh pr comment "$branch" --body "This run's refresh was not pushed: a person has commits on \`$branch\`. Merge this pull request; the next run refreshes the list from master."
  echo "$branch has a person's commits: left as it is."
  exit 0
fi

git checkout -B "$branch"
git add -- "$@"
git -c user.name="github-actions[bot]" -c user.email="$bot_email" \
  commit --quiet -m "$title"
git push --force origin "HEAD:refs/heads/$branch"
sha=$(git rev-parse HEAD)

number=$(gh pr list --head "$branch" --base master --state open --json number --jq '.[0].number // empty')
if [ -n "$number" ]; then
  gh pr edit "$number" --title "$title" --body-file "$body"
else
  gh pr create --base master --head "$branch" --title "$title" --body-file "$body"
  number=$(gh pr list --head "$branch" --base master --state open --json number --jq '.[0].number')
fi

if [ "${REFRESH_BY_APP:-false}" = true ]; then
  echo "Pull request #$number holds $sha; its checks start on their own."
  exit 0
fi

gh workflow run ci.yml --ref "$branch"
gh api "repos/$GITHUB_REPOSITORY/check-runs" --silent \
  -f name=pr-body -f head_sha="$sha" -f status=completed -f conclusion=skipped \
  -f "output[title]=Skipped: a bot opened this pull request" \
  -f "output[summary]=pr-body.yml skips every pull request a bot opens. This one was opened by a scheduled playouts run (scripts/open-refresh-pr.sh), which starts no pull_request_target run of its own."
echo "Pull request #$number holds $sha; CI was dispatched on $branch."
