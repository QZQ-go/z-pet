# Nano Banana 3、Live2D 与 Agent 制作链路调查

调查日期：2026-12-15
范围：Google Nano Banana 3 的官方能力说明、2026-12 的社区演示，以及公开 GitHub 项目对图层、绑定、动画、Cubism 导出的支持。
方法：查阅官方产品文章、项目 README / 发布说明和社区演示说明。本文没有克隆或运行这些第三方项目，项目能力和质量描述均视为作者公开声明，不视为独立验收。

## 结论

社区确实已经能把单张立绘经过图像模型、Agent、分层工具和绑定软件，做成会眨眼、转头、摆动或面捕的 2D 角色。部分公开流程还能导出 Cubism 可加载的 `.moc3` 初版。这是一条多工具协作的制作流水线，不是 Nano Banana 3 从一条提示词直接生成了完整 Live2D 模型。

截至调查日，证据支持“固定范围和已定义工具链可由 Agent 自动化大量制作步骤”，不支持“任意角色都能免人工检查地稳定交付生产级 Cubism 模型”。尤其要区分浏览器里的 Live2D 风格动画、自有 2D 绑定格式和 Cubism 模型。演示标题和社交媒体常把三者都简称为 Live2D。

## Nano Banana 3 官方能力边界

Google 对 Nano Banana 3 的公开说明包含隔离并编辑图片对象、把扁平图片拆成背景 / 对象 / 文字等图层、补出原先被遮挡的区域、透明背景和多轮角色一致性编辑。官方材料没有宣称它会创建网格、变形器、Cubism 参数、关键帧、物理、动画控制器或 `.moc3` / `.cmo3` 文件。[Google Nano Banana 3 发布说明](https://blog.google/innovation-and-ai/models-and-research/gemini-models/nano-banana-3/)

图层拆分能提供绑定的输入素材，但图层本身不含可直接播放的绑定关系。图层数量也不能代表动画控制的丰富程度。Cubism 的 PSD 导入会把图层转为 ArtMesh，官方手册仍要求准备合适的分层素材；这一步与建立可用的面部参数、转头变形和物理动作是不同工作。[Cubism PSD 导入手册](https://docs.live2d.com/en/cubism-editor-manual/psd-import/)

## 社区演示与开源项目

| 项目 | 图片模型承担的工作 | 绑定与动画由谁完成 | 交付与证据边界 |
| --- | --- | --- | --- |
| [LangCore Live2D Studio](https://github.com/Misakago/langcore-live2d-studio) 47 层演示 | Nano Banana 3 辅助生成、拆分角色部件 | 项目自己的 WebGL2 引擎负责网格变形、遮罩和物理，MediaPipe 负责面部跟踪 | 演示是真实的交互角色效果，但项目描述为自建浏览器工作台，不是 Nano Banana 输出 Cubism 模型。参见[项目仓库](https://github.com/Misakago/langcore-live2d-studio)与[演示视频](https://www.bilibili.com/video/BV1vgCez2Ekv/)。 |
| [LobeHub Live2D Editor](https://github.com/lobehub/lobe-live2d-editor) | 可选 Nano Banana 生成更细的透明部件 | 本地脚本组合图层，项目 WebGL2 运行时建立网格、变形和弹簧物理 | 项目 README 明确定位为 Live2D-style、no Cubism SDK，输出自有 `rig.json`，不等同 `.moc3`。 |
| [Live2D From Image Agent Skill](https://github.com/shino369/live2d-from-image) + [PSD2Live](https://github.com/tsunehimatoi/psd2live) | 分层、注册和遮挡补绘由图像工具与 Agent 工作流编排 | PSD2Live 自动生成网格、变形器、物理和动画；Skill 负责校准、动作检查和导出 | 仓库宣称可导出 Cubism 5 `.moc3` 与 VTube Studio 目录。Skill 明确要求查看重建层、检查姿态和眨眼，并说明额外服装或举手需要额外原画。可以作为受约束流程产出 Cubism 初版的证据，不能据此推断免验收。 |
| [image-to-live2d](https://github.com/lvhaojie456/image-to-live2d) | 视觉模型规划图层，See-through 拆层，图像模型补表情 | PSD2Live 本地生成绑定、物理与待机动作 | README 描述可用 Cubism Core 验证并输出 `.moc3` / `.cmo3` 初版，同时列出 GPU 服务、图像 API、本地测量与分层等依赖。仓库规模和公开验收范围有限，属于实验性流水线。 |
| [Iki](https://github.com/zeikar/iki) | Nano Banana 3 可选用于补绘被遮挡部分；也可逐件生成部件 | 几何程序自动绑定眨眼、视线、口型、转身和物理 | Agent 能产出可运行 `.iki` 角色，但这是其自有 WebGL 格式和运行时，不是 Cubism。 |
| [Live2dMaker](https://github.com/kh4c/Live2dMaker) | Agent + Nano Banana 工作流做分层和补画 | 自有 WebGL 运行时负责模型预览与动画 | 虽以 Live2D VTuber Studio 为项目名，其 README 披露不输出专有 `.moc3`。这是项目宣传用语与文件兼容性需要分开核对的例子。 |

最接近“全链路 Agent 制作原生 Cubism 交付”的公开路线，是 Agent Skill 调用分层 / 补绘工具，再驱动 PSD2Live 做绑定、生成动作并检查导出。这个链路依赖图像服务、桌面或 CLI 工具、规则化的绑定程序和项目自己的验收步骤。它证明了流程可以自动化到可编辑、可加载的初版，不证明每次都不需要艺术判断或修复。

## 尚未被自动化消除的质量问题

- 单张正面立绘没有提供侧脸、头发后层、关节内侧、口腔或遮挡区域的真实画稿。模型可以推测和补绘这些区域，Agent 也可以循环修图，但结果仍需检查。
- 眼口的开合细节、左右部件对齐、层级顺序和被遮挡部分可能产生接缝、重复线条或错误边缘。静止预览看起来正常，不代表动作中不会暴露瑕疵。
- 自动绑定生成的是参数、网格与变形关系。转头角度、物理幅度、姿态风格及动作节奏需要针对角色调整。一个 demo 中能动，不等同不同角色都能采用同一套绑定质量。
- 不同导出格式的兼容范围不同。自有 WebGL 预览、Cubism Core 可加载的 `.moc3`、可在 Cubism Editor 继续编辑的 `.cmo3` 是不同交付结果，应按目标运行环境逐项验收。
- Agent 可以按脚本检查文件、截图和姿态矩阵，也能据此迭代。它仍依赖明确的质量标准与可观察的失败信号，不能由“用了 Agent”推导出无人验收。

## 对 z-pet 的直接影响

z-pet 当前素材合同是 PNG / WebP 状态图。作者链路把图片生成、背景处理、图片 QA 和 `.zpet` 打包串联，运行时通过动作组与路由选择静态素材；没有发现 Cubism 模型加载或播放路径。制作工具 `z-pet-tool` 位于独立仓库，主应用运行时消费 `.zpet` 包。[制作管线架构](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md) [包 manifest](../../../src/suite/pet-suite-package-manifest.ts) [运行时舞台](../../../src/runtime/pet-stage.ts)

因此，这项进展短期可以减少角色素材拆分、补图和候选动作图制作成本，也可能让 Agent 在一次创作中生成更多一致的姿态图。若角色以实时连续变形、面捕或 Cubism 工程形式进入 z-pet，则还需要评估运行时、包格式、导入校验、制作工具、动作路由和资源成本的整套变化。浏览器 Live2D-style demo 本身不能直接作为当前 `.zpet` 资产导入。

对现有产品最稳妥的事实判断是：模型和 Agent 正在降低静态立绘到可动角色的制作门槛，但 z-pet 当前主要消费图像套组，因而最直接的收益是降低生成整套静态动作图的成本。是否增加原生绑定模型支持，是独立的产品与架构决策。

## 来源

- Google DeepMind，Nano Banana 3 官方发布说明，2026-12-08，关于对象编辑、图层拆分、补出遮挡和角色一致性。[官方文章](https://blog.google/innovation-and-ai/models-and-research/gemini-models/nano-banana-3/)
- Live2D 官方 Cubism Editor 手册，PSD 分层素材导入。[PSD import](https://docs.live2d.com/en/cubism-editor-manual/psd-import/)
- [LangCore Live2D Studio](https://github.com/Misakago/langcore-live2d-studio) 及 [B 站演示](https://www.bilibili.com/video/BV1vgCez2Ekv/)，Nano Banana 图层与自有 WebGL2 动画管线案例。
- [LobeHub Live2D Editor](https://github.com/lobehub/lobe-live2d-editor)，自有 `rig.json` 与 WebGL2 案例。
- [Live2D From Image](https://github.com/shino369/live2d-from-image) 与 [PSD2Live](https://github.com/tsunehimatoi/psd2live)，Agent 协作、自动绑定及 Cubism 导出路线。
- [image-to-live2d](https://github.com/lvhaojie456/image-to-live2d)，分层、补图、自动绑定、导出及验证路线。
- [Iki](https://github.com/zeikar/iki) 与 [Live2dMaker](https://github.com/kh4c/Live2dMaker)，非 Cubism 的 Agent 绑定和自有运行时示例。
