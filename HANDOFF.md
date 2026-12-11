# Drift 角色替换交接 / HANDOFF

**2026-12-11 · 交给另一台开发机 · 模型替换仍为 [TEST]。**
选型为 C（Quaternius Ultimate Modular Men/Women）的偏卡通、低多边形方向。风格是克制的轻废土科技朋克，不做海员装、厚重肩甲或默认防具。基础形象仅贴身 T 恤、简单长裤、鞋。不要恢复已在 `7400fd5` 回退的旧试衣间。

## [TEST] 整套替换预览（替代下方拼接原型）

- 直接加载同一组 Quaternius Casual 的男女完整 GLB：头脸、头发、颈肩、躯干、手、裤装和鞋都用同一套源网格与蒙皮，不再把新头拼到 Drift 的旧身体上。
- 沿用 Drift 步态、脚底 IK、手臂动作和游戏交互，将原动作转换到源模型骨骼。道具连接同源手部；第一人称不画头颈，游泳隐藏躯干。基础装扮只展示实际模型，不再用换色假装换款。
- 普通链接与正式构建继续用原样。此版只在回环开发链接加 `?avatar-test=1` 时运行；不涉及碰撞、物理、后端数据或发版。

## 快速接手和复现

1. 在另一台开发机现有 Drift 仓库确认工作区干净，正常 `git pull --ff-only origin main`。不用创建分支。
2. 需要重装依赖时运行 `pnpm install --frozen-lockfile`；运行 `pnpm --filter @drift/shared build`。
3. 原本机预览已运行时直接用它。需要新机启动时，分别开两个终端（不要连生产库）：
   ```sh
   CORS_ORIGIN=http://127.0.0.1:5173 pnpm dev:server
   VITE_API_URL=http://127.0.0.1:2567 pnpm --filter @drift/client exec vite --host 127.0.0.1 --port 5173 --strictPort
   ```
4. 开 [5173 角色测试](http://127.0.0.1:5173/?avatar-test=1)。**游戏设置 → 开发者调试 → 动作**可切男女、播放动作；**左上角账号名 → 我的角色**可试发型、头饰、上衣、裤装、鞋、头部与肩宽，并保存后刷新验证。实际开局用空手/持物各低头检查一次。普通 URL 不启用 C 模型；仅 Vite DEV + 本机 loopback + 显式参数时启用。
5. 实拍：[站立、冲刺、下蹲、跳跃、划水](docs/character-handoff/actions.jpg) · [账号外观和实际开局低头](docs/character-handoff/in-game.jpg)。截图取自 Mac 上原有 5173，早于远端字体合并。

## 代码和素材位置

| 路径 | 职责 |
| --- | --- |
| `apps/client/src/engine/player-asset.ts` | 现有角色组装和 AvatarDNA 更新时接入本机试验，保留动作、原骨骼、抓握挂点和权重顺序。 |
| `apps/client/src/engine/avatar-test-enabled.ts`、`wasteland-test-fixture.ts` | 测试门禁、真实 C 组头脸/头发挂到现有头关节；衣着在 Drift 原有蒙皮上按区域切分和着色；试装帽子只改显示。定视觉身高男 1.80 m、女 1.70 m，不改角色碰撞或权威身高。 |
| `apps/client/src/engine/__fixtures__/character-test/` | 实际加载的精简男女 head GLB、授权说明。模型不放 Vite public，不进入正式包。 |
| `docs/character-handoff/reference/` | 本轮实际使用的 CC0 上游 Casual 原始 GLB 可供下一步复用身体/衣服；在文档目录，不被游戏加载。 |
| `apps/client/src/ui/CharacterEditor.tsx`、`character-editor.css`、`stores/account-character-store.ts` | 每个账号只有一份外观。编辑草稿和保存分开；本机假账号按账号键存在当前浏览器；正式账号走独立 API。TEST 之外未启用的试装模型不冒充正式选项。 |
| `packages/shared/src/types/account-character.ts`、`apps/client/src/net/api.ts` | 复用 AvatarDNA，按外观字段白名单校验与限制微调范围，不接受装备、属性或客户端指定的账号身份。 |
| `apps/server/src/auth/db.ts`、`auth/routes.ts`、`rooms/world-room.ts` | 账号表增加可空外观 JSONB；鉴权 GET/PUT `/api/auth/character` 只读写 JWT 主体对应的一行；进房读取账号外观，未设置时保留旧世界外观回退路径。 |
| `apps/client/src/App.tsx`、`ui/{TitleMenu,GameModals,GameViewport,InventoryModal}.tsx` | 账号会话加载、我的角色入口、进房和角色/背包显示。 |

## 验证情况与边界

- 原 Mac 预览实测两种体型、站立、冲刺、下蹲、跳跃下落和划水；实际房间进房、锁定鼠标、低头见身体；本机账号保存、刷新恢复、切换性别，以及试装长袖。动作预览基于现有游戏渲染器，并不等于所有姿态已无穿模。
- 使用 Fastify 和隔离存储测试身份隔离、数据白名单、比例范围、老登录和房间恢复；没有对真实生产 PostgreSQL 或异机同步做实测。没有做部署、发版、生产迁移、正式世界存档变更。
- 本次不是完整 C 套装蒙皮替换。头脸与发型是真实 C 网格；身体、衣着和手保留 Drift 现有骨骼。发型试验是现有发网格的轮廓微调；衣着还是第一轮视觉原型，未做真实布料解算、全套独立网格、装备掉落或护甲。没有改变物品注册表、配方、属性、第一人称手或人物控制。
- 角色编辑器的基础服装是账号外观，不是装备。后续真正戴头盔、穿防护上衣、腿部护具应使用已有装备栏/冲突规则，单独叠加或遮挡基础服装；卸装备后恢复外观，绝不覆盖账号原始选择或把显示信息写成装备库存。

## 建议另一台电脑的修改顺序

1. 从附带的 Casual 原始 GLB 拆出头、上衣、裤、鞋。Quaternius 原模型约 51 个关节，Drift 主身约 13 个关键蒙皮节点，静止姿势也不同，不能简单改骨名或把原动画复制进来。先验证一套完整上衣的腋下、肩肘、腰臀和抬腿，再扩大部件库。
2. 保留 Drift 的动作和脚底 IK。若继续用源网格原权重，先离线统一坐标轴/身高和绑定姿势，再用共同坐标系的骨骼旋转差（现姿势相对静止姿势）驱动源骨骼，转换回源骨骼父空间；不要直接复制局部旋转。第一人称保留现有共用手及抓握挂点，检查短袖/长袖袖口。
3. 复测两体型正、侧、背和第一人称：站、走、跑、跳/落地、深蹲/低洞通过、游泳与潜水、抓握/木工锤；检查头颈连接、脚底贴地、袖口、帽发冲突。正式化前在测试 PostgreSQL 用两个账号和两个浏览器走完保存、退出重登和新旧存档。
4. 继续限制微调，并优先固定男 1.80 m、女 1.70 m 的视觉基准。不要借机调整权威胶囊、攻击/判定距离或物理；模型审核完成再决定哪几件进入正式外观和装备。

## 素材来源与测试

- Quaternius 官方 [Ultimate Modular Men](https://quaternius.com/packs/ultimatemodularcharacters.html) / [Ultimate Modular Women](https://quaternius.com/packs/ultimatemodularwomen.html)，CC0 1.0。此处的 GLB 转换取自 [公开预览镜像](https://github.com/trebeljahr/quaternius-showcase) 中 `public/glb/modular_{men,women}/Casual.glb`，源码引用和文件 SHA-256 随附。派生头部使用源 GLB 的 head primitive、材质、节点变换，剔除 skin、动画和其他网格。
- 验证命令：
  ```sh
  pnpm build
  pnpm typecheck
  node --test apps/client/test/*.test.mjs apps/server/test/*.test.mjs packages/shared/test/*.test.mjs
  (cd apps/server && pnpm exec tsx --test test/*.test.ts)
  git diff --check
  ```
- 正式产物检查：`apps/client/dist` 应无 `men-head.glb`、`women-head.glb`、试验路径与试验角色标签。未改变发布版本或发布流程。
- 合并远端字体和道具图标更新（`844f2c4`）后，Mac 上完整构建与类型检查通过，客户端/服务端/共享模块 153 项 JS 测试及 33 项服务端 TS 测试全部通过；正式前端产物不含 [TEST] 角色路径或 GLB，原 5173 保持在线。部署脚本的 Linux 测试依赖 `flock`，Mac 未验证，交由 CI，不执行部署。
