#!/usr/bin/env bash
set -euo pipefail

# 浮木 (Drift) 发版脚本骨架
# 用法: pnpm release [patch|minor|major]

BUMP_TYPE="${1:-patch}"

echo "[release] 1/3 检查工作区状态..."
if [[ -n "$(git status --porcelain)" ]]; then
  echo "错误：当前有未提交改动，请先提交后再发版。"
  exit 1
fi

echo "[release] 2/3 执行全仓库类型检查与构建..."
pnpm typecheck
pnpm build

echo "[release] 3/3 递增版本号 (${BUMP_TYPE}) 并打 Tag..."
NEW_VERSION=$(npm version "${BUMP_TYPE}" --no-git-tag-version)
git add package.json
git commit -m "chore(release): ${NEW_VERSION}"
git tag -a "${NEW_VERSION}" -m "Release ${NEW_VERSION}"

echo "[release] 已生成版本 ${NEW_VERSION}。执行 git push && git push --tags 推送远程。"
