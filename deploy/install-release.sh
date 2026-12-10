#!/usr/bin/env bash
set -euo pipefail

root="${1:?absolute deployment directory is required}"
mkdir -p -- "${root}"
cd "${root}"
if [[ ! -f .env ]]; then
  echo '[deploy] Missing production .env' >&2
  exit 1
fi

# Concurrent deploys must not replace each other's build inputs or HTML.
exec 9>.deploy.lock
flock -n 9 || { echo '[deploy] A release is already running' >&2; exit 1; }

stage="$(mktemp -d "${TMPDIR:-/tmp}/drift-release.XXXXXXXX")"
trap 'rm -rf -- "${stage}"' EXIT
tar -xzf - -C "${stage}"
test -s "${stage}/apps/client/dist/index.html"
test -d "${stage}/apps/client/dist/assets"
test -s "${stage}/apps/server/dist/index.js"
test -s "${stage}/packages/shared/dist/index.js"

# The running server uses its container image. Only replace build inputs here,
# never the web document root mounted by the running proxy.
cp -- "${stage}/package.json" "${stage}/pnpm-workspace.yaml" "${stage}/pnpm-lock.yaml" .
for project in apps/server packages/shared; do
  mkdir -p -- "${project}"
  rm -rf -- "${project}/dist"
  cp -- "${stage}/${project}/package.json" "${project}/"
  cp -R -- "${stage}/${project}/dist" "${project}/dist"
done
mkdir -p deploy apps/client/dist
cp -R -- "${stage}/deploy/." deploy/
bash "${stage}/deploy/publish-web.sh" "${stage}/apps/client/dist" apps/client/dist --assets-only

compose=(docker compose -f deploy/docker-compose.yml)
echo '[deploy] Build candidate image before stopping the current server'
"${compose[@]}" build drift-server

# Compose sends SIGTERM to the old process. It stops admissions and waits for
# host checkpoint acknowledgments within stop_grace_period before it exits.
echo '[deploy] Update containers and verify health'
"${compose[@]}" up -d --no-build --remove-orphans --wait --wait-timeout 60
"${compose[@]}" exec -T drift-web nginx -t
"${compose[@]}" exec -T drift-web nginx -s reload
for i in {1..15}; do
  if "${compose[@]}" exec -T drift-web wget -qO- http://127.0.0.1/api/health; then
    echo
    bash "${stage}/deploy/publish-web.sh" "${stage}/apps/client/dist" apps/client/dist
    "${compose[@]}" ps
    exit 0
  fi
  sleep 1
done

echo '[deploy] Server health validation failed; the prior HTML is still published.' >&2
"${compose[@]}" logs --tail 40 drift-server >&2 || true
exit 1
