#!/usr/bin/env bash
set -euo pipefail

# Keep the destination directory (and its Nginx bind mount) stable. Publish each
# complete asset first, retaining old hashed files for tabs still on old HTML.
source_dist="${1:?source Vite dist is required}"
live_dist="${2:?live document root is required}"
test -s "${source_dist}/index.html"
test -s "${source_dist}/build-version.json"
test -d "${source_dist}/assets"
mkdir -p "${live_dist}"

temporary=''
trap 'if [[ -n "${temporary}" ]]; then rm -f -- "${temporary}"; fi' EXIT
publish_file() {
  local source="$1" destination="$2"
  mkdir -p -- "$(dirname -- "${destination}")"
  temporary="$(mktemp "${destination}.new.XXXXXXXX")"
  cp -- "${source}" "${temporary}"
  chmod 0644 "${temporary}"
  mv -f -- "${temporary}" "${destination}"
  temporary=''
}

# Pipefail propagates either a failed scan or copy; index.html stays untouched.
find "${source_dist}" -type f -print0 | {
  trap 'if [[ -n "${temporary}" ]]; then rm -f -- "${temporary}"; fi' EXIT
  while IFS= read -r -d '' file; do
    relative="${file#"${source_dist}/"}"
    case "${relative}" in
      index.html|build-version.json|.vite/*) continue ;;
    esac
    if [[ -e "${live_dist}/${relative}" ]]; then
      if ! cmp -s -- "${file}" "${live_dist}/${relative}"; then
        echo "[deploy] Refusing to overwrite immutable asset: ${relative}" >&2
        exit 1
      fi
      continue
    fi
    publish_file "${file}" "${live_dist}/${relative}"
  done
}

# Rename in the same filesystem so clients never read a half-written index.
if [[ "${3:-}" != --assets-only ]]; then
  publish_file "${source_dist}/index.html" "${live_dist}/index.html"
  publish_file "${source_dist}/build-version.json" "${live_dist}/build-version.json"
fi
