# 浮木（Drift）— 游戏 UI/UX、首包版本机制与控制设置设计方案

> 基于 GitHub 开源 Three.js 生存游戏与《Raft》《Subnautica》《Valheim》实战 UI 调研整理。

---

## 1. 为什么当前前端必须彻底重做？

当前 Step 1 前端存在 3 个结构性问题，导致它看起来像“暗黑 SaaS 表单后台”而不是游戏：
1. **网页文档流布局**：顶部提示条 + 居中大圆角 `.panel` 卡片 + 表单网格，没有全屏游戏世界观。
2. **典型 AI 模板配色**：深蓝灰卡片叠加青色圆角按钮，缺乏海风、阳光、漂流木、航海仪表的游戏质感。
3. **缺少游戏状态机**：没有 Title Screen（主菜单）→ World Modal（存档/联机）→ In-Game HUD（叠加 3D 视口）→ Pause Menu（ESC）→ Settings Modal（多标签设置）的标准游戏导航流。

---

## 2. GitHub 与标杆游戏调研结论

参考开源项目（`jojin1709/island-survival-3d-`、`StarKnightt/island`、`Sameer-Bagul/web-mine-craft`、`PrismarineJS/prismarine-web-client`、`voxelize`）及《Raft》《Valheim》《Subnautica》：

1. **DOM-Over-Canvas 分层架构**：
   - 底层：`100vw × 100vh` 全屏 `<canvas>`（主菜单就是活的海面与漂流木筏镜头，进房无缝切入玩家视角）；
   - 上层：React UI 覆盖层（游玩时根节点 `pointer-events: none`，仅交互控件开启 `pointer-events: auto`）。
2. **主菜单原则（Raft / Valheim 范式）**：
   - 无边框/轻暗角，标题与主菜单靠左侧纵向排布，一眼看清主入口：**继续漂流 / 新建世界 / 加入房间 / 游戏设置 / 切换账号**；
   - 存档列表、创建世界、输入房间码、登录注册均作为干净的**二级浮层弹窗**弹出，不把主屏填满表单。
3. **视觉材质（海洋阳光 × 漂流木 × 航海黄铜）**：
   - 背景：明亮通透的晴空海面，而不是压抑的纯黑夜色；
   - 面板底色：深海木炭半透明底（`rgba(12, 24, 34, 0.86)`）+ 利落 `2px–4px` 边角 + 漂流木暖沙/黄铜描边（`#d8b26e` / `rgba(216, 178, 110, 0.35)`）+ 高对比海盐白正文（`#f3f7fa`）；
   - 严禁大圆角 SaaS 卡片、严禁紫色渐变、严禁用 emoji 充当功能图标（全部使用简洁线性 SVG 图标）。
4. **游戏内 HUD 与 ESC 暂停流**：
   - 游玩时保持极简：中心准星 + 底部 1–8 快捷栏 + 左下角精简状态条 + 右上角可收起的轻量房间码角标；
   - 按 `ESC` 释放 Pointer Lock 并呼出半透明暂停菜单（继续游玩 / 联机成员与房间码 / 立即保存 / 游戏设置 / 返回主菜单）。

---

## 3. 极小首包 + 缓存更新 + 版本强校验架构

### 3.1 首包拆包（Vite + Nginx）
- **Boot Shell（首包目标 < 25KB gzip）**：仅包含启动器、版本校验接口请求、加载进度条与极简状态提示；
- **异步主包**：`ui-app`、`three-engine`、`colyseus-net` 全部通过 `manualChunks` + 动态 `import()` 懒加载，下载进度实时回显在启动页进度条上；
- **HTTP 缓存策略（`deploy/nginx.web.conf`）**：
  - `index.html` 与 `/version.json`：`Cache-Control: no-store, no-cache, must-revalidate`；
  - `/assets/*`（带内容 hash）：`Cache-Control: public, max-age=31536000, immutable`；
  - 未来 `/game-assets/*`（GLB 模型、贴图、音效）：统一附带 `?v=<ASSET_VERSION>` 并走 Cache API 持久化缓存，版本变更自动清理旧桶。

### 3.2 版本强校验闭环（发版与联机绑定）
- `@drift/shared` 定义：
  - `APP_VERSION`（应用版本号，如 `0.2.0`）
  - `PROTOCOL_VERSION`（联机协议版本号，整数递增）
  - `WORLD_SCHEMA_VERSION`（存档结构版本号，整数递增）
- **启动校验**：客户端启动时拉取 `GET /api/version`（附带 `?t=Date.now()` 防缓存），若服务端 `appVersion !== APP_VERSION` 或 `protocolVersion !== PROTOCOL_VERSION`，展示「发现新版本」全屏阻塞更新卡，点击「立即更新」清理旧缓存并重载最新包体。
- **房间校验**：
  - `WorldRoom.onAuth` / `onCreate` 校验客户端携带的 `clientVersion` 与 `protocolVersion`，不匹配直接返回 `426 Upgrade Required`（语义错误码）拒绝加入；
  - 服务端更新发版后，在线房主需退出地图更新客户端；重新进入本地存档时自动运行 `migrateWorldSnapshot()` 将存档升至最新 `WORLD_SCHEMA_VERSION` 并写回 IndexedDB，随后开房，仅同版本好友可加入。

---

## 4. 游戏设置与键位系统数据契约

配置文件存入 `localStorage`（key: `drift_user_settings_v1`），并由 `@drift/shared` 定义默认契约：

```ts
export interface ControlSettings {
  mouseSensitivity: number;    // 0.1 ~ 3.0，默认 1.0
  cursorSensitivity: number;   // 0.1 ~ 3.0，默认 1.0
  lookSensitivity: number;     // 0.1 ~ 3.0，默认 1.0
  toggleSprint: boolean;       // false = 按住加速，true = 切换加速
  toggleCrouch: boolean;       // false = 按住下蹲/下潜，true = 切换下蹲/下潜
}

export interface KeyBindings {
  moveForward: string;   // 'KeyW'
  moveBackward: string;  // 'KeyS'
  moveLeft: string;      // 'KeyA'
  moveRight: string;     // 'KeyD'
  sprint: string;        // 'ShiftLeft'
  crouchDive: string;    // 'ControlLeft'（陆地下蹲 / 水中下潜）
  jumpSwimUp: string;    // 'Space'（陆地跳跃 / 水中上浮）
  primaryAction: string; // 'Mouse0'（操作一 / 左键）
  secondaryAction: string; // 'Mouse2'（操作二 / 右键）
  interact: string;      // 'KeyE'
  rotate: string;        // 'KeyR'
  mirror: string;        // 'KeyZ'
  remove: string;        // 'KeyX'
  dropItem: string;      // 'KeyQ'
  hotbar1: string;       // 'Digit1'
  hotbar2: string;       // 'Digit2'
  hotbar3: string;       // 'Digit3'
  hotbar4: string;       // 'Digit4'
  hotbar5: string;       // 'Digit5'
  hotbar6: string;       // 'Digit6'
  hotbar7: string;       // 'Digit7'
  hotbar8: string;       // 'Digit8'
}
```

设置面板提供 4 个页签：**控制（灵敏度 + 切换开关） / 键位绑定（点击监听新键 + 冲突高亮 + 恢复默认） / 画面与音频（FOV、画质、音量预留） / 版本与账号**。
