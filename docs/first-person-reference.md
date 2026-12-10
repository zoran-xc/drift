# Drift：第一人称手、躯干与衣物

## 参考：从眼睛往下看，不是把镜头摆在身体前面

- [Ego-Exo4D 图 13：真人第一视角维修、做饭与外部机位对照](https://www.cs.utexas.edu/~grauman/papers/ego-exo4d-supp-CVPR2024.pdf#page=9)。
  用来对照动作中前臂从哪入画、手先遮住哪里；眼镜单镜头的视场和畸变不等于人眼。
- [同位 VR 身体：向下看自己，图 6](https://www.frontiersin.org/journals/robotics-and-ai/articles/10.3389/frobt.2020.00031/full#F6)。
  用来对照近眼的胸口如何遮住部分腹部、再露出腿。这里是坐姿，不拿它当站姿固定裁剪线。
- [胸大肌、锁骨与上臂的关系](https://anatomy.ttuhscep.edu/musculoskeletal_system/pectoral_tables.html)
  · [胸部软组织截面](https://www.ncbi.nlm.nih.gov/books/NBK519575/)。
  两种成人体型都以胸廓、胸骨、锁骨、胸大肌为底；肌量、软组织和服装控制表面，不按男女各套一对球。
  仰俯裁切来自眼位、胸廓和手臂遮挡，不把胸部对称画满屏。
- [上肢与掌指骨图](https://openstax.org/books/anatomy-and-physiology-2e/pages/8-2-bones-of-the-upper-limb)。
  前臂到腕部收窄，掌骨区有宽扇形，四根手指长度和指根位置不同，拇指从侧面斜出并与食指相对。

## 衣物：轮廓先做出来，纹理最后补

按一件衣服的真实层次画：先用锁骨、肩峰、胸廓、腰确定布壳；然后做领口、袖口、下摆的翻边厚度；再画肩缝和布褶。贴袋缝在外层布片上，袋口另有翻边和阴影，不沿胸口轮廓硬贴。肩和腋下是受拉褶，肘弯和弯腰是挤压褶，宽松下摆是垂褶。近眼能挡住东西的褶用几何；细织纹、浅压线用法线和粗糙度。不让所有衣服沿胸廓紧贴，也不为每次跑跳实时解整身布料。先用离线布料模拟参考，再为站立/伸手/弯肘烘焙少量形变。[Blender 布料模拟](https://docs.blender.org/manual/en/4.2/physics/cloth/introduction.html) · [布料物性](https://docs.blender.org/manual/en/latest/physics/cloth/settings/physical_properties.html)。

## 共用手型和动作分工

| 手型 | Drift 例子 | 用途 |
| --- | --- | --- |
| 空手放松 | 空快捷栏 | 已接入；指尖轻弯、拇指侧开。 |
| 精细捏握 | 塑料片、棕榈叶 | 已接入；拇指对指，剩余手指不等幅夹紧。 |
| 包握 | 木槌、木柱 | 已接入；四指围柄，拇指反扣。 |
| 掌托或扣边 | 木板、甲板块 | 已接入；长条和宽块不做拳握。当前仅右手。 |
| 张手伸取 / 松开 | 拾取、取放、丢弃 | 下一步；同一动作的接近、接触、释放阶段切换手型。 |
| 双手承托 | 大箱子、大甲板、浮筒 | 下一步；给左右手各一个支撑点，按尺寸调整手距。 |
| 撑掌 / 扒边 | 扶筏、攀爬 | 下一步；指尖位置跟随实际抓点，不能共用静态握物件姿势。 |

[实物抓握分类照片，图 2](https://www.nature.com/articles/sdata2018101#Fig2) · [Ultraleap 抓取和捏取示例](https://docs.ultraleap.com/xr-guidelines/Interactions/interactions_overview.html#physical-interactions)。
物件定义握点、轴向、握距；捏、包、托覆盖大部分静态手持，拿起/放下另需接触与释放时序。挥锤有预备、命中和回弹；攀爬有双手/脚承重；游泳的伸手、入水、抓水、推水、回臂不能靠切换手型代替。[USMS 自由泳抓水分解](https://www.usms.org/fitness-and-training/articles-and-videos/articles/swim-faster-by-making-these-adjustments)。

## 验收视角

持物与空手对照；首批看平视、低头约 45° 与接近直下，站立/蹲下、宽窄 FOV 和两种体型。前臂需从同侧入画，胸口挡住该挡的身体；握点不漂，指端不穿过物件。此轮更新本地第一人称手型与握法，不改变躯干服装、第三人称或操作判定。
