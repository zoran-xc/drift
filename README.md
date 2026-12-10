# 浮木 · Drift

基于 **Three.js + TypeScript + Node.js** 构建的网页联机海上生存建造游戏。

- **中文名**：浮木
- **英文名**：Drift
- **核心理念**：V1 先用最克制的架构完成《Raft》核心玩法闭环，后续基于数据驱动与模块化边界，逐步融入探索、自动化与机械载具玩法。
- **开发模式**：Vibe Coding 优先——强分层、强类型契约、清晰规约，确保需求可以持续叠加而不破坏既有系统。

## 核心架构特点（V1）

- **全栈 TypeScript Monorepo**：`packages/shared` 作为唯一真相源，统一管理物品注册表、配方、网格规则与联机协议。
- **世界存档归属玩家浏览器**：世界存档保存在房主浏览器本地（IndexedDB，支持导入/导出 `.drift.json`），服务端房间仅在游玩期间于内存中运行权威模拟，并定期把世界快照同步回房主本地落盘。
- **轻量注册登录 + 权威房间**：服务端仅用轻量 SQLite 维护基础账号与会话（JWT），房间基于 Colyseus 运行，支持房间码/链接快速联机。

## 仓库目录

```text
drift/
├── AGENTS.md                # AI 协作与工程架构规约（开发前必读）
├── docs/
│   ├── architecture-v1.md   # 第一阶段架构设计（不过度设计原则）
│   └── design-v1.md         # 第一阶段开发设计稿与 Milestone
├── packages/
│   └── shared/              # 前后端共享类型、数据注册表与通信协议
├── apps/
│   ├── client/              # 网页客户端（Three.js 渲染 + React UI + IndexedDB 存档）
│   └── server/              # 联机服务端（基础认证 + Colyseus 权威内存房间）
└── deploy/                  # Docker 与发版/服务器部署脚本模板
```

## 常用命令

```bash
# 安装依赖（需要 pnpm >= 9, Node.js >= 20）
pnpm install

# 同时启动客户端与服务端开发模式
pnpm dev

# 全仓库类型检查
pnpm typecheck

# 构建全部包与应用
pnpm build
```

本地调试运行 `pnpm dev`，打开 [localhost:5173](http://localhost:5173/)。首次打开时会自动进入「本地海员」账号，可直接创建世界并开房。有效的已有账号会优先恢复。仅调试默认账号时可省略 `DATABASE_URL`，正式环境仍通过注册或登录进入。

## 文档导航

- [工程规约与 AI 协作守则](./AGENTS.md)
- [V1 架构设计文档](./docs/architecture-v1.md)
- [V1 开发设计稿与里程碑](./docs/design-v1.md)
