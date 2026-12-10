#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "${tmp}"' EXIT
fixture="${tmp}/fixture"
live="${tmp}/live with spaces"
mkdir -p "${fixture}"/{deploy,packages/shared/dist,apps/server/dist,apps/client/dist/assets}
mkdir -p "${live}/apps/client/dist/assets" "${tmp}/bin"
touch "${live}/.env"
cp "${repo}/deploy/publish-web.sh" "${fixture}/deploy/"
for file in package.json pnpm-workspace.yaml pnpm-lock.yaml apps/server/package.json packages/shared/package.json; do
  echo '{}' > "${fixture}/${file}"
done
echo 'backend entry' > "${fixture}/apps/server/dist/index.js"
echo 'shared entry' > "${fixture}/packages/shared/dist/index.js"
echo 'old index' > "${live}/apps/client/dist/index.html"
echo '{"buildId":"old"}' > "${live}/apps/client/dist/build-version.json"
echo 'old chunk' > "${live}/apps/client/dist/assets/index-old.js"
old_dir_inode="$(ls -di "${live}/apps/client/dist" | awk '{print $1}')"
echo '<html><head><script src="/assets/index-new.js"></script></head></html>' > "${fixture}/apps/client/dist/index.html"
echo 'new chunk' > "${fixture}/apps/client/dist/assets/index-new.js"
echo 'lazy chunk' > "${fixture}/apps/client/dist/assets/lazy-new.js"
dist="${fixture}/apps/client/dist"
node "${repo}/deploy/stamp-web-build.mjs" "${dist}"
first_build="$(cat "${dist}/build-version.json")"
node "${repo}/deploy/stamp-web-build.mjs" "${dist}"
test "$first_build" = "$(cat "${dist}/build-version.json")"
test "$(grep -o 'name="drift-build"' "${dist}/index.html" | wc -l)" -eq 1
printf 'new asset content' >> "${dist}/assets/lazy-new.js"
node "${repo}/deploy/stamp-web-build.mjs" "${dist}"
test "$first_build" != "$(cat "${dist}/build-version.json")"


cat > "${tmp}/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$DOCKER_LOG"
case "$*" in
  *' build drift-server')
    grep -qx 'old index' apps/client/dist/index.html
    test -f apps/client/dist/assets/index-new.js
    test -f apps/client/dist/assets/lazy-new.js
    if [[ "${FAIL_BUILD:-}" = 1 ]]; then exit 2; fi
    ;;
  *' /api/health'|*' http://127.0.0.1/api/health')
    grep -qx 'old index' apps/client/dist/index.html
    echo '{"ok":true}'
    ;;
esac
MOCK
chmod +x "${tmp}/bin/docker"
export PATH="${tmp}/bin:${PATH}" DOCKER_LOG="${tmp}/docker.log"

release() {
  tar -czf - -C "${fixture}" . | bash "${repo}/deploy/install-release.sh" "${live}"
}

# Failed server build cannot take away the original HTML or its chunks.
if FAIL_BUILD=1 release; then exit 1; fi
grep -qx 'old index' "${live}/apps/client/dist/index.html"
grep -Fqx '{"buildId":"old"}' "${live}/apps/client/dist/build-version.json"
grep -qx 'old chunk' "${live}/apps/client/dist/assets/index-old.js"
if grep -q ' up ' "${DOCKER_LOG}"; then exit 1; fi

release
grep -q '/assets/index-new.js' "${live}/apps/client/dist/index.html"
grep -qx 'old chunk' "${live}/apps/client/dist/assets/index-old.js"
grep -qx 'new chunk' "${live}/apps/client/dist/assets/index-new.js"
cmp "${dist}/build-version.json" "${live}/apps/client/dist/build-version.json"
grep -Fq "$(sed -E 's/.*"buildId":"([a-z0-9]+)".*/\1/' "${dist}/build-version.json")" "${live}/apps/client/dist/index.html"
test "$old_dir_inode" = "$(ls -di "${live}/apps/client/dist" | awk '{print $1}')"
grep -q ' up -d --no-build --remove-orphans --wait' "${DOCKER_LOG}"
grep -q ' exec -T drift-web wget ' "${DOCKER_LOG}"

# Reusing a previously published name for different bytes is a hard failure.
echo 'collision' > "${fixture}/apps/client/dist/assets/index-old.js"
echo 'must not publish' > "${fixture}/apps/client/dist/index.html"
if bash "${repo}/deploy/publish-web.sh" "${fixture}/apps/client/dist" "${live}/apps/client/dist"; then exit 1; fi
grep -q '/assets/index-new.js' "${live}/apps/client/dist/index.html"
grep -qx 'old chunk' "${live}/apps/client/dist/assets/index-old.js"
echo 'Static deployment tests passed'
