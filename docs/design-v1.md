# 浮木（Drift）— 第一阶段开发设计稿（V1 最小完整闭环）

> **阶段定位**：完成《浮木 / Drift》第一个可和朋友联机玩上数小时的完整闭环版本。做到“架构清晰、手感顺滑、存档安全、随时可迭代”。

---

## 1. V1 核心体验闭环

```text
登录账号 ─► 创建/加载本地世界 ─► 生成房间码邀请好友
    │
    ▼
2×2 初始木筏漂流 ─► 蓄力甩钩收集漂流物（木板/塑料/棕榈叶/木桶）
    │
    ▼
合成基础工具（钩爪/建筑锤/净水器/烤架/储物箱/木矛/收集网）
    │
    ▼
扩建木筏 & 维持饥饿/口渴 & 击退鲨鱼（可切换休闲模式）
    │
    ▼
自动定时同步世界快照回房主浏览器 IndexedDB（支持导出备份）
```

---

## 2. 核心数据模型设计（`packages/shared`）

### 2.1 世界存档结构（`WorldSnapshot`）

存档保存在房主浏览器 IndexedDB，同时作为房主建房上传、服务端定期回传的标准协议格式：

```ts
export interface WorldSnapshot {
  schemaVersion: 1;
  worldId: string;           // UUID
  name: string;              // 世界名称，如 "周末浮木基地"
  worldSeed: number;         // 预留给 V2 岛屿/生态生成
  mode: 'standard' | 'chill';// standard=有鲨鱼啃咬, chill=休闲基建
  createdAt: number;
  updatedAt: number;
  dayTime: number;           // 昼夜循环进度 [0, 1)
  constructs: ConstructData[]; // V1 仅含 constructs[0]（主木筏）
  players: Record<string, PlayerSaveData>; // key 为 userId
}

export interface ConstructData {
  id: string;
  blocks: Record<string, BlockData>; // key 为 "x,y,z" 局部整数坐标
}

export interface BlockData {
  typeId: string;            // 对应 BlockRegistry，如 "foundation", "storage_box"
  rotation: 0 | 1 | 2 | 3;   // 90度步进朝向
  hp: number;
  meta?: Record<string, unknown>; // 扩展数据：箱子物品、净水器/烤架状态等
}

export interface PlayerSaveData {
  userId: string;
  username: string;
  position: { x: number; y: number; z: number };
  hp: number;                // 0 ~ 100
  hunger: number;            // 0 ~ 100
  thirst: number;            // 0 ~ 100
  inventory: (InventorySlot | null)[]; // 固定 20 格（前 8 格为底部快捷栏）
}

export interface InventorySlot {
  itemId: string;
  count: number;
  durability?: number;
}
```

### 2.2 V1 最小内容清单（全部数据驱动）

#### 基础资源（6 种）
| ID | 名称 | 获取方式 |
| :--- | :--- | :--- |
| `plank` | 木板 | 海面漂流 / 木桶 |
| `plastic` | 塑料 | 海面漂流 / 木桶 |
| `palm_leaf` | 棕榈叶 | 海面漂流 / 木桶 |
| `scrap` | 废金属 | 木桶低概率掉落 |
| `raw_fish` | 生鱼 / 土豆 | 木桶掉落 / V1 简易垂钓 |
| `fresh_water` | 淡水 | 简易净水器产出 |

#### 核心工具与消耗品（6 种）
- `plastic_hook`（塑料钩爪）：蓄力抛物线抓取漂流物，有耐久。
- `build_hammer`（建筑锤）：切换建筑蓝图并在木筏局部网格放置/修复方块。
- `wooden_spear`（木矛）：近战击退啃咬木筏的鲨鱼。
- `cup`（塑料杯）：舀海水倒入净水器，或从净水器接取淡水饮用。
- `cooked_fish`（烤鱼）：在烤架烤熟后食用，大幅回复饥饿。
- `rope`（绳索）：2 个棕榈叶合成的基础中间材料。

#### 核心可建造方块（7 种）
- `foundation`（木筏地基）：扩建基础，必须与现有地基四邻接（`y = 0`）。
- `collection_net`（收集网）：建在 `y = 0`，自动截获漂流经过的垃圾，玩家靠近一键收取。
- `pillar`（木柱）& `upper_floor`（二层地板）：支持向立体空间扩展，体验搭小楼的乐趣。
- `purifier`（简易净水器）：放入木板燃料 + 倒入海水 → 定时产出淡水。
- `grill`（简易烤架）：放入木板燃料 + 生鱼 → 定时烤熟。
- `storage_box`（储物箱）：12 格多人共享储物空间。

---

## 3. 认证、房间与存档流转协议

### 3.1 HTTP 认证接口（Fastify）

- `POST /api/auth/register`：`{ username, password }` → 校验唯一性、scrypt 哈希入 SQLite → 返回 `{ token, user }`。
- `POST /api/auth/login`：`{ username, password }` → 校验密码 → 返回 `{ token, user }`。
- `GET /api/auth/me`：Header 携带 JWT → 返回当前登录用户信息。

### 3.2 房间生命周期（Colyseus）

1. **建房（Host）**：
   - 客户端从 IndexedDB 读取目标 `WorldSnapshot`（或调用 `createInitialWorld()` 新建）。
   - 调用 `client.create('world', { token, snapshot })`。
   - 服务端校验 JWT 与快照格式，分配 6 位易读房间码（如 `DRF-84K`），在内存注册 `roomCode -> roomId` 映射。
2. **加房（Peer）**：
   - 好友登录后输入房间码或打开分享链接 `?room=DRF-84K`。
   - 调用 `client.joinById(roomId, { token })`；若该 `userId` 在 `snapshot.players` 中已有记录则恢复其背包与坐标，否则出生在木筏中心并发放初始钩爪。
3. **自动存档回写**：
   - 服务端每 30 秒序列化当前权威房间状态为 `WorldSnapshot`，通过 `world_snapshot_sync` 发送给房主客户端写入 IndexedDB。
   - 房主点击「保存并退出」时，客户端发 `host_save_and_close`，服务端发送最终快照并等待房主 ACK 后关闭房间。
   - 若房主意外断线，房间保留 60 秒宽限期等待重连；期间也会向在线成员下发一次紧急备份快照。

---

## 4. 前端交互与视觉规范（简洁耐看）

- **画面风格**：明亮清爽的 **Low-Poly 海洋风**（天蓝渐变天空、带白色浪尖高光的低多边形海面、暖木色浮木与高对比度漂流物，保证漂流物一眼可见）。
- **操作映射**：
  - `WASD` 移动、`Space` 跳跃、`鼠标` 视角（Pointer Lock）。
  - `1 ~ 8` 切换快捷栏；左键使用工具/放置建筑/挥矛；右键在手持建筑锤时打开建造轮盘（或按 `B` 切换建筑类型），`R` 旋转朝向。
  - `E` 交互（开箱子、收收集网、放燃料/食物、捡近处漂流物）；`Tab` 打开背包与合成面板；`Esc` 暂停/复制房间码/手动保存导出。
- **HUD 克制原则**：左下角仅三条简洁状态条（血量/饥饿/口渴），底部居中 8 格快捷栏，右上角显示房间码、在线好友人数与“已保存”状态指示灯。

---

## 5. V1 分阶段开发里程碑（Vibe Coding 路线图）

每个 Milestone 都保证**可独立运行、可验证**，不攒大炸弹：

| 里程碑 | 核心交付内容 | 验收标准 |
| :--- | :--- | :--- |
| **M1 · 账号、存档与空房间** | SQLite 极简注册登录 + IndexedDB 世界增删改导 + Colyseus 建房/房间码加入 + 定时快照回写 | 两个浏览器分别登录，A 建房，B 输房间码进入，A 刷新后能从本地列表续玩 |
| **M2 · 海面、初始木筏与联机移动** | Three.js 动态海面 + 2×2 初始木筏渲染 + 第一人称移动与双人位置同步插值 | 两个玩家在木筏上互相看见对方走动、跳跃、转向流畅无抖动 |
| **M3 · 漂流物与钩爪收集** | 服务端漂流垃圾带生成 + 蓄力抛物线钩爪 + 背包与快捷栏 UI | 甩钩抓起漂流物进入背包，重登后背包物品依然保留 |
| **M4 · 网格建造与合成系统** | 建筑锤幽灵预览 + 地基/柱子/二层/收集网/储物箱放置与扣料 + 合成面板 + 多人共享箱子 | 两人协作把木筏扩建到 6×6 并搭出二层，互相从箱子存取物品 |
| **M5 · 生存循环与鲨鱼威胁** | 饥饿/口渴衰减 + 净水器/烤架工作循环 + 鲨鱼巡逻啃咬与木矛击退 + 休闲模式开关 | 跑通完整 Raft 生存闭环，打通 `deploy/` 一键上云与好友开黑 |
