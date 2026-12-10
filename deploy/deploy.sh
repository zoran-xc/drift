#!/usr/bin/env bash
set -euo pipefail

# 浮木 (Drift) 服务器一键部署脚本骨架
# 使用前配置环境变量：
#   DEPLOY_HOST="user@your-server-ip"
#   DEPLOY_DIR="/opt/drift"

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/drift}"

if [[ -z "${DEPLOY_HOST}" ]]; then
  echo "请先设置 DEPLOY_HOST，例如："
  echo "  DEPLOY_HOST=root@1.2.3.4 pnpm deploy"
  exit 1
fi

echo "[deploy] 同步代码并重启远端服务 (${DEPLOY_HOST}:${DEPLOY_DIR})..."
ssh "${DEPLOY_HOST}" "
  set -e
  cd ${DEPLOY_DIR}
  git pull --ff-only origin main
  docker compose -f deploy/docker-compose.yml up -d --build
"
echo "[deploy] 部署完成。"
