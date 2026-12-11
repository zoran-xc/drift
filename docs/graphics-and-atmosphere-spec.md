# 《浮木 / Drift》多层级光影、体积云、水体光学与低画质底线重构工程规约

> **文档定位**：本文件是面向 AI 编码执行者（ChatGPT / Codex 等）的**最高精度工程执行蓝图**。执行者必须严格按本文档的架构契约、数学公式、文件路径、参数表与验收标准分阶段推进，不得擅自降级目标、跳过校验或臆造替代方案。

---

## 0. 执行红线与强制工程契约（开始前必读）

修改任何代码前，必须先阅读仓库根目录的 `AGENTS.md`，以及 `docs/lighting.md`、`docs/maritime-clouds.md`、`docs/visual-lod.md`、`docs/world-gen/02b-foliage-and-vegetation-spec.md`。

1. **四层架构红线**：
   - `packages/shared`：纯 TypeScript 类型、常量、预设解析与配置迁移，**零外部运行时依赖**（严禁引入 `three` / `react`）。
   - `apps/client/src/engine/`：仅负责渲染与视觉表现，**绝对禁止修改权威物理、浮力、波高模拟（`packages/shared/src/world/ocean.ts`）或联机协议**。
   - `apps/client/src/ui/`：严禁直接操作 Three.js 对象，必须通过 `stores/settings-store.ts` 与既有桥接层通信。
2. **TypeScript 与性能纪律**：
   - 开启 `strict: true`，**严禁新增 `any`**；
   - 单个源码文件尽量不超过 300 行，超过 400 行必须按职责拆模块；
   - 严禁在每帧 `update()` / `render()` 中频繁 `new THREE.Vector3()`、`new THREE.Color()` 或创建材质/几何体；
   - 所有新增 `WebGLRenderTarget`、`DataTexture`、`Data3DTexture`、`BufferGeometry`、`ShaderMaterial` 必须在对应类的 `dispose()` 中完整释放，禁止 WebGL 资源泄漏。
3. **开源协议红线**：
   - 借鉴 Minecraft 光影（Photon、Bliss、Complementary、BSL、Iris/OptiFine）与 3A 图形论文（Guerrilla Nubis、Frostbite Hillaire、Wrenninge/Oz、Kaplanyan/Toksvig、Ignacio Castaño）的**数学公式与工程架构**；
   - **严禁直接复制任何非 MIT 协议的第三方 GLSL 着色器源码或贴图资产**，全部由本项目自研实现。
4. **分阶段执行与验证门禁**：
   - 严格按 `Phase 1 → Phase 6` 顺序执行；
   - 每完成一个 Phase，必须运行 `pnpm typecheck` 与相关单元测试，确保零类型错误、旧本地存储设置无损兼容。

---

## 1. 当前代码库问题根因诊断（基于实测源码）

执行者必须针对以下已定位的精确根因进行修复，不得治标不治本：

### 1.1 最低画质（`low` / 流畅档）海面露出三角形与规律噪点
- **三角形硬切面根因**：`apps/client/src/engine/scene-manager.ts` 在 `quality === 'low'` 时禁用 FFT 水面并回退至 `OceanRenderer`（`ocean-renderer.ts` + `ocean-shaders.ts`）。`ocean-renderer.ts` 将 `QUALITY_SEGMENTS.low` 设为 `48`（覆盖 440m），且 `ocean-shaders.ts` 第 124 行使用：
  ```glsl
  vec3 geom = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
  ```
  对线性插值的 `vWorldPos` 求屏幕空间偏导会得到**逐三角形恒定的硬平面法线（Flat Shading）**，导致低画质海面直接露出巨大三角形切面。
- **规律噪点与闪烁根因**：
  - `ocean-shaders.ts` 在 `low` 档令 `uRippleDetail = 0`，仅剩 2 条固定方向的平面正弦波叠加，产生规律菱形/网格干涉纹；
  - `ocean-renderer.ts` 的 `createSurfaceNoise()` 仅为 `128×128` 固定周期值噪声，单次无旋转平铺采样在远处产生明显规则重复块；
  - 缺少法线方差高光抗锯齿（Specular AA），低分辨率像素下产生高光闪烁噪点。

### 1.2 全局光影未建立基调、云层与树叶观感差
- **完全缺失动态天空 IBL（`scene.environment`）**：引擎全程未调用 `PMREMGenerator`，`scene.environment` 为空。所有 `MeshStandardMaterial`（木筏、角色、树叶、漂流物）仅靠 `HemisphereLight + DirectionalLight + fillLight` 照亮，缺乏环境镜面反射与天光色反弹，材质发灰像塑料。
- **天空、雾、水面与前景大气未耦合**：`sky-dome.ts` 使用硬编码 RGB 线性插值；`marine-mist.ts` 仅在 `seaFog > 0` 时工作；前景物体走 Three.js `FogExp2`，缺少统一的 Rayleigh + Mie 航空透视与太阳前向散射，景深氛围断裂。
- **多层级云层体量感不足**：
  - `cloud-noise.ts` 的 3D 噪声纹理仅 `40×40×40`，边缘侵蚀模糊；
  - `cloud-shader.ts` 中的 `middleClouds`（中层云）与 `upperClouds`（高层卷云）为无太阳方向光照、无黄昏染色、无相位散射的平涂贴片；
  - `convective-volume.ts` 仅做单次指数衰减，缺少**双瓣 Henyey-Greenstein 相位函数**（银边透光）、**多散射能量近似**（防止云底发死黑）与 **Beer-Powder 边缘效应**；低步数下使用普通 `hash(gl_FragCoord.xy)` 抖动产生颗粒噪点。
- **树叶与植被未接入统一光影基调**：现有 `held-plant-fiber-model.ts` 及后续岛屿植被尚未统一接入球面法线转移、冠内 AO、逆光叶背次表面透光（SSS）、云影调制、动态天空 IBL 与统一航空透视。

### 1.3 水体折射重影、水面底部深海显示、俯仰角异常与入水过渡问题
- **水下与半浸水物体重影（Ghosting / Double-Vision）根因**：
  1. `water-optics-pass.ts` 捕获不透明场景 `uOpticsScene`/`uOpticsDepth` 时，水上和水下物体全在同一张无裁剪缓冲中。`water-optics.ts` 的 `opticsRefraction()` 仅做单次线性偏移 `travel = min(.90, straightDepth / penetration)`，折射 UV 极易采到**水面以上的空气物体像素**，且 `errorInTexels > 1.4` 时硬切回 `straightUV`，造成“水面之上本体 + 水面折射错位影”的**双轮廓重影**；
  2. `underwater-pass.ts` 第 88–93 行和第 99–103 行对半月弯液面（`meniscus`）与湿润镜头（`wetLens`）做**不检查深度不连续**的双方向固定偏移混合：
     `(texture2D(uColor, vUv + bend + blur) + texture2D(uColor, vUv + bend - blur)) * 0.5`
     直接把前景物体（木筏/手臂/漂流物）和远景按 50%/50% 错位叠加，产生明显双影重影；
  3. 当相机靠近水线激活 `UnderwaterPass` 时，已经经过 `opticsRefraction()` Beer-Lambert 吸收的水下区域若被 `wetSide` 误判叠加，会被 `UnderwaterPass` **二次水下吸收与二次散射**，导致重影与亮度跳变。
- **不同俯仰角（Pitch）/ 侧倾角（Roll）水线判定崩坏根因**：
  - `waterline-mask.ts` 第 62–77 行写死了：
    ```glsl
    if (wetAt(0.) > .5) { ... }
    ```
    它**假设水永远只在屏幕最底端 `y = 0`、空气永远在屏幕上方**！当相机在水面附近**大角度俯视（Pitch 极低）**、**仰视且波峰从上方盖过镜头**、或**船体/视角倾斜**时，屏幕底端可能在空气中而上方/侧边在水中，导致 `edge` 直接归 `0` 或瞬间跳变到 `1`，画面剧烈闪烁穿帮。
- **水面底部（水下仰望）深海视觉失真根因**：
  - `underwater-surface.ts` 的斯涅尔窗（Snell's Window）仅混合了一段硬编码的假蓝渐变，未接入真实大气天空、云层透射与太阳方向散射；
  - 临界角之外的**全内反射（TIR）区域**仅使用 `body * (0.20 + 0.36 * crestLight)`，缺乏按反射光线方向计算的**深海垂直暗度梯度**（越往下越深邃暗蓝黑、近水平偏青绿），也未与水下深海背景雾平滑衔接，导致不同仰角下水面底部像一层生硬塑料膜，甚至在远海露出刺眼亮边。
- **水面上 → 水面下过渡过程断裂根因**：
  - `scene-manager.ts` 第 525 行在靠近水面时突然从“主画布直接渲染（带 MSAA）”切换到“`UnderwaterPass` 离屏 `WebGLRenderTarget`（默认 `samples = 0`，无 MSAA！）”，导致一靠近水面**全屏抗锯齿瞬间消失、画面发糊并轻微闪跳**；
  - `camera.near = 0.1` 在相机紧贴水面 `±0.1m` 时裁切掉近处水面三角形，露出未着色的空气/水底空洞；
  - `hasDived` 状态机依赖固定点 `depth > 0.12`，与 `WaterlineMask` 实际位移网格不同步，浪峰拍打镜头时入水/出水频繁抖动。

---

## 2. 成熟社区与 3A 工业方案借鉴矩阵

| 子系统 | 借鉴标杆 | 在 Drift 中的落地实现 |
| :--- | :--- | :--- |
| **多层级设置架构** | Minecraft Iris/OptiFine `shaders.properties` 分组树 + 3A 预设覆写系统 | 顶层 4 档预设（`low/medium/high/ultra`）+ `custom` 标记，分 4 大折叠区块、15+ 独立可覆写子项（支持 `随画质` 继承与一键重置）。 |
| **低画质平滑海面** | Crest Ocean 解析波法线 + Kaplanyan/Toksvig Specular AA | 顶点着色器对 8 组 Gerstner 波 + 涌浪求精确解析偏导 `vWaveNormal`（禁用 `dFdx/dFdy` 面法线）；`256×256` 无缝梯度噪声双尺度黄金角旋转采样 + 高光方差抗锯齿。 |
| **全局光影与大气雾** | Sebastian Hillaire (Frostbite 2016) / Photon & Bliss 解析大气 + Three.js `PMREMGenerator` | 共享 `atmosphere-scattering.ts`（Rayleigh + Mie + 高度指数雾）；`dynamic-sky-ibl.ts` 节流烘焙 `scene.environment`；高/极致档复用 `CloudShadows` 做视线短步进体积雾与云隙丁达尔光柱。 |
| **多层级体积云** | Guerrilla Nubis（分布图与高度轮廓分离）+ Photon/Bliss + Wrenninge/Oz 多散射 | `64³` 3D 噪声 + `128×128` 2D 天气分布图；4 层独立海拔/厚度/透明度/风切云系；IGN 蓝噪抖动 + 双瓣 Henyey-Greenstein + 3-Octave 多散射 + Beer-Powder。 |
| **水体光学与入水过渡** | AAA 深度校验折射 + Snell's Window 物理全内反射 + 逐像素 2D 近平面水线分类 | 水面下折射严格剔除水上像素 + 深度感知水线弯液面消除重影；WebGL2 MSAA `RenderTarget` 消除切换闪烁；2D 全俯仰角水线判定；真实深海全内反射渐变 + 水下体积光束/焦散。 |
| **树叶与植被着色** | 《The Witness》Castaño Mipmap 覆盖率保持 + 树冠球面法线转移 + 次表面透光 | 统一 `foliage-lighting-hook.ts`（`onBeforeCompile`）：球面法线 + 冠内 AO + 逆光暖绿 SSS + 云影调制 + 动态天空 IBL + 航空透视 + `alphaToCoverage` + 边缘扩色。 |

---

## 3. 分阶段详细执行规范（Phase 1 → Phase 6）

---

### Phase 1：划清最低画质红线 & 重构低画质海面（彻底消灭三角形与规律噪点）

#### 1.1 最低画质（`low` / 流畅档）视觉底线契约（Quality Floor Contract）
- **允许降级**：较低渲染分辨率（`PIXEL_RATIO_CAP.low = 1.0`）、关闭实时实体阴影图、关闭 SSGI、使用解析波海面代替 FFT 水面、使用 2.5D 平滑云近似代替 3D Raymarching、降低粒子数与植被 LOD 距离。
- **绝对禁止（验收硬红线）**：
  1. 海面**禁止出现任何肉眼可见的三角形切面、棱角或硬折边**；
  2. 海面与云层**禁止出现规律菱形/棋盘格波纹、周期性平铺块或高光闪烁噪点**；
  3. 场景不能丢失昼夜/风暴基础氛围基调（仍须保留解析大气梯度、多层平滑云与低频天空 IBL）。

#### 1.2 代码修改清单
1. **`apps/client/src/engine/ocean-shaders.ts`**：
   - **彻底删除** `OCEAN_FRAGMENT_SHADER` 中 `vec3 geom = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));`。
   - **在 `OCEAN_VERTEX_SHADER` 计算精确解析波法线**：
     - 扩展 `addWave(..., inout vec2 grad)`：对每个波分量 $h_i = A_i(\sin\phi + \text{sharp}(\sin^2\phi - 0.5))$，累计水平偏导：
       $$\nabla h_i = A_i \cdot \vec{k}_i \cdot \cos\phi \cdot (1.0 + 2.0 \cdot \text{sharp} \cdot \sin\phi)$$
     - 同步累加近处短波、`crossing.yz`、`hurricane.yz` 的解析梯度；
     - 输出平滑插值属性 `varying vec3 vWaveNormal;`（计算 `normalize(vec3(-grad.x, 1.0, -grad.y))`）；
     - 在片元着色器中取 `vec3 geom = normalize(vWaveNormal); if (!gl_FrontFacing) geom = -geom;`。
   - **彻底消灭 `low` 档规律波纹与平铺**：
     - 废弃 `uRippleDetail == 0` 时的 2 条正弦波；
     - 改为基于 `uSurfaceNoise` 的**双尺度黄金角旋转域扭曲法线扰动**：
       - 第 1 层：`uv1 = (p + drift * 0.42) * 0.029`；
       - 第 2 层：使用旋转矩阵 `mat2(0.80, -0.60, 0.60, 0.80)` 旋转坐标并乘以非公约数比例 `0.067`，叠反向漂移 `-drift * 0.28`；
       - 从 `uSurfaceNoise.rg` 解码平滑切线扰动 `(rg * 2.0 - 1.0)`，结合轻微低频域扭曲混合，并在 `smoothstep(22.0, 115.0, dist)` 上平滑衰减到 0。
   - **加入高光抗锯齿（Specular AA）**：
     ```glsl
     vec3 dNdx = dFdx(N);
     vec3 dNdy = dFdy(N);
     float normalVariance = clamp(dot(dNdx, dNdx) + dot(dNdy, dNdy), 0.0, 0.25);
     float specRough = clamp(mix(0.08, 0.28, wind) + sqrt(normalVariance) * 1.4, 0.08, 0.85);
     float specPower = mix(220.0, 24.0, specRough);
     ```
     用 `specPower` 替代硬编码的 `pow(hdot, 680.)`，并乘以能量守恒归一化因子，消除远海亮点闪烁。
2. **`apps/client/src/engine/ocean-renderer.ts`**：
   - 调整 `QUALITY_SEGMENTS`：`{ low: 88, medium: 112, high: 160, ultra: 184 }`（保留原有中心密集重分布函数）；
   - 升级 `createSurfaceNoise()`：分辨率提升至 `256×256`，生成无缝平铺的 **2D 梯度噪声（Perlin/Gradient Noise）**：
     - `R, G`：平滑波纹梯度 `(dNx, dNz)` 编码到 `[0, 255]`；
     - `B`：低频海面深浅斑块；
     - `A`：高频白沫碎裂细节；
     - 启用 `LinearMipmapLinearFilter` 与 `anisotropy = Math.min(4, maxAnisotropy)`。

---

### Phase 2：构建 3A / Minecraft 光影级多层级图形设置系统

#### 2.1 共享配置契约（`packages/shared/src/config/settings.ts`）
扩展 `GraphicsQuality` 支持 4 档预设，并新增细粒度可覆写结构 `GraphicsAdvancedOverrides`（**完全兼容旧 `lighting` 字段与旧 localStorage**）：

```ts
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type ToneMappingProfile = 'realistic' | 'warm_cinema' | 'crisp_daylight';

export interface GraphicsAdvancedOverrides {
  // 大气与体积雾
  aerialPerspective?: boolean;
  volumetricFog?: 'off' | 'low' | 'high';
  // 多层级云层
  cloudQuality?: 'off' | 'fast' | 'medium' | 'high' | 'ultra';
  cloudLayers?: 'single' | 'multi';
  cloudShadows?: boolean;
  // 全局光照与氛围
  skyIbl?: 'off' | 'low' | 'high';
  indirect?: boolean;
  solarGlare?: boolean;
  toneProfile?: ToneMappingProfile;
  // 阴影与直射光
  shadowQuality?: 'off' | 'low' | 'medium' | 'high';
  raftShadows?: boolean;
  entityShadows?: boolean;
  // 海洋与水体光学
  oceanMode?: 'smooth_analytic' | 'fft_medium' | 'fft_high';
  waterOptics?: boolean;
  // 植被与树叶
  foliageQuality?: 'low' | 'medium' | 'high';
}

export type ResolvedGraphicsProfile = Required<GraphicsAdvancedOverrides>;
```

**4 档预设默认解析矩阵 `resolveGraphicsProfile(quality, overrides)`：**

| 配置项 | `low`（流畅） | `medium`（标准） | `high`（高画质） | `ultra`（极致） |
| :--- | :--- | :--- | :--- | :--- |
| `PIXEL_RATIO_CAP` | `1.0` | `1.5` | `2.0` | `2.0` |
| `aerialPerspective` | `true` | `true` | `true` | `true` |
| `volumetricFog` | `'off'` | `'low'`（8步） | `'high'`（16步） | `'high'`（24步） |
| `cloudQuality` | `'fast'`（2.5D平滑双采样） | `'medium'`（12步体积） | `'high'`（20步体积） | `'ultra'`（32步体积） |
| `cloudLayers` | `'multi'` | `'multi'` | `'multi'` | `'multi'` |
| `cloudShadows` | `false` | `true` | `true` | `true` |
| `skyIbl` | `'low'`（64px低频烘焙） | `'low'`（128px） | `'high'`（128px动态） | `'high'`（256px动态） |
| `indirect` | `false` | `false` | `true` | `true` |
| `solarGlare` | `false` | `true` | `true` | `true` |
| `toneProfile` | `'realistic'` | `'realistic'` | `'realistic'` | `'realistic'` |
| `shadowQuality` | `'off'` | `'medium'`（1024） | `'high'`（1536） | `'high'`（2048） |
| `raftShadows` / `entityShadows` | `false` / `false` | `true` / `true` | `true` / `true` | `true` / `true` |
| `oceanMode` | `'smooth_analytic'` | `'fft_medium'` | `'fft_high'` | `'fft_high'` |
| `waterOptics` | `false` | `true` | `true` | `true` |
| `foliageQuality` | `'low'` | `'medium'` | `'high'` | `'high'` |

- 保留原有 `resolveLighting(quality, overrides)` 导出函数不破坏既有调用与单测，内部委托给 `resolveGraphicsProfile()`。
- 在 `apps/client/src/stores/settings-store.ts` 中自动将旧存档 `graphics.lighting` 迁移合并至 `graphics.advanced`。

#### 2.2 客户端画面设置 UI（新建 `apps/client/src/ui/GraphicsSettingsPanel.tsx` 并接入 `SettingsModal.tsx`）
- 顶部显示 **整体画质预设**（流畅 / 标准 / 高画质 / 极致），若 `graphics.advanced` 存在任意手动覆写项，则显示「已自定义」徽章及「重置细项为当前预设」按钮。
- 下方分 4 个可折叠 `<details>` 分组：
  1. **基础显示**：画面亮度、FOV、渲染比例、色调基调（写实海洋 / 温暖电影 / 清透日光）、显示 FPS；
  2. **大气、云层与体积雾**：云层质量、多层云系、云影、航空透视、体积雾与云隙光柱；
  3. **全局光照与阴影**：动态天空反射（IBL）、间接光照（SSGI）、太阳眩光、阴影精度、船体/建筑阴影、角色/物品阴影；
  4. **海洋与植被**：海面渲染模式、水面折射与反射光学、植被与树叶质量。
- 每项下拉默认显示 `随画质（xxx）`，并附简短中文说明与性能开销标签（`[开销：极低/低/中/高]`）。

---

### Phase 3：奠定全局光影基调——统一大气散射、动态天空 IBL 与体积雾

#### 3.1 新建共享大气散射与体积雾着色器模块 `apps/client/src/engine/atmosphere-scattering.ts`
导出统一 GLSL 片段，供 `sky-dome.ts`、`ocean-shaders.ts`、`spectral-water/surface.js` 及植被/场景材质共享：
1. **解析 Rayleigh + Mie 天空函数 `evalAtmosphereSky(vec3 dir, vec3 sunDir, vec3 moonDir, float daylight, float twilight, float storm)`**：
   - 使用光学厚度近似 `float airMass = 1.0 / (max(dir.y, 0.0) + 0.14);`
   - 计算瑞利散射（天顶深蓝 → 地平线青白）与米氏前向散射（Henyey-Greenstein `g = 0.76`）；
   - 日出/日落（`twilight`）在太阳侧产生暖琥珀/金橙散射，背太阳侧保留冷蓝紫“地球阴影带（Belt of Venus）”，使天空、海面反射与物体环境色天然统一。
2. **统一航空透视与高度雾函数 `applyAerialPerspective(...)`**：
   - 结合观察点高度 `eye.y` 与目标点高度 `target.y`，使用闭合积分计算高度指数雾光学厚度（`scaleHeight = 14.0`），并叠加太阳方向 Mie 前向散射，使远海、远岛与地平线无缝融合。
3. **视线短步进体积雾与云隙丁达尔光柱 `evalVolumetricFog(...)`（`volumetricFog !== 'off'` 时启用）**：
   - 沿视线 `[4.0m, 140.0m]` 执行 `8 / 16 / 24` 步积分，步进起点采用 **Interleaved Gradient Noise (IGN)** 抖动消除分层条纹；
   - 每步采样既有 `CloudShadows` 纹理（`driftCloudVisibility(samplePos)`）与高度衰减 `exp(-max(0.0, samplePos.y) / 14.0)`，乘以 Henyey-Greenstein 相函数 `g = 0.68`；
   - **零额外阴影 Pass** 即可在多云、日出、日落和海雾天气呈现立体体积光柱。

#### 3.2 新建动态天空 IBL 烘焙器 `apps/client/src/engine/dynamic-sky-ibl.ts`
- 内部持有 `THREE.PMREMGenerator` 与一个独立轻量化离屏天空球（仅运行 `evalAtmosphereSky` + 下半球深海反射底色，不运行体积云步进，单次烘焙 `< 0.5ms`）；
- 将生成的 `WebGLRenderTarget.texture` 挂载至 `this.scene.environment`；
- **严格节流重烘焙**（禁止每帧烘焙）：距离上次烘焙 `>= 250ms` 且满足任一条件才更新：
  - 太阳高度角变化 `> 1.5°` 或方位角变化 `> 3.0°`；
  - `daylight` / `storm` / `cloudCover` 变化 `> 0.04`；
  - 切换 `skyIbl` 或 `toneProfile`。
- **全局光能平衡（防过曝与暗部发灰）**：
  - 在 `OceanAtmosphere` 与 `DriftSceneManager` 中，启用 `scene.environment` 后将 `hemiLight.intensity` 下调至原值的 `45%`、`fillLight.intensity` 下调至原值的 `35%`，由 `scene.environmentIntensity`（昼夜范围 `0.28 ~ 0.92`，风暴期按 `1 - 0.45 * storm` 衰减）主导环境漫反射与镜面反射；
  - 在 `scene-exposure.ts` 中接入 `ToneMappingProfile`（`realistic` / `warm_cinema` / `crisp_daylight`）调节曝光与色调对比。

---

### Phase 4：多层级体积云系统重构（多类型、厚度、透明度、高度层叠）

#### 4.1 升级 3D 体积噪声与新增 2D 天气分布图（`apps/client/src/engine/cloud-noise.ts`）
1. **3D 噪声 `uCloudNoise`**：将 `CLOUD_NOISE_SIZE` 从 `40` 升级至 **`64`**（启动生成并全局缓存）：
   - `R`：低频 Perlin-Worley 混合（云体主轮廓与饱满菜花团块）；
   - `G`：中频 Worley 细胞噪声（中型云瓣层次）；
   - `B`：高频 Worley 侵蚀噪声（边缘碎裂与柔和羽化）；
   - `A`：高频丝状/Curl 扰动（专供高层卷云风切拉伸）。
2. **新增 2D 无缝天气分布图 `uWeatherMap`（`128×128` RGBA `DataTexture`）**：
   - `R`：低空积云/层积云区域覆盖率；
   - `G`：云型与垂直对流发展度（`0.0` = 扁平层云 St，`0.5` = 晴空积云 Cu，`1.0` = 高耸积雨云 Cb）；
   - `B`：中层云（高积云/高层云）独立分布场；
   - `A`：高层卷云/卷层云独立分布场；
   - UV 由 `worldSeed` 确定性偏移，确保不同海域与天气周期呈现出自然的云系空间分布，而非重复平铺。

#### 4.2 4 层独立海拔、厚度、透明度与光学特性的云系（`cloud-shader.ts` & `convective-volume.ts`）
按视线从远到近正确透射合成 4 层独立云系，**每层独立高度、独立风切漂移、独立太阳散射光照**：

1. **Layer 4 — 高空卷云 / 卷层云 / 卷积云（Cirrus / Cs / Cc，相对高度 `8.0 ~ 10.0`）**：
   - 结合 `uWeatherMap.a` 与 `uCloudNoise.a` 做风切拉伸，呈现纤细冰晶丝缕与薄纱幕；
   - **必须接入太阳光照与黄昏提前/延迟染色**：太阳低角度时高空卷云呈现金橙/玫瑰红暖光，近太阳方向带柔和冰晶前向亮边。
2. **Layer 3 — 中空高积云 / 高层云（Altocumulus / Altostratus，相对高度 `3.2 ~ 4.2`）**：
   - 废弃无光照平涂贴片！改为 **2 步薄体积透射 + 1 次向太阳方向偏移采样（Directional Shadow Probe）**，呈现破碎鱼鳞云带或锋面磨砂薄幕，具备清晰向阳面/背阴面与穿云柔和银边。
3. **Layer 2 — 低中空体积积云 / 积雨云（Cumulus / Cumulonimbus，相对高度 `0.9 ~ 2.6`）**：
   - **Nubis 高度轮廓函数**：由 `uWeatherMap.g` 控制云底与云顶：
     - 层积云（`0.0`）：扁平薄层 `[0.05, 0.35]`；
     - 积云（`0.5`）：平底菜花顶 `[0.05, 0.72]`；
     - 积雨云（`1.0`）：深厚对流柱 `[0.04, 1.0]`，顶部 `h > 0.78` 向外展宽形成**砧状顶（Anvil）**。
   - **光学与步进升级**（步数：`fast=0(双采样平滑2.5D)`, `medium=12`, `high=20`, `ultra=32`）：
     - 使用 **Interleaved Gradient Noise (IGN)** 抖动起点替代 `hash(gl_FragCoord.xy)`，彻底消除步进分层条纹与粗噪点；
     - **双瓣 Henyey-Greenstein 相位函数**：`mix(hg(cosTheta, 0.78), hg(cosTheta, -0.25), 0.32)`；
     - **Wrenninge/Oz 3-Octave 多重散射**：
       ```glsl
       vec3 multiScatter = vec3(0.0);
       float a = 1.0, b = 1.0, c = 1.0;
       for (int oct = 0; oct < 3; ++oct) {
         float phase = mix(hg(cosTheta, 0.78 * c), hg(cosTheta, -0.25 * c), 0.32);
         multiScatter += a * exp(-lightOpticalDepth * b) * phase;
         a *= 0.5; b *= 0.5; c *= 0.5;
       }
       ```
       彻底消灭积云底部与内部发死黑、发脏灰的问题；
     - **Beer-Powder 边缘蓬松效应**：`float powder = 1.0 - exp(-localDensity * 2.2);`；
     - **远云大气透视融边**：按云体视线距离混入 `evalAtmosphereSky` 地平线颜色，消除地平线硬切边。
4. **Layer 1 — 低空海面层云 / 风暴雨幕底（Marine Stratus Deck，相对高度 `0.55 ~ 0.85`）**：
   - 受天气锋面与降雨驱动，阴雨风暴时连成带底部密度起伏的厚重云底，并与低空海雾平滑过渡。

#### 4.3 同步云影（`apps/client/src/engine/cloud-shadows.ts`）
- `cloudColumnVisibility()` 必须共享新的 4 层云场与 `uWeatherMap`，使海面、木筏、植被和体积雾光柱的明暗变化与头顶云朵 1:1 对齐。

#### 4.4 可连续穿越的低空积云

- **同一朵云固定在世界空间**。低空积云的云底、云顶与密度在渲染世界坐标中定义，沿用同一 `worldSeed`、天气时钟和风场。海面远看、靠近、入云、出云及回望均查询同一密度场。远景可以降低采样成本，向近景过渡时保持云团位置、轮廓与厚度连续。
- **从相机位置积分到云层出口或场景深度**。将视线与云层相交，积分区间起点取 `max(0, tEnter)`，终点取云层出口与首个不透明表面的较近者。相机已经在云内时从眼前采样，从云顶向下看时仍需画出云体。以云的透射率和散射光合成场景，使近处物体可辨、远处物体逐渐被遮住。保留沿世界坐标随风移动的细小密度变化，抑制贴着屏幕闪烁的采样噪点。
- **范围与性能**。先支持标准及以上画质的低空积云，流畅档沿用远景近似。优先复用已有场景深度与云影密度，近处保留细节，空区与低透射率区域减少采样。仅改变客户端渲染，验收使用现有第一人称调试飞行，不新增角色飞行、碰撞或联机规则。

---

### Phase 5：水体折射、消除水下重影、水面底部深海显示与全俯仰角入水过渡重构

本阶段彻底解决“水下重影、水面附近不同俯仰角显示异常、水面底部深海效果失真、入水过渡割裂”四大顽疾。

#### 5.1 彻底消除折射重影与二次吸收（`water-optics.ts`、`water-optics-pass.ts`、`spectral-water/surface.js`）
1. **严格隔离水上/水下折射像素（杜绝把水上本体折射进水里产生重影）**：
   - 在 `opticsRefraction()` 中，使用**真实垂直深度验证**：
     - 计算偏移采样点 `sampleUV` 还原的世界/视图坐标 `hit` 相对当前水面高度的**有符号水深** `waterDepth = dot(surfaceNormal, surface - hit)`；
     - **硬规则**：如果 `waterDepth <= 0.015`（即 `sampleUV` 采到了水面以上的空气物体、或水面之上的船板/栏杆），**立即拒绝该折射偏移样本**，改为回退到带边缘衰减的 `straightUV`（前提是 `straightDepth > 0.015`）或直接返回深海体色 `volumeColor`；
     - 将折射最大屏幕偏移量与局部真实水深平滑绑定：`float maxOffset = mix(0.004, 0.042, smoothstep(0.05, 1.8, max(0.0, straightDepth)));`，浅水贴边处偏移自然收敛至 0，彻底消灭半浸水浮筒/漂流物边缘的“双轮廓重影”。
2. **消除 `UnderwaterPass` 中深度无感知模糊导致的重影**：
   - 在 `apps/client/src/engine/underwater-pass.ts` 中，修改 `meniscus`（水线弯液面）与 `wetLens`（湿润镜头）的采样逻辑：
     - 采样偏移像素 `vUv + offset` 前，必须比较其线性深度 `sampleViewZ` 与中心像素 `viewZ`；
     - 若 `abs(sampleViewZ - viewZ) > 0.35 + 0.12 * viewZ`（跨前景/背景物体边界），权重置 `0.0`，禁止把前景木筏/手臂错位涂抹到远景上产生双影！
3. **防止水上折射像素被水下通道二次吸收**：
   - 在 `UnderwaterPass` 中，严格区分“镜头在水下看到的水下物体（需要水下 Beer-Lambert 衰减）”与“镜头在空气中看到的水面折射（已在水面 Shader 中做过衰减）”，仅对 `wetSide > 0.001` 的镜头淹没像素施加水下衰减，且在弯液面过渡带用单一连续权重混合，绝不叠加双重衰减。

#### 5.2 全俯仰角通用 2D 水线判定与消除近平面裁切缝（`waterline-mask.ts`、`underwater-pass.ts`）
1. **彻底重构 `WaterlineMask`（修复只能水在下、空气在上的致命缺陷）**：
   - 废弃仅存 1D 高度线 `edge` 的 1 像素高贴图（`width/2 × 1`）以及 `if (wetAt(0.) > .5)` 的错误假设；
   - 改为在 `UnderwaterPass` 片元着色器中直接采样低分辨率的 2D 镜头周围水面高度图 `uSurfaceHeightMap`（`32×32` 局部正交高度探针，已由 `WaterlineMask` 每帧渲染好）：
     - 对屏幕上**任意像素 `(vUv.x, vUv.y)`**，直接将近平面上的点反投影到世界坐标 `nearWorldPos = cameraPosition + uViewToWorld * (vRay * uCameraRange.x)`；
     - 查询该世界坐标 `(nearWorldPos.x, nearWorldPos.z)` 在 `uSurfaceHeightMap` 中的精确位移波高 `waterY`；
     - 计算像素级有符号水深：`float pixelSubmersion = waterY - nearWorldPos.y;`；
     - 使用自适应抗锯齿宽度 `float aa = max(0.004, fwidth(pixelSubmersion) * 1.5);`，直接得到：
       - `float wetSide = smoothstep(-aa, aa, pixelSubmersion);`
       - `float meniscus = 1.0 - smoothstep(0.0, aa * 3.5, abs(pixelSubmersion));`
   - **效果**：无论相机**大角度低头俯视、仰头看天、波峰从镜头顶部压过、还是船体剧烈侧倾（Roll）**，水线都能 100% 精确贴合任意倾斜/弯曲的真实波面，**零跳变、零闪烁**！
2. **修补近平面裁切缝隙（Near-Plane Waterline Seam）**：
   - 当像素处于 `meniscus > 0.05` 且深度缓冲显示该像素被水面近平面裁切漏出天空背景时，用局部水面折射/深海过渡色填充弯液面厚度带（厚度约 `2~4px` 柔和折射光带），彻底消除紧贴水面时的撕裂空洞。

#### 5.3 重构水面底部深海光学（`underwater-surface.ts`、`ocean-shaders.ts`、`spectral-water/surface.js`）
当相机在水下仰望或平视水面背面（`!gl_FrontFacing`）时，必须呈现真实、随俯仰角物理连续变化的深海水面底面：
1. **精确斯涅尔窗（Snell's Window，临界角 $\theta_c \approx 48.6^\circ$）**：
   - 使用准确菲涅尔透射（Water→Air, $n_1 = 1.333, n_2 = 1.0$）：
     - 入射角 `< 48.6°`（俯仰角高、抬头看水面）：折射光线 `airRay = refract(ray, -normal, 1.333)` 透出水面，**直接调用 Phase 3 的 `evalAtmosphereSky(airRay, ...)`** + 太阳盘与云影透射（`driftCloudVisibility`）渲染真实水上天空、日落金光与云层明暗，再按水→空气 Fresnel 反射率混合，边缘带有真实的色散微光与浪波扭曲感；
     - 入射角 `>= 48.6°`（视角偏平或看向远处水面底部）：发生**全内反射（Total Internal Reflection, TIR）**！
2. **真实的深海全内反射（TIR）与远海融边**：
   - 全内反射光线 `tirRay = reflect(ray, -normal)` 指向水下深处：
     - 根据 `tirRay.y`（朝下越深越暗蓝黑，近水平偏深海青绿）与当前水下深度 `eyeDepth` 计算深海体反射色：
       - 浅水明亮青绿 `vec3(0.025, 0.165, 0.195)` → 中层深海蓝 `vec3(0.008, 0.062, 0.105)` → 深渊暗蓝黑 `vec3(0.002, 0.014, 0.030)`；
     - 叠加波面法线调制的水下焦散反光微纹；
     - 随距离 `smoothstep(18.0, 75.0, dist)` 平滑融入 `UnderwaterPass` 的同一深海散射背景色，**彻底消除水下看远处水面底部的生硬色差线或亮边**。

#### 5.4 平滑入水过渡、MSAA 一致性与水下深海氛围（`underwater-pass.ts`、`scene-manager.ts`）
1. **消除靠近水面时全屏抗锯齿突然消失与画面跳变**：
   - 在 `UnderwaterPass` 构造 `this.target` 时，检测 WebGL2 能力并在 `quality !== 'low'` 时设置 `samples: 4`（WebGL2 Multisample RenderTarget，注意 Three.js 中 MSAA RenderTarget 不能直接挂载可采样的 `DepthTexture` 时，需使用标准双缓冲/解析或先 resolve 颜色再读深度，务必保证 WebGL2 无报错且低画质回退 `samples: 0`）；
   - 确保 `UnderwaterPass` 的 toneMapping / colorspace 与主画布完全一致（若主场景渲染至 `HalfFloatType` 线性缓冲，确保**只在最终输出到屏幕时做一次 ACES ToneMapping + sRGB 编码**，严禁在 `target` 与最终输出中做双重 ToneMapping 导致入水前后亮度突跳！）。
2. **随深度连续演变的深海光学与水下体积光束（Underwater God-Rays）**：
   - 在 `UnderwaterPass` 中：
     - 浅水（`0 ~ 3m`）：通透翡翠/青绿色，保留较清晰水下视野；
     - 中深层（`3 ~ 12m`）：红光迅速衰减、绿光次之、蓝光主导，视野渐暗；
     - 深海（`> 12m`）：深邃暗蓝黑，方向感由上方透下的天光渐变引导；
     - 在 `volumetricFog !== 'off'` 且 `daylight > 0.1` 时，沿水下视线叠加 6~10 步轻量化水下太阳光柱（受水面波纹噪声与 `uLightDirection` 调制），增强潜入水下的沉浸感。
3. **滞回入水/出水状态机**：
   - `hasDived` 与 `wetLens` 使用带滞回（Hysteresis）的深度阈值（入水 `depth > 0.18`，出水 `depth < -0.06` 且持续 `> 0.08s`），防止浪峰掠过镜头时镜头水滴动画反复重触发。

---

### Phase 6：树叶与植被全局光影统一接入（对接 `02b` 规约）

#### 6.1 新建共享植被光影注入模块 `apps/client/src/engine/foliage-lighting-hook.ts`
为所有树叶、灌木、草本（及现有 `held-plant-fiber-model.ts`）提供统一的 `applyFoliageLighting(material, uniforms, options)`（基于 `MeshStandardMaterial.onBeforeCompile`）：
1. **球面法线转移与树冠内部体积 AO**：支持读取顶点属性 `aFoliageData`（`x = canopyAO`, `y = translucencyMask`），对漫反射与环境光施加树冠内部压暗，消除叶卡“一张全白一张死黑”的纸片感。
2. **叶背次表面透光散射（SSS）**：当 `foliageQuality !== 'low'` 时，在 `#include <lights_fragment_end>` 后注入逆光暖黄绿透射光，并乘以 `driftCloudReceiver(vWorldPos)`（头顶云遮住太阳时，树叶透光同步减弱）。
3. **动态天空 IBL + 统一航空透视**：基于 `MeshStandardMaterial` 自动接入 `scene.environment` 动态天光反射，并在片元末尾叠加 `applyAerialPerspective`，使远处植被自然融入海面大气基调。
4. **Alpha-to-Coverage + 边缘扩色 + Castaño Mipmap 工具函数**：
   - 导出 `dilateAlphaEdges(imageData, passes = 8)`（消除叶缘黑边/白边）；
   - 导出 `buildCoveragePreservingMipmaps(imageData, alphaTest = 0.45)`（8 步二分搜索保持各级 Mipmap 覆盖率，消除远处树冠变秃）；
   - `foliageQuality === 'high'` 且支持 MSAA 时启用 `material.alphaToCoverage = true`。
5. **升级现有 `apps/client/src/engine/held-plant-fiber-model.ts`**：接入 `applyFoliageLighting`，作为当前仓库内立即可见的叶片全局光影/SSS/IBL 验证标杆。

---

## 4. 验收标准与自动化检查清单（Definition of Done）

全部或单阶段完成后，必须输出**修改文件清单 + 测试命令结果**，并逐项满足以下验收标准：

1. **构建与单测门禁**：
   - `pnpm typecheck` 零错误；
   - `node --test packages/shared/test/lighting-settings.test.mjs` 与 `packages/shared/test/ocean-weather.test.mjs` 全部通过；
   - 新增单测覆盖：`resolveGraphicsProfile` 4 档预设输出、旧 `graphics.lighting` 存档无损迁移、子项覆写与重置逻辑。
2. **最低画质（`low`）红线验收**：
   - `low` 档近景、中景、远景环视海面：**零可见三角形硬切面**、**零规律菱形/网格波纹**、**零高光闪烁噪点**；
   - `low` 档仰视天空：保留多层平滑云与自然大气渐变，画面清晰简洁无破损。
3. **全局光影与多层级体积云验收**：
   - 同机位切换「晴空正午」「黄金日落」「暴雨风暴」「海雾清晨」4 种预设：
     - 木筏甲板、人物、植物纤维叶片的表面环境反射与暗部冷暖随天空 IBL 自动联动，告别发灰塑料感；
     - 天空同时可分辨低空积云/层云、中空云片、高空丝状卷云 4 层不同高度、厚度、透明度与风切漂移；日落时卷云先染暖橙，积云呈现逆光银边且云底不发死黑；
     - 开启体积雾后，多云天气迎向太阳可见柔和云隙丁达尔光柱，且所有设置项实时生效、无 WebGL 报错与内存泄漏。
   - Phase 4 穿云验收使用同一世界种子与天气时刻，以第一人称调试镜头连续飞过同一朵低空积云。记录远看、贴近、入云、出云后俯视回看四段。贴近可见世界空间内的云瓣和细部，入云时前景物体按距离连续淡入云雾，从另一侧出云后仍能辨认同一朵云的轮廓。至少用标准档和极致档各验证一趟，确认没有硬切、全屏雾闪跳或 WebGL 报错。
4. **水体光学与入水过渡验收**：
   - 观察半浸水木筏浮筒、漂流物与水中物体：**无双轮廓折射重影**，水线弯液面不把前景物体错位拖影到背景上；
   - 操控相机从水面上方缓慢下潜至水面以下，再从水下浮出水面：无全屏抗锯齿突失、无亮度/曝光跳变、无近平面裁切撕裂空洞；
   - 在水面附近分别以**极低俯视（看水底）、平视、大仰角（水下看天）、侧倾波浪**测试：水线贴合波面无整屏闪烁；水下仰望可见清晰物理斯涅尔窗（透出真实天空与云影），平视与远处水面底部呈自然深海全内反射渐变并与深海雾无缝融边。
