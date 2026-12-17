#!/bin/bash
#
# Brings the gh-pages tree in line with the repository, run from inside the
# checked-out gh-pages worktree (pages-sweep.yml):
#
#   - removes a PR preview (pr/<number>/) whose PR is closed or no longer
#     labelled "preview";
#   - removes a branch deploy (<dir>/ with <dir>.json naming its branch) whose
#     branch is gone;
#   - rewrites every other branch deploy's <dir>.json, so it shows the
#     branch's open PR as it is now (keeping the deploy date).
#
# It looks at what gh-pages holds rather than at one event, so a run that was
# missed or failed is made up for by the next one. Branch deploys from before
# the <dir>.json files existed don't name their branch and are left alone.
#
# Prints the numbers of the removed previews to $REMOVED_PRS_FILE, one per
# line, so the workflow can update their PR comments once the change is
# pushed. With DRY_RUN=1 it only reports what it would do.
#
# Needs GH_TOKEN (pull-requests: read) and GITHUB_REPOSITORY, and git's
# "origin" pointing at the repository.

set -euo pipefail

for tool in gh git jq; do
  command -v "$tool" >/dev/null || { echo "pages_sweep.sh needs $tool" >&2; exit 1; }
done

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REMOVED_PRS_FILE="${REMOVED_PRS_FILE:-/dev/null}"
: > "$REMOVED_PRS_FILE"

remove() {
  if [ "${DRY_RUN:-}" = "1" ]; then
    echo "would remove: $*"
  else
    rm -rf "$@"
  fi
}

# Open PRs carrying the "preview" label, by number.
PREVIEW_PRS="$(gh api --paginate "repos/$GITHUB_REPOSITORY/pulls?state=open&per_page=100" \
  --jq '.[] | select(any(.labels[]; .name == "preview")) | .number')"

if [ -d pr ]; then
  for dir in pr/*/; do
    [ -d "$dir" ] || continue
    number="$(basename "$dir")"
    # Anything but a plain number isn't a preview this workflow made.
    if ! [[ "$number" =~ ^[1-9][0-9]{0,6}$ ]]; then
      continue
    fi
    if grep -qx "$number" <<< "$PREVIEW_PRS"; then
      echo "keep preview: pr/$number"
      continue
    fi
    echo "remove preview: pr/$number (PR closed or not labelled preview)"
    remove "pr/$number" "pr/$number.json"
    echo "$number" >> "$REMOVED_PRS_FILE"
  done
fi

# Branch deploys: a top-level <dir>.json with a "branch" field (release lines
# write <dir>.json too, with "version" instead).
for info in *.json; do
  [ -f "$info" ] || continue
  if ! BRANCH="$(jq -r 'if type == "object" then .branch // empty else empty end' "$info")"; then
    echo "skip $info: not valid JSON" >&2
    continue
  fi
  [ -n "$BRANCH" ] || continue
  DIR="${info%.json}"

  # Same reserved names as deploy-web.yml's cleanup job.
  case "$DIR" in
    master|latest|release|snapshot|pr|logos|bundle|node_modules|""|.|..)
      continue
      ;;
  esac
  if [[ "$DIR" =~ ^v[0-9]+\.[0-9]+$ ]]; then
    continue
  fi

  if ! git ls-remote --exit-code --heads origin "refs/heads/$BRANCH" >/dev/null; then
    echo "remove branch deploy: $DIR (branch $BRANCH is gone)"
    remove "$DIR" "$info"
    continue
  fi

  # Keep the date of the last deploy; this run deploys nothing.
  DATE="$(jq -r '.date // empty' "$info")"
  NEW="$(bash "$SCRIPTS/branch_info.sh" "$BRANCH" "$DATE")"
  if [ "$NEW" != "$(cat "$info")" ]; then
    echo "update branch deploy info: $DIR"
    if [ "${DRY_RUN:-}" = "1" ]; then
      diff <(cat "$info") <(echo "$NEW") || true
    else
      echo "$NEW" > "$info"
    fi
  fi
done
