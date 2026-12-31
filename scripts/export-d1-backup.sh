#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  exit 2
fi

output_path=$1
db_id=$(npx wrangler d1 list --json | jq -r '.[] | select(.name=="retail-inventory-alert-prototype") | .uuid' | head -n1)
if [ -z "$db_id" ]; then
  echo "D1 database retail-inventory-alert-prototype was not found" >&2
  exit 1
fi
npx wrangler d1 export "$db_id" --remote --output "$output_path"
printf 'backup-written: %s\n' "$output_path"
