# 第一人称手部动作：资产与运行时

| 资料 | 可直接复用 | 边界 |
| --- | --- | --- |
| [Quaternius / KinemIQ Free Animations](https://github.com/Kinemiq/free-game-animations/releases/tag/v1.0) | CC0，GLB 原始动画。用于待机、走路、持物走路、跑步、拾取、交互。 | 原始素材是全身动作，不是 Drift 的镜头手臂。离线提取有作者来源的腕部轨迹，不替换角色模型或移动。 |
| [Godot XR Tools 手型与抓点](https://godotvr.github.io/godot-xr-tools/docs/hand_poses/) | 导入有授权的原始手型数据：空手用 Straight，拾取由空手混入 Pinch Flat；另带 Cup 和 Grip Shaft 通用回退。 | 它不是键鼠动作运行时；现有道具的模型原点、截面和长宽仍需自己的接触点。现有七个已校准的持物姿势优先，不用通用库盖掉。 |
| [Unity XR Interaction Toolkit](https://docs.unity.cn/Packages/com.unity.xr.interaction.toolkit%403.0/manual/samples-hands-interaction-demo.html) | 手部追踪与交互的架构参考。 | 不是浏览器可直接执行的第一人称键鼠动画库，也不把 Unity 样例原资产作为本仓许可来源。 |
| [GDQuest FPS Arms](https://github.com/gdquest-demos/godot-4-FPS-arms/blob/main/LICENSE) | MIT 示例逻辑可参考。 | 模型/美术单独为 CC BY-NC-SA，未导入商业兼容的 Drift。 |
| [PSX First-Person Arms & Items](https://vuena.itch.io/psx-first-person-arms-kit)、[Survivor Hands](https://lesed.itch.io/psx-survivor-hands) | 有镜头专用拿取与使用姿势，作为剪辑与插槽参考。 | 作者不允许重传原包；首个项目的 CC0 试玩样本只有少量物品，不含手部动画。未导入。 |

运行时使用已有 Three.js `AnimationMixer` 混合待机、步行、持物步行和奔跑。拾取和建造使用独立一次性动作层，手和持物插槽共享变换，不改变权威拾取、建造和物理。动作不驱动第一人称镜头，因此不会改变瞄准或引入额外镜头晃动。换物在原来的半程统一切换手型与物品；持有物品时不会用同一只手播放空手拾取。没有把陆上动作伪装成游泳动作。

资产版本和生成命令见 [NOTICE](../apps/client/src/assets/first-person-motion.NOTICE.md)。
