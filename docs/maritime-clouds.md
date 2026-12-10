# 海上云型：参考图谱、天气和渲染取舍

## 现实图谱

下表高度是**温带云所在层的大致范围**，不是每朵云的固定云底，也不是游戏渲染距离。按[世界气象组织（WMO）的云层定义](https://cloudatlas.wmo.int/en/some-useful-concepts-levels.html)，温带低层约 0–2 km，中层约 2–7 km，高层约 5–13 km，区间有重叠，极地和热带不同。积云和积雨云通常从低层起，云顶可以越过中层甚至抵达高层；雨层云常跨层。以下轮廓可用 [WMO 十云属识别图谱](https://cloudatlas.wmo.int/en/cloud-identification-guide.html)核对。

| 云属 | 常见层和体积 | 海上可见形态和天气 | Drift 可复用的画法 |
| --- | --- | --- | --- |
| 层云 St | 低；浅层 | 灰、连续、云底低，可能有毛毛雨；海雾抬升后也可成为低层云盖 | 薄而连续的低云底，不复制一排圆团 |
| 层积云 Sc | 低；浅至中等 | 连成片的圆瓣、开孔的云区，也有闭合单元；冷海面上常见 | 浅层体积＋大尺度开孔，底高比团块顶更稳定 |
| 积云 Cu | 底低；高度不一 | 晴间多云时，分散云团，底部平、顶部像菜花；变高后可向阵雨发展 | 疏密不一的体积云团，平底＋侵蚀边缘 |
| 积雨云 Cb | 底低；容易跨层 | 高耸深厚、底暗；成熟时可有高空砧状顶，阵雨或雷暴 | 同一对流柱从低层长高，雨区是局部，不是整片天空一律加黑 |
| 高积云 Ac | 中；相对薄 | 碎块、片状或波状；比低层的层积云更细、更远 | 独立中层的破碎片带，较少步数 |
| 高层云 As | 中；可向高处延伸 | 灰蓝薄幕，太阳像隔着一层磨砂；锋面抬升时可能加厚 | 与低层拉开，用薄幕衰减直射光 |
| 雨层云 Ns | 多从中层延展至其他层；深厚 | 无明显单个塔顶的连续暗云层，常是大范围持续性降水 | 连续厚层＋较稳定的雨幕，不冒充雷暴塔 |
| 卷云 Ci | 高；薄 | 冰晶丝缕，被高空风拉成长条，日落先染色、后消失 | 高空风切拉伸的轻薄层，不用低层体积团复制 |
| 卷层云 Cs | 高；很薄 | 透光乳白幕，可以带日晕；有时出现在锋面到来前 | 低不透明度高层幕；日晕可另做光学效果 |
| 卷积云 Cc | 高；很薄 | 细小的鱼鳞状颗粒或波纹，比低层圆团的视角尺寸小 | 高层颗粒形变体，不做成每局必见的规则瓷砖 |

**不是第 11 种云：**

- **云街**有现实依据，特定情况下冷空气越过较暖海面，在上方逆温的限制下形成沿风排列的云带。它应是少数天气里的有方向条带，不是所有海况默认都刷条纹。看 [NASA 海上云街照片和机制](https://science.nasa.gov/earth/earth-observatory/cloud-streets-over-the-atlantic-145867/)。
- 口语里的“地震云”不是气象云类，也不是可靠前兆。喜欢这种波状轮廓时，可以直接做 **波状云 undulatus**，或参考云底像倒挂浪面、但更不规则的 [WMO asperitas](https://cloudatlas.wmo.int/en/clouds-supplementary-features-asperitas.html)。不把它和地震绑定。[USGS：地震不能靠云预测](https://www.usgs.gov/faqs/can-you-predict-earthquakes)
- **海雾**是贴海的能见度层，可独立于降雨；典型情形是暖湿空气流过更冷的水面。[美国国家气象局：水面雾](https://www.weather.gov/safety/fog-water)

## 游戏方案：分布图与高度轮廓分开

[Guerrilla 的 Nubis（《地平线：零之曙光》）](https://www.guerrilla-games.com/read/nubis-authoring-real-time-volumetric-cloudscapes-with-the-decima-engine)把区域分布、云型、天气演化和渲染预算作为不同问题。[Frostbite 的 SIGGRAPH 公开材料](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016_pbs_frostbite_sky_clouds.pdf)和 [Unity HDRP 云图 / 高度 LUT](https://docs.unity.cn/Packages/com.unity.render-pipelines.high-definition%4016.0/manual/volumetric-clouds-volume-override-reference.html)也提供可参考的分层办法。仅借鉴结构，不复制引擎、贴图或论文代码。《地平线》后续的 [Nubis³](https://www.guerrilla-games.com/read/nubis-cubed)采用体素，适合飞进云团的项目；Drift 目前主要从海上看，没理由为此先背上一整套体素系统。

- **哪里有云**由世界种子和缓变的天气场决定：有些海域一整片云，有些是碎积云或晴空；不能只把同一纹理的第二层抬高几十个单位。
- **一朵云长什么样**由云底、厚度、密度和边缘侵蚀决定。低层、远处高云和雷暴主体不共享一个厚度参数。游戏的高度用于营造视差和轮廓，压缩到视野合适的尺度，不照搬公里数。
- **天气如何演变**是可信的过渡，不是天气预报：可从薄高云过渡到灰幕再到持续降雨；也可以保留清楚的低积云云底，让局部云塔发展成阵雨。雾可与任一状态共存，不自动等于雨。真实海上层积云为何是浅层却能成片，见 [Wood 2012 的综述](https://journals.ametsoc.org/view/journals/mwre/140/8/mwr-d-11-00121.1.xml)和 [NOAA 开孔 / 闭合层积云实拍](https://www.nesdis.noaa.gov/our-environment/clouds/marine-stratocumulus-clouds)。
- **进入世界**应直接采样该存档的种子与世界时钟，不能拿菜单云从零开始插值生出一片云。只有同一世界内的后续天气演变才做连续过渡。
- **性能**优先花在近处的低云和实质性的体积轮廓；远处和高空薄云用少量采样。用同机位夜间、正午、地平线和平视 / 仰视对照，单独报告云渲染成本，不用整局帧率掩盖改动。

## 这版实际可见

设置 → 开发者调试 → 海况，在原有云层滑杆上依次看 **晴空、晴间积云、多层云、风暴阴天**。低层能看到薄云盖与从低处长高的对流云，独立的中层云片会加厚为灰幕，高空能看到丝缕和薄幕之间的变化。高层和中层漂移不同，不会像一张贴图随整片天空一起移动。环境仍由世界种子和时钟驱动；房间中的实况降水沿用已有天气计算，开发者调试可以分别覆盖雨和海雾。

这是对常见云景的**合成近似**，不是十套可独立选择的天气：这一版没有给卷积云单做鱼鳞形，没有做砧顶、雷暴云砧下的局地雷电或云街专项，也未按海图每个区域求真实云高。先保证从水面看得出云层、边缘、云底和天气变化，再为出现频率高的特殊形态加独立轮廓。

## Photon 与 Bliss：借鉴原则，不复制着色器

- [Photon 天气源码](https://github.com/sixthsurge/photon/blob/main/shaders/include/weather/core.glsl)用独立、慢变的湿度、温度、风驱动同一片天；[积云 / 卷云等实现](https://github.com/sixthsurge/photon/tree/main/shaders/include/sky/clouds)把每层的高度轮廓和覆盖分开。[解析大气雾](https://github.com/sixthsurge/photon/blob/main/shaders/include/fog/overworld/analytic.glsl)让透射和散射随着路径、光照方向变化。
- [Bliss 的云](https://github.com/X0nk/Bliss-Shader/blob/Stable/shaders/lib/volumetricClouds.glsl)和[地表雾](https://github.com/X0nk/Bliss-Shader/blob/Stable/shaders/lib/overworld_fog.glsl)分别计算，但沿用相同的天气参数、光方向。风暴与晴空的差别不是只用一张云贴图变色。
- Drift 自写的轻量实现：用实际路径长度和海雾随高度下降的密度计算透射，天空和两种水面共用同一公式、同一太阳 / 月亮方向与光色。朝光源方向会亮一些，雾沿海面视线变厚，仰视不会把整片天染成同一色。标准画质对近处云体只额外做一次朝光采样；不新增渲染通道或贴图。前景普通模型仍沿用原本的指数距离雾；没移植 Minecraft 阴影图、逐样本遮挡、体素灯或时间累积。
- 不把源码或贴图作为 MIT 资产搬入：[Photon 当前授权](https://github.com/sixthsurge/photon/blob/main/LICENSE)是定制协议，部分分发受限制；[Bliss 稳定版仓库授权](https://github.com/X0nk/Bliss-Shader/blob/Stable/LICENSE.md)保留权利。保留设计出处，Drift 自己实现这几条数学与表现规则。

## 游戏内天气调试

从「游戏设置 → 开发者调试 → 海况」进入。晴空静海、晴间多云、小雨、中雨、大雨、暴雨风暴、飓风海况和海雾使用成组参数；需要对比某个单项，选好预设后打开对应区块。时间和画质可以独立对照。光照滑块只调直射强度，保留环境补光，日月方位偏移同时改变天空、浪面和物体的受光方向。

- **海浪与洋流**：海况决定主要波高、白沫和陡度；风浪方向偏移改变风浪分量，不改基础浮力采样的方向。推进时间倍率不改天气时钟；表层流速/方向在预览中只作用于水面渲染，不写入房间或存档，也不推动联机实体。
- **云层与降雨**：低云云底与厚度、中云、高云使用独立相对倍率，不表示气象观测海拔。积云使用三维密度、边缘侵蚀与朝向日月的遮光；雨层云是较均匀的层状云，积雨云是向上伸展的深对流云体。参考 [NOAA 云属图解](https://www.noaa.gov/jetstream/clouds/ten-basic-clouds) 和 [Guerrilla Nubis](https://www.guerrilla-games.com/read/nubis-authoring-real-time-volumetric-cloudscapes-with-the-decima-engine)。沿用单次天空绘制，不引入外部光影代码或全屏体积雾积分。
- **雨和风暴**：降雨增加遮蔽、减弱直射光；演变时云量先上升，再逐步放开落雨强度。不同强度保留粒子错时，海雾仍可单独开启。现有预设是一处观察位置的海况，不模拟飓风眼、螺旋雨带、局地降雨雷达或真实气压场。

多云使用随局部密度非线性增强的消光：云心能挡住后方云层，薄边和卷云仍保留透光。不再用覆盖率把整片云乘成半透明。大雨以上逐渐压低云底、增加云体厚度；这些是视觉比例，不是米制气象仿真。暴雨档提高雨丝数量但保持单次雨丝绘制，近处落水特效仍使用原粒子池。

暴雨风暴和飓风的低云底逐渐合并成连续暗顶，同时减少直射光、环境光和海面反光。默认从中雨开始随降雨连续增加水汽遮蔽；调试时仍可手动减雾来看远处海浪。雷阵雨、风暴和飓风预设有间歇闪电与延迟雷声，尊重系统减弱动态和游戏音量。现实中热带气旋的闪电更常出现在有对流的外雨带，并非所有区域都必有闪电；此处的飓风是外雨带海况的演示，不是天气预报。[NOAA 飓风与闪电资料](https://www.aoml.noaa.gov/hrd/tcfaq/G1.html)

晴间多云保留原有连续噪声云图的横向轮廓；覆盖图定义哪里能成云，局部密度决定云底至云顶的厚度。相机射线在同一密度场里积分透射，另外向日月方向测遮蔽，近处才加入侵蚀细节。远处继续用相同覆盖图的较低成本近似，不换成独立球状团块。方法参考 Minecraft [Photon 的积云实现](https://github.com/sixthsurge/photon/blob/main/shaders/include/sky/clouds/cumulus.glsl)；未移植其着色器或素材。

飓风调试预设附加中远处涌浪，标准及低画质在 Mac Chrome 的实际位移网格读数约为 13.6/13.5 米峰谷差。此幅度不进入角色、船体、碰撞或联机模拟。默认雾较浓，可改成薄雾观察远处浪面。
