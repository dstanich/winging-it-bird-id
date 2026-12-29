#!/usr/bin/env bash
#
# Safely remove merged git worktrees under <repo-root>/.worktrees/ and their
# local branches. Works with GitHub squash-and-merge, rebase-and-merge, and
# regular merges by matching each worktree's HEAD commit SHA against merged PR
# headRefOid values via `gh`.
#
# Never removes the primary checkout, worktrees outside .worktrees/, dirty
# worktrees, the caller's current worktree, or any slug passed via --skip.
# Fails soft (exits 0 with a warning) when `gh` is unavailable or offline so
# callers like bird-developer can run it best-effort.
#
# Usage: ./scripts/cleanup-worktrees.sh [--dry-run] [--skip <slug> ...]

set -euo pipefail

DRY_RUN=false
SKIP_SLUGS=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --skip)
      SKIP_VAL="${2:?--skip requires a worktree slug}"
      if [ -z "$SKIP_SLUGS" ]; then
        SKIP_SLUGS="$SKIP_VAL"
      else
        SKIP_SLUGS="$SKIP_SLUGS"$'\n'"$SKIP_VAL"
      fi
      shift 2
      ;;
    -h|--help)
      echo "Usage: $0 [--dry-run] [--skip <slug> ...]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

CALLER_CWD="$(pwd -P)"

GIT_COMMON_DIR="$(git rev-parse --git-common-dir)"
case "$GIT_COMMON_DIR" in
  /*) ;;
  *) GIT_COMMON_DIR="$(pwd -P)/$GIT_COMMON_DIR" ;;
esac
REPO_ROOT="$(cd "$GIT_COMMON_DIR/.." && pwd -P)"
WORKTREES_DIR="$REPO_ROOT/.worktrees"

is_skipped() {
  local slug="$1"
  [ -n "$SKIP_SLUGS" ] && printf '%s\n' "$SKIP_SLUGS" | grep -Fxq -- "$slug"
}

if [ "$DRY_RUN" = false ]; then
  git -C "$REPO_ROOT" worktree prune
  if ! git -C "$REPO_ROOT" fetch origin --prune >/dev/null 2>&1; then
    echo "Warning: Could not fetch origin --prune (continuing locally)" >&2
  fi
fi

if [ ! -d "$WORKTREES_DIR" ]; then
  exit 0
fi

# Collect (worktree_path, branch_name) pairs strictly inside .worktrees/
WORKTREE_ENTRIES=""
wt_path=""
wt_branch=""

record_entry() {
  if [ -z "$wt_path" ] || [ -z "$wt_branch" ]; then
    return
  fi
  if [ ! -d "$wt_path" ]; then
    return
  fi
  local wt_real
  wt_real="$(cd "$wt_path" && pwd -P)"
  case "$wt_real" in
    "$WORKTREES_DIR"/*)
      local rel="${wt_real#"$WORKTREES_DIR"/}"
      # Only direct children of .worktrees/
      case "$rel" in
        */*) return ;;
      esac
      local entry="${wt_real}"$'\t'"${rel}"$'\t'"${wt_branch}"
      if [ -z "$WORKTREE_ENTRIES" ]; then
        WORKTREE_ENTRIES="$entry"
      else
        WORKTREE_ENTRIES="$WORKTREE_ENTRIES"$'\n'"$entry"
      fi
      ;;
  esac
}

PORCELAIN="$(git -C "$REPO_ROOT" worktree list --porcelain)"
while IFS= read -r line; do
  case "$line" in
    "worktree "*)
      record_entry
      wt_path="${line#worktree }"
      wt_branch=""
      ;;
    "branch refs/heads/"*)
      wt_branch="${line#branch refs/heads/}"
      ;;
    "detached"|"bare")
      wt_branch=""
      ;;
    "")
      record_entry
      wt_path=""
      wt_branch=""
      ;;
  esac
done <<EOF
$PORCELAIN
EOF
record_entry

if [ -z "$WORKTREE_ENTRIES" ]; then
  exit 0
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "Warning: gh CLI not found; skipping merged worktree cleanup" >&2
  exit 0
fi

while IFS=$'\t' read -r wt_real slug branch; do
  [ -n "$wt_real" ] || continue

  if is_skipped "$slug"; then
    continue
  fi

  case "$CALLER_CWD" in
    "$wt_real"|"$wt_real"/*)
      continue
      ;;
  esac

  if [ ! -d "$wt_real" ]; then
    continue
  fi

  dirty="$(git -C "$wt_real" status --porcelain 2>/dev/null || echo "error")"
  if [ -n "$dirty" ]; then
    echo "Skipping dirty worktree: .worktrees/$slug ($branch)"
    continue
  fi

  head_sha="$(git -C "$wt_real" rev-parse HEAD 2>/dev/null || true)"
  if [ -z "$head_sha" ]; then
    continue
  fi

  if ! merged_shas="$(cd "$REPO_ROOT" && gh pr list --head "$branch" --state merged --limit 20 --json headRefOid --jq '.[].headRefOid' 2>/dev/null)"; then
    echo "Warning: gh pr list failed (offline or unauthenticated); skipping remaining cleanup" >&2
    exit 0
  fi

  if [ -z "$merged_shas" ] || ! printf '%s\n' "$merged_shas" | grep -Fxq -- "$head_sha"; then
    continue
  fi

  short_sha="$(printf '%s' "$head_sha" | cut -c1-7)"
  if [ "$DRY_RUN" = true ]; then
    echo "Would remove worktree .worktrees/$slug and branch $branch (merged PR head $short_sha)"
    continue
  fi

  if [ ! -d "$wt_real" ]; then
    continue
  fi

  if git -C "$REPO_ROOT" worktree remove "$wt_real" 2>/dev/null; then
    if git -C "$REPO_ROOT" branch -D "$branch" >/dev/null 2>&1; then
      echo "Removed worktree .worktrees/$slug and branch $branch (merged PR head $short_sha)"
    else
      echo "Removed worktree .worktrees/$slug (warning: could not delete branch $branch)" >&2
    fi
  else
    echo "Warning: Could not remove worktree .worktrees/$slug (leaving branch $branch intact)" >&2
  fi
done <<EOF
$WORKTREE_ENTRIES
EOF
