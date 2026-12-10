# 浮木（Drift）— 第一阶段架构设计（V1 不过度设计版）

> **设计目标**：用最克制的工程复杂度，跑通“基础登录 → 浏览器存档建房 → 多人联机 Raft 生存建造 → 快照回写本地”的完整闭环，同时为 V2+（岛屿探索、自动化、废品机械师载具、群系海域）预留干净的扩展接缝。

---

## 1. 核心架构决策：为什么这样选？

### 1.1 世界存档放在用户浏览器（IndexedDB）+ 服务端无状态内存房间

这是一个**非常适合轻量联机与持续 Vibe Coding 的高性价比架构**：

- **房主即存档持有者**：房主浏览器通过 IndexedDB 存储多个世界存档（同时支持一键导出/导入 `.drift.json` 文件，方便备份或发给朋友接棒开服）。
- **服务端只做“游玩期间的权威裁判”**：
  1. 房主登录后点击「创建房间」，选择「新建世界」或「加载本地存档」。
  2. 客户端将 `WorldSnapshot`（几十 KB 左右的 JSON）发给服务端，服务端在内存中创建 Colyseus `WorldRoom` 实例并反序列化出房间状态。
  3. 好友登录后通过 6 位房间码或链接加入，所有玩家的操作（移动、钩爪、放置方块、开关箱子）均由服务端校验并广播增量状态。
  4. 服务端每 30 秒（以及在房主点击保存 / 房主离开前）将最新 `WorldSnapshot` 推送回房主客户端，房主浏览器静默写入 IndexedDB。
- **为什么不过度设计**：
  - 服务端不需要维护庞大的世界数据库、定时冷备份、对象存储或跨区同步。
  - 一台极低配的单核/双核云主机就能稳定承载多个好友房间，几乎零运维成本。
  - **容错兜底**：服务端也可以把最新快照发给房间内所有已登录成员做“副档缓存”（标记为 `isBackup: true`），万一房主断电或浏览器清缓存，其他朋友也能一键恢复世界。

### 1.2 基础注册登录：极简 SQLite + JWT

V1 不引入第三方 OAuth、短信验证、邮件找回或独立认证服务：

- **存储**：服务端本地单文件 SQLite（`data/auth.db`），V1 仅一张 `users` 表（`id`, `username`, `password_hash`, `created_at`）。
- **密码安全**：使用 Node.js 内置 `crypto.scrypt` 加盐哈希，零额外 C++ 编译依赖风险。
- **会话机制**：登录后签发 JWT（有效期 7 天），HTTP 接口走 `Authorization: Bearer <token>`，Colyseus 房间连接时通过 `onAuth(token)` 校验身份并绑定 `userId` / `username`。
- **意义**：有了稳定 `userId`，玩家在某个世界里的背包、位置、生存状态才能在下次重连时精确恢复，不会因为换浏览器或断线重连变成“新人”。

### 1.3 全栈 TypeScript Monorepo 分层

```text
packages/shared   ──► 唯一真相源：类型、协议消息、数据注册表、存档 Schema & 迁移
apps/server       ──► Fastify (Auth API) + Colyseus (WorldRoom 内存模拟) + SQLite (仅账号)
apps/client       ──► Vite + Three.js (3D 渲染) + React (HUD/菜单) + Zustand + IndexedDB
deploy/           ──► Docker 镜像、Compose 编排、发版与部署脚本
```

---

## 2. 客户端与服务端内部模块划分

### 2.1 `packages/shared`（零外部运行时依赖）

- `types/`：`WorldSnapshot`、`ConstructData`（木筏浮体）、`BlockInstance`、`PlayerState`、`InventorySlot`。
- `registries/`：
  - `items.ts`（物品定义：堆叠上限、图标标识、用途标签）
  - `recipes.ts`（合成配方：输入材料、产出、解锁条件）
  - `blocks.ts`（建筑方块：地基、收集网、净水器、烤架、储物箱、围栏等）
  - `loot.ts`（海面漂流物生成权重与木桶掉落表）
- `protocol/`：客户端发往服务端的 Action 类型（如 `place_block`、`throw_hook`、`craft_item`）与服务端下发事件类型（如 `world_snapshot_sync`、`toast_notice`）。
- `world/`：初始 2×2 木筏工厂函数、存档校验与 `schemaVersion` 迁移器。

### 2.2 `apps/server`（纯逻辑，零 Three.js）

- `auth/`：`/api/auth/register`、`/api/auth/login`、`/api/auth/me` 与 SQLite 封装。
- `rooms/world-room.ts`：Colyseus 房间生命周期管理（校验房主加载的快照、房间码映射、15~20Hz 固定步长模拟循环、定时回传快照）。
- `systems/`（每个系统职责单一，均接收房间状态与 `dt`）：
  - `drift-system.ts`：生成并推动海面漂流垃圾带，检测收集网自动截获。
  - `raft-grid-system.ts`：网格占位校验、连通性检查、放置/拆除与扣料。
  - `hook-system.ts`：钩爪投掷判定与漂流物捕获结算。
  - `survival-system.ts`：饥饿、口渴、生命值衰减、净水/烤制进度与吃喝恢复。
  - `shark-system.ts`：鲨鱼巡逻、随机啃咬边缘地基与击退逻辑（受房间难度开关控制）。

### 2.3 `apps/client`（渲染、UI、本地存档三分）

- `storage/world-db.ts`：封装 IndexedDB（轻量库 `idb` 或原生封装），管理本地世界列表、自动保存写入、JSON 导入/导出。
- `net/`：封装认证 HTTP 客户端与 Colyseus WebSocket 连接、断线重连和快照回写监听。
- `stores/`：Zustand Store，作为 `net/`、`engine/`、`ui/` 之间的唯一状态桥接层。
- `engine/`：
  - `scene-manager.ts`：Three.js 渲染循环、光照、天空盒、昼夜基础色温。
  - `ocean-renderer.ts`：Gerstner Wave 着色器海面（纯视觉波浪）。
  - `raft-renderer.ts`：基于 `InstancedMesh` 渲染木筏网格方块 + 放置幽灵预览（Ghost Preview）。
  - `entity-renderer.ts`：其他玩家模型插值、漂流物、钩爪抛物线与绳索、鲨鱼。
  - `input-controller.ts`：第一人称 Pointer Lock 视角、WASD 移动（本地预测 + 服务端校准）、快捷栏切换。
- `ui/`：React 覆盖层（登录页、世界列表与联机大厅、底部快捷栏、背包/合成面板、箱子面板、暂停/导出存档菜单）。

---

## 3. 关键技术坑点与 V1 务实解法

| 潜在痛点 | 过度设计做法（V1 避免） | V1 务实解法 |
| :--- | :--- | :--- |
| 海浪导致建造错位/晕 3D | 引入全物理刚体浮力引擎（Rapier/Cannon）实时解算木筏倾斜 | 所有逻辑在**木筏局部静态网格坐标系**计算；视觉上只让海浪波动并给木筏叠加极轻微的整体视觉摇曳 |
| 多人同步延迟卡顿 | 自研完整客户端回滚（Rollback Netcode） | 服务端 20Hz 状态同步 + 客户端对远程玩家与漂流物做 100ms 线性插值 + 本地玩家移动轻量预测 |
| 美术资源阻塞开发 | 先外包/自建几十个精细 PBR 3D 模型 | V1 全程用 **Three.js Low-Poly 程序化几何体**，每个方块/道具按 ID 映射一个构建函数，后期无缝替换 `.glb` |
| 房主突然关网页丢进度 | 做复杂的服务端全量持久化同步 | 服务端每 30 秒推送快照给房主写入 IndexedDB；房主主动退出时触发一次强制同步；同时支持手动导出 `.drift.json` |

---

## 4. 为未来玩法（V2~V4）预埋的三个轻量接缝

为了不推倒重写，V1 只需要在数据结构上多花 5% 的心思，不做任何提前实现：

1. **木筏抽象为 `Construct`**：存档中用 `constructs: ConstructData[]` 而不是写死单一 `raft`，未来做废品机械师的“可驾驶船 / 机械载具 / 多木筏”时直接复用。
2. **方块支持 `meta` 组件扩展位**：每个已放置方块带 `meta?: Record<string, unknown>`，V1 用于存箱子物品、净水器进度；未来可直接扩展为轴承角度、信号连接口、电力节点。
3. **世界携带 `seed` 字段**：V1 虽然只有无尽海面，但存档创建时即生成 `worldSeed: number`，未来 V2 引入 Minecraft 式程序化岛屿和 V4 生态群系时，老世界可直接基于种子生成海域内容。

---

## 5. 部署与持续发版架构

- **前期单机一体部署（最省心）**：
  - 一台 2C2G 云服务器 + Docker Compose + Nginx/Caddy（自动 HTTPS/WSS）。
  - Nginx 托管 `apps/client/dist` 静态资源，并将 `/api/*` 和 `/ws`（Colyseus）反向代理到 `apps/server` 容器。
  - SQLite `auth.db` 挂载到宿主机持久化目录，重启/发版不丢账号。
- **后续演进**：前端可随时迁到 Cloudflare Pages / Vercel，服务端保持 Docker 部署不变。
