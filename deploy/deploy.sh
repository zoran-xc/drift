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

echo "[deploy] 1/4 本机类型检查与生产构建..."
pnpm typecheck
pnpm build

echo "[deploy] 2/4 同步构建产物到 ${DEPLOY_HOST}:${DEPLOY_DIR}..."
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
| ssh "${SSH_OPTS[@]}" "${DEPLOY_HOST}" "
  set -euo pipefail
  mkdir -p ${DEPLOY_DIR}
  rm -rf ${DEPLOY_DIR}/packages/shared/dist ${DEPLOY_DIR}/apps/server/dist ${DEPLOY_DIR}/apps/client/dist
  tar -xzf - -C ${DEPLOY_DIR}
"

echo "[deploy] 3/4 远端重建并重启容器..."
ssh "${SSH_OPTS[@]}" "${DEPLOY_HOST}" "
  set -euo pipefail
  cd ${DEPLOY_DIR}
  if [[ ! -f .env ]]; then
    echo '[deploy] 错误：远端缺少 ${DEPLOY_DIR}/.env，请先初始化环境变量。' >&2
    exit 1
  fi
  docker compose -f deploy/docker-compose.yml up -d --build --remove-orphans
  docker compose -f deploy/docker-compose.yml ps
"

echo "[deploy] 4/4 验证远端健康检查..."
ssh "${SSH_OPTS[@]}" "${DEPLOY_HOST}" "
  set -euo pipefail
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS http://127.0.0.1:18080/api/health; then
      echo ''
      exit 0
    fi
    sleep 1
  done
  echo '[deploy] 健康检查超时，最近服务端日志：' >&2
  docker logs --tail 40 drift-server >&2 || true
  exit 1
"

echo "[deploy] 上线完成！访问地址：https://${DEPLOY_DOMAIN}"
