#!/usr/bin/env bash
# Decides whether the deploy job of .github/workflows/ci.yml runs.
#   deploy-decision.sh decide <recorded-sha-or-empty> <sha>   prints deploy=true|false
#   deploy-decision.sh current <recorded-sha-or-empty> <sha>  prints current=true|false
set -euo pipefail

mode="$1"
recorded="${2:-}"
sha="$3"

case "$mode" in
  decide)
    if [ -z "$recorded" ]; then
      echo "deploy=true"
      exit 0
    fi
    changed=$(git diff --no-renames --name-only "$recorded" "$sha")
    deploy_files=$(grep -E '^(src/|public/|migrations/|index\.html$|package(-lock)?\.json$|vite\.config\.ts$|tsconfig\.json$|wrangler\.jsonc$)' <<< "$changed" | grep -vE '\.(test|stories)\.tsx?$' || true)
    if [ -n "$deploy_files" ]; then
      echo "deploy=true"
    else
      echo "deploy=false"
    fi
    ;;
  current)
    if [ -n "$recorded" ] && git merge-base --is-ancestor "$sha" "$recorded"; then
      echo "current=false"
    else
      echo "current=true"
    fi
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac
