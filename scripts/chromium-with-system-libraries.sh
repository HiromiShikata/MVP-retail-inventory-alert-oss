#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

usage() {
  printf 'Usage: %s key|install <archive-path>\n' "${0##*/}" >&2
  exit 2
}

key() {
  local playwright_version package_list
  playwright_version=$(node -p "require('playwright/package.json').version")
  package_list=$(dpkg-query -W -f='${binary:Package} ${Version}\n' | sort)
  printf '%s\n%s' "$playwright_version" "$package_list" | sha256sum | cut -d' ' -f1
}

install() {
  local archive_path=${1:?}
  local system_root=${SYSTEM_ROOT:-/}
  local temporary_directory before_packages after_packages new_packages package_paths package paths

  if [ -e "$archive_path" ]; then
    sudo tar -x --keep-directory-symlink -f "$archive_path" -C "$system_root"
    sudo ldconfig
    return
  fi

  temporary_directory=$(mktemp -d)
  trap 'rm -rf "$temporary_directory"' RETURN
  before_packages=$temporary_directory/before-packages
  after_packages=$temporary_directory/after-packages
  new_packages=$temporary_directory/new-packages
  package_paths=$temporary_directory/package-paths
  paths=$temporary_directory/paths
  : > "$paths"
  rm -f "$archive_path.tmp"

  dpkg-query -W -f='${binary:Package} ${Version}\n' | sort > "$before_packages"
  npx playwright install --with-deps --only-shell chromium
  dpkg-query -W -f='${binary:Package} ${Version}\n' | sort > "$after_packages"

  awk 'NR==FNR {before[$0]=1; next} !before[$0] {print $1}' "$before_packages" "$after_packages" | sort -u > "$new_packages"
  while IFS= read -r package; do
    dpkg -L "$package" > "$package_paths"
    while IFS= read -r path; do
      case "$path" in
        /*) ;;
        *) continue ;;
      esac
      if [ -f "$system_root$path" ] || [ -L "$system_root$path" ]; then
        printf '%s\n' "${path#/}" >> "$paths"
      fi
    done < "$package_paths"
  done < "$new_packages"

  for directory in etc/fonts var/cache/fontconfig; do
    if [ -d "$system_root/$directory" ]; then
      (cd "$system_root" && find "$directory" \( -type f -o -type l \)) >> "$paths"
    fi
  done

  mkdir -p "$(dirname "$archive_path")"
  sort -u "$paths" > "$paths.sorted"
  tar -cf "$archive_path.tmp" -C "$system_root" -T "$paths.sorted"
  mv "$archive_path.tmp" "$archive_path"
}

case "${1:-}" in
  key)
    [ "$#" -eq 1 ] || usage
    key
    ;;
  install)
    [ "$#" -eq 2 ] || usage
    install "$2"
    ;;
  *)
    usage
    ;;
esac
