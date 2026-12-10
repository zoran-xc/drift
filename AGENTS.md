# AGENTS.md — 浮木（Drift）工程规约与 Vibe Coding 守则

本文件是《浮木 / Drift》仓库的最高协作契约。无论是人工开发还是通过 AI（Vibe Coding）迭代功能，修改代码前都必须遵守以下规则。

---

## 1. 核心设计哲学：克制与可演进

1. **不过度设计（YAGNI）**：V1 阶段禁止引入 Redis、Kubernetes、微服务拆分或重型自研 ECS 框架；现有 PostgreSQL 仅用于账号。用最少的概念跑通地基与可玩闭环。
2. **渐进式定稿（Vibe Coding 节奏）**：先搭清晰可扩展的基础框架（联机/存档、人物操控、海洋/木筏/地形、物品骨架），具体数值、道具表与玩法细节待做到对应阶段时再由需求方拍板细化，不提前过度设计。
3. **双核心建造边界**：所有建造体统一抽象为 `Construct`（区分 `ship` 船只核心与 `base` 基地核心），建造严格限定在核心辐射网格内，外部世界由 `worldSeed` 确定性生成。
4. **数据与逻辑分离**：物品、配方、建筑模块全部定义在 `packages/shared/src/registries/` 的纯数据对象中，禁止在业务代码里到处硬编码数值和道具名。
5. **一次只动一个边界**：新增一个玩法时，优先通过“新增注册表条目 + 新增独立 System + 新增独立渲染器”完成，不要把逻辑塞进大而全的 `GameManager`。

---

## 2. 严格的四层架构红线

```text
packages/shared   ← 纯 TypeScript 类型、常量、注册表、协议定义（零外部运行时依赖）
apps/server       ← 仅依赖 shared；负责认证、权威房间、纯模拟 System（严禁引入 three / react）
apps/client       ← 仅依赖 shared；负责 Three.js 渲染、React UI、浏览器 IndexedDB 存档
deploy/           ← 构建、发版与部署脚本
```

### 不可违背的红线

- **严禁循环依赖**：`shared` 绝对不能引用 `client` 或 `server`；`client` 与 `server` 之间禁止直接互相导入源码，必须通过 `shared` 共享契约。
- **渲染与模拟彻底解耦**：`apps/client/src/engine/` 只负责根据状态渲染 Three.js 场景与采集输入，**不得决定物品掉落、建筑扣料、血量扣减等权威结果**。
- **UI 与 3D 解耦**：React 组件（`apps/client/src/ui/`）禁止直接操作 Three.js 的 `Scene` / `Mesh` / `Camera` 对象；必须通过 `stores/` 状态层或明确的指令接口通信。
- **木筏局部坐标系原则**：所有建造网格、碰撞判定与角色相对位置均在木筏局部坐标系计算；海浪起伏仅作为客户端视觉变换叠加，避免联机抖动与穿模。

---

## 3. 世界存档与联机边界约定

- **世界存档在客户端**：世界数据（木筏结构、箱子库存、玩家背包与生存状态）由房主浏览器保存在 IndexedDB 中，服务端房间仅在游戏进行时于内存中持有权威状态。
- **快照带版本号**：所有世界存档对象必须携带 `schemaVersion: number`（V1 为 `1`）。后续任何破坏性字段变更，必须在 `packages/shared/src/world/migrations/` 中补充无损迁移函数，确保老存档可继续游玩。
- **服务端持久化极简**：服务端 PostgreSQL **只存用户账号信息**（`users` 表），不存世界存档，降低服务端备份与运维负担。

---

## 4. 代码与 TypeScript 规范

- **严格模式**：全仓库开启 TypeScript `strict: true`，禁止新增 `any`（必要时使用 `unknown` + 类型守卫）。
- **模块命名**：
  - 目录与文件名统一使用 `kebab-case`（如 `raft-grid.ts`、`world-snapshot.ts`）。
  - React 组件文件使用 `PascalCase`（如 `InventoryPanel.tsx`）。
  - 类型与接口使用 `PascalCase`，常量注册表使用 `UPPER_SNAKE_CASE` 或具名导出。
- **单文件体积控制**：单个源码文件尽量不超过 300 行；超过 400 行时应主动按职责拆分，保持 Vibe Coding 上下文清晰。
- **性能底线**：木筏方块、漂流物等重复 3D 对象优先使用 `InstancedMesh`；禁止在每帧 `update()` 循环内频繁 `new THREE.Vector3()` 或创建材质/几何体。

---

## 5. Vibe Coding 新增功能标准清单

每次提出并实现一个新需求，按以下固定顺序推进：

1. **定契约**：先在 `packages/shared/` 更新或新增类型、协议消息、注册表条目。
2. **写模拟**：在 `apps/server/src/systems/` 实现权威逻辑（优先可单测的纯函数）。
3. **接渲染**：在 `apps/client/src/engine/` 监听状态并渲染视觉表现（Low-Poly 程序化几何体优先）。
4. **补 UI**：如有交互，在 `apps/client/src/ui/` 挂载最小可用的 React 界面。
5. **验构建**：执行 `pnpm typecheck` 与基础冒烟验证，确认无类型错误后再提交。

---

## 6. Git 提交与发版规约

- 使用 **Conventional Commits** 格式：
  - `feat(client): ...` / `feat(server): ...` / `feat(shared): ...`
  - `fix(...): ...` / `docs: ...` / `chore(deploy): ...` / `refactor(...): ...`
- 每次提交只包含一个逻辑完整的变更，不把无关格式化混入功能提交。
- `main` 分支始终保持可构建、可部署状态；重大玩法叠加建议在短生命周期分支开发后合并。
