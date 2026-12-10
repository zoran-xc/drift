#!/usr/bin/env bash
set -euo pipefail

# 浮木 (Drift) 一键构建与上线脚本
# 用法：配置 DEPLOY_HOST / DEPLOY_DOMAIN 后运行 pnpm deploy
# 也可将本机专用配置放到仓库根目录的 .env.deploy.local。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "${ROOT_DIR}/.env.deploy.local" ]]; then
  # shellcheck source=/dev/null
  source "${ROOT_DIR}/.env.deploy.local"
fi
: "${DEPLOY_HOST:?请设置 DEPLOY_HOST（如 deploy@your-server）}"
: "${DEPLOY_DOMAIN:?请设置 DEPLOY_DOMAIN}"
DEPLOY_SSH_KEY="${DEPLOY_SSH_KEY:-}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/drift}"

SSH_OPTS=(-o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=8)
if [[ -f "${DEPLOY_SSH_KEY}" ]]; then
  SSH_OPTS+=(-i "${DEPLOY_SSH_KEY}")
fi
if [[ -n "${DEPLOY_PROXY_JUMP:-}" ]]; then
  SSH_OPTS+=(-J "${DEPLOY_PROXY_JUMP}")
fi

cd "${ROOT_DIR}"

echo "[deploy] 1/2 本机类型检查与生产构建..."
pnpm typecheck
pnpm build
node deploy/stamp-web-build.mjs

echo "[deploy] 2/2 构建候选镜像、退出旧房间并发布到 ${DEPLOY_HOST}:${DEPLOY_DIR}..."
# Run the uploaded revision of the installer without relying on an existing
# remote copy. Only the tar stream goes to the installer's stdin.
printf -v REMOTE_INSTALL 'bash -c %q -- %q' "$(cat deploy/install-release.sh)" "${DEPLOY_DIR}"
COPYFILE_DISABLE=1 tar -czf - \
  package.json \
  pnpm-workspace.yaml \
  pnpm-lock.yaml \
  packages/shared/package.json \
  packages/shared/dist \
  apps/server/package.json \
  apps/server/dist \
  apps/client/dist \
  deploy \
| ssh "${SSH_OPTS[@]}" "${DEPLOY_HOST}" "${REMOTE_INSTALL}"

echo "[deploy] 上线完成！访问地址：https://${DEPLOY_DOMAIN}"
