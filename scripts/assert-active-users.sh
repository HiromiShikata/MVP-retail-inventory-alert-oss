#!/usr/bin/env bash
set -euo pipefail

file="${1:-}"
active_users=$(jq -er '.[0].results[0].activeUsers | select(type == "number" and . > 0)' "$file" 2>/dev/null) || {
  echo "Deployment refused: no active users" >&2
  exit 1
}

printf '%s active users\n' "$active_users"
