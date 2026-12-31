#!/usr/bin/env bash
set -euo pipefail

event="$1"
base_ref="$2"

case "$event" in
  pull_request)
    npx vitest list --filesOnly --changed "origin/$base_ref" |
      sed -n -E 's#^\[[^]]+\] (src/[^[:space:]]*\.rendered\.test\.tsx)$#\1#p'
    ;;
  push|*)
    git ls-files -- 'src/**/*.rendered.test.tsx'
    ;;
esac
