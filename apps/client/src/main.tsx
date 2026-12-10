// @drift/client 入口骨架
// 遵循 AGENTS.md：UI 层与 Three.js 渲染层解耦，世界存档保存在浏览器 IndexedDB。
// 业务功能将在 M1 里程碑开始实现。

import { WORLD_SCHEMA_VERSION } from '@drift/shared';

const root = document.getElementById('root');
if (root) {
  root.textContent = `浮木 · Drift scaffold ready (worldSchemaVersion=${WORLD_SCHEMA_VERSION})`;
}
