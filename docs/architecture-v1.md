# 浮木（Drift）— 架构设计文档（大框架与预留空间）

> **设计原则**：不过度设计（YAGNI），但把关键接缝提前留好。
> 业务数值、具体道具清单与玩法细节均按 **Vibe Coding 边做边调** 的节奏在对应开发阶段再定稿；本文档只锁定**底层技术边界与长期扩展空间**。

---

## 1. 架构如何承接长期玩法蓝图？

《浮木 / Drift》的长期主线是「**双核心建造（船只核心 + 基地核心）+ 岸上家园基建 ↔ 出海搜打撤 + 平滑线性章节推进**」。
这套玩法对技术架构有三个核心诉求，同时带来极佳的工程红利：

1. **建造严格限定在「核心（Core）」范围内**
   - 玩家只能在 **船只核心（Ship Core）** 或 **基地核心（Base Core）** 辐射的局部网格内建造，其余海域与岛屿全部为探索与采集区。
   - **技术红利**：不需要做《Minecraft》式的全图自由体素挖填与海量区块同步！探索岛屿只需由种子程序化生成地形 + 可交互资源点，渲染、物理和联机复杂度下降一个数量级。
2. **船与基地共用同一套 `Construct` 抽象**
   - 无论是初期的 2×2 浮木、后期的多条不同分工的船，还是岛上的温馨家园基地，底层都是同一个 `ConstructData` 实体（仅区分 `kind: 'ship' | 'base'`、建造半径 `radius` 与是否可移动）。
   - **一套网格建造逻辑、一套 `InstancedMesh` 渲染器、一套联机同步机制，同时服务船只与基地**。
3. **「种子 + 增量（Seed + Delta）」轻存档模式**
   - 无限海域、群系分布、岛屿地形全由 `worldSeed` 在客户端与服务端按同一确定性算法生成（0 字节存储）。
   - 世界存档只记录玩家真正产生的数据：**双核心建造体（`constructs`）、玩家状态与背包、已采集/已激活的世界增量标记（`worldFlags` / `nodeDeltas`）**。
   - 整个世界存档体积保持在几十至几百 KB，完美适配**浏览器本地存档 + 联机秒传**。

---

## 2. 系统总体分层（全栈 TypeScript Monorepo）

```text
packages/shared   ──► 唯一真相源：基础类型、数据注册表接口、世界种子地形算法、通信协议
apps/server       ──► Fastify (极简 Auth API) + Colyseus (内存权威房间) + PostgreSQL (仅存账号)
apps/client       ──► Vite + Three.js (3D 渲染) + React (HUD/大厅) + Zustand + IndexedDB (世界存档)
deploy/           ──► Docker 镜像、Compose 编排、发版与部署脚本
```

### 2.1 世界存档在客户端（IndexedDB）+ 服务端无状态内存房间

- **房主持有存档**：世界存档保存在房主浏览器 IndexedDB（支持导出/导入 `.drift.json`）。
- **建房即加载**：房主登录后选定本地世界（或新建世界），将 `WorldSnapshot` 上传给服务端，服务端在内存中拉起 Colyseus `WorldRoom`。
- **好友直连**：好友登录后通过房间码/链接加入，服务端基于 `userId` 恢复其在该世界中的位置与背包。
- **自动回写与防丢**：服务端每 30 秒及房主离开前，将最新 `WorldSnapshot` 推回房主浏览器静默落盘（并可顺带给在线好友缓存一份紧急备份）。
- **版本兼容**：所有存档强制带 `schemaVersion`，后续迭代通过 `migrations/` 平滑升级老存档。

### 2.2 极简注册登录（PostgreSQL + JWT）

- 服务端通过 `DATABASE_URL` 连接 PostgreSQL **只存 `users` 表**（使用 `pg` 连接池）（`id`, `username`, `password_hash`, `created_at`）。
- 使用 Node.js 内置 `crypto.scrypt` 加盐哈希 + JWT（7 天有效）；Colyseus 房间通过 `onAuth(token)` 鉴权并绑定稳定 `userId`。
- V1 不做 OAuth、邮箱验证或复杂权限体系。

---

## 3. 核心模块边界（先搭基础框架）

### 3.1 `packages/shared`（零外部运行时依赖）
- `types/`：基础数据契约（`WorldSnapshot`、`ConstructData`、`PlayerState`、`InventorySlot`、`ItemDef`）。
- `world/`：确定性随机数与**基础地形/岛屿生成算法**（保证客户端渲染的岛屿与服务端校验的岛屿坐标完全一致）、初始世界工厂与存档迁移器。
- `registries/`：数据驱动注册表插槽（`items`、`blocks` 等，初期仅放最小占位测试条目，具体内容按阶段逐步填充）。
- `protocol/`：客户端输入指令与服务端同步消息契约。

### 3.2 `apps/server`（严禁引入 Three.js / React）
- `auth/`：注册、登录、会话校验与 PostgreSQL 连接池封装。
- `rooms/world-room.ts`：房间创建/加入/房间码映射、固定帧率权威循环、快照序列化回传。
- `systems/`：按职责拆分的独立模拟系统（初期仅做玩家移动校准、基础物品/背包操作校验，后续按阶段逐个叠加建造、航行、采集、战斗系统）。

### 3.3 `apps/client`（3D 渲染、UI、本地存储三分）
- `storage/`：IndexedDB 世界存档读写与 `.drift.json` 导入导出。
- `net/`：HTTP 认证客户端 + Colyseus 房间连接 + 自动快照落盘。
- `stores/`：Zustand 状态桥接层（隔离 React UI 与 Three.js 引擎）。
- `engine/`：
  - `scene-manager.ts`：Three.js 渲染循环、光照与基础天空。
  - `ocean-renderer.ts`：基础动态海面。
  - `terrain-renderer.ts`：基于 `shared/world` 种子算法渲染程序化岛屿地形。
  - `construct-renderer.ts`：基于 `InstancedMesh` 渲染木筏/基地网格方块。
  - `player-controller.ts`：第一人称角色操控、本地移动预测与远程玩家插值。
- `ui/`：React 覆盖层（极简登录、世界与房间大厅、基础背包/快捷栏测试界面）。

---

## 4. 关键技术约定（防返工底线）

1. **木筏局部坐标系与海浪分离**：所有船上移动与网格建造均在船只局部坐标系下计算，海浪起伏仅作视觉表现，避免联机抖动与物理穿模。
2. **前后端共用地形生成纯函数**：地形高度、岛屿中心与半径的纯计算函数写在 `packages/shared/src/world/`，客户端负责把高度场转成 Mesh，服务端直接查同一个函数做碰撞或资源点校验，零同步开销。
3. **参数集中配置、随时可调**：角色身高、移动速度、方块边长、视野距离、基础属性等全部收拢到 `packages/shared` 的单一常量配置中，方便边玩边按体感实时微调。

---

## 5. 部署架构（就绪状态）

- 2C2G 云主机 + Docker Compose 运行 `postgres:16-alpine` + `drift-server` + 反向代理托管前端静态产物并提供 HTTPS。
- 发版与部署脚本骨架已预置在 `deploy/` 目录，随地基完成后即可直接上线联机测试。
