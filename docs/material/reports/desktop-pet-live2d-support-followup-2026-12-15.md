# 桌宠竞品 Live2D 支持与 Nano Banana 3 跟进

调查时间为 2026-12-15。范围涵盖 z-pet 既有桌宠竞品清单、Live2D 模型运行时导入能力，以及 Nano Banana 3 发布后的公开项目响应。

核对依据包括项目 README、使用手册、FAQ、发布页和源码文档。未安装或运行第三方应用，功能与兼容性按项目公开说明记录。

## 结论

- 既有竞品里确有直接加载 Cubism 模型的桌面伴侣，包括 AIRI、Project N.E.K.O.、Open-LLM-VTuber 和 `git2968/Desktop-pet`。它们的导入方式从设置界面选择模型包，到手动放置目录并编辑配置都有。
- Nano Banana 3 于 2026-12-08 发布。发布后数日出现了把图像拆件、绑定和桌宠预览放在一起的新工具，但不少工具运行的是自己的 WebGL rig。项目名和演示中的“Live2D”不自动代表能读取 Cubism `.moc3` 模型。
- 目前最直接的 Nano Banana 3 桌宠案例是 `Return7-T/nano-live2d-studio`，README 描述了 Gemini 图像拆件、自有 WebGL2 动画和 Windows/macOS 透明桌宠。它导入导出分层 PSD 与自有 ZIP，没有声明支持 `.moc3`。
- 新发布并明确走向 Cubism 文件的路线是 `shino369/live2d-from-image` 配合另行安装的 PSD2Live。它把图像拆层、校准与绑定步骤串起来，项目说明可导出 Cubism 5 `.moc3`，同时保留人工检查环节。它是角色制作工作流，不是桌宠宿主。
- 既有桌宠项目里尚未找到在 Nano Banana 3 发布后，把该模型整合为内置角色生成器的明确证据。现有公开跟进主要在角色制作工具和自有动画运行时。

Nano Banana 3 的官方图像能力包含图层拆分和对象编辑。Cubism 的模型数据及变形、动作、物理仍需后续工具建立，不能把分层图片本身视为可播放的 Cubism 模型。[Google 发布说明](https://blog.google/innovation-and-ai/models-and-research/gemini-models/nano-banana-3/) [Live2D 文件类型说明](https://docs.live2d.com/en/cubism-editor-manual/file-type-and-extension/)

## 既有桌面伴侣的 Live2D 支持

| 项目 | 公开说明中的导入方式与范围 | Nano Banana 3 发布后的响应 |
| --- | --- | --- |
| [AIRI](https://github.com/moeru-ai/airi) | 桌面端设置的 Models 页面可导入完整 Live2D ZIP。手册说明模型需含 `.moc3`。支持 Apple Silicon macOS。需留意项目有 Cubism 5 模型渲染问题记录，当前手册对应版本的渲染兼容不应仅凭 ZIP 导入能力推定。 | 未找到内置 Nano Banana 3 生成或拆件步骤的证据。 |
| [Project N.E.K.O.](https://github.com/Project-N-E-K-O/N.E.K.O.) | 官方 FAQ 说明可在「角色管理」→「角色外形」选择已有模型或导入自有 Live2D 模型。支持 Apple Silicon Mac 桌面版。 | 12 月 10 日 nightly 有桌面与 Live2D 改动记录，未见 Nano Banana 3 相关说明。 |
| [Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber) | 文档说明支持 Cubism 3–5。用户需把模型放进 `live2d-models` 并编辑 `model_dict.json` 和应用配置，属于手动部署。 | 未找到模型生成或 Nano Banana 3 集成的公开说明。 |
| [git2968/Desktop-pet](https://github.com/git2968/Desktop-pet) | README 声明支持 Cubism 4 模型、动作和表情，并从分类目录扫描 `.model3.json`。项目主要面向 Windows，最后一次公开 push 为 2026-08-15。 | 未找到跟进提交或 Nano Banana 3 使用说明。 |
| [TonyNa-code/desktop-pet](https://github.com/TonyNa-code/desktop-pet) | 设置界面可导入 `.model3.json` 及其资源目录，也可导入只含单个模型的 ZIP。文档记录 macOS Live2D 显示与交互测试，范围以 Cubism 3/4 为主。0.5.0 在 2026-10 发布，早于 Nano Banana 3。 | 已有 Live2D 导入，但不是 Nano Banana 3 发布后的新增能力。 |

AIRI 的模型选择和导入流程见[官方手册](https://airi.moeru.ai/docs/en/docs/manual/tamagotchi/setup-and-use/#models)，兼容问题见 [Cubism 5 议题](https://github.com/moeru-ai/airi/issues/3291)。N.E.K.O. 的导入与平台说明见[官方 FAQ](https://project-neko.cn/faq/)，最近 nightly 见[发布页](https://github.com/Project-N-E-K-O/N.E.K.O/releases)。Open-LLM-VTuber 的模型安装步骤见[Live2D 指南](https://github.com/Open-LLM-VTuber/open-llm-vtuber.github.io/blob/main/i18n/en/docusaurus-plugin-content-docs/current/user-guide/live2d.md)。`git2968/Desktop-pet` 的范围见[项目 README](https://github.com/git2968/Desktop-pet)。TonyNa 的版本与模型格式范围见[0.5.0 发布页](https://github.com/TonyNa-code/desktop-pet/releases/tag/v0.5.0)和[Live2D 指南](https://github.com/TonyNa-code/desktop-pet/blob/main/docs/live2d.md)。

### 既有清单中的边界案例

- [Coopanion](https://github.com/Pal-AI-Lab/Coopanion) 的既有报告发现，第三方形象包的沙盒可通过资源接口读取 `.moc3`。当前项目 README 没有说明内置 Live2D 模型管理或用户导入流程，因此这里把它记为可扩展接口线索，不等同于已验证的 Cubism 桌宠导入器。
- [CrossPet](https://github.com/lokicorvus/crosspet) 的自定义角色合同以单张 idle WebP 和角色配置为主，未发现 Cubism 模型导入入口。
- [Miru](https://github.com/kiyotakali/Miru) 当前 README 提及 Live2D，但其桌面 Live2D 角色仍列于路线图，不能按已交付能力统计。

这些项目状态承接 2026-12-07 的[竞品全景调查](./ai-desktop-pet-competitor-landscape-research-2026-12-07.md)与 2026-06-19 的[桌宠竞品清单](../../navigation/2026-06-19-desktop-pet-competitor-research.md)。旧调查对 Coopanion 的表述应按上述“可扩展接口线索”理解。

## Nano Banana 3 发布后的新工具

| 项目 | Nano Banana 3 负责的环节 | 动画格式与桌宠能力 |
| --- | --- | --- |
| [NanoLive2D Studio](https://github.com/Return7-T/nano-live2d-studio) | README 描述从图像生成或拆分约 38 个透明角色部件。需要用户提供 Gemini API Key 才能运行在线拆件。 | 自有 WebGL2 rig、面捕和口型同步。README 描述 Windows/macOS 原生透明桌宠，可导入导出 PSD 与自有 ZIP，没有 Cubism `.moc3` 声明。 |
| [LangCore Live2D Studio](https://github.com/Misakago/langcore-live2d-studio) | 展示 Nano Banana 3 辅助生成和拆分 47 个角色图层。 | 自有 WebGL2 渲染、物理和面部跟踪。项目有本地桌宠叠加模式说明，公开材料没有 Cubism `.moc3` 导出声明。 |
| [Lobe Live2D Editor](https://github.com/lobehub/lobe-live2d-editor) | 提供可选 Nano Banana 3 图像拆层工作流和脚本。 | 浏览器内自有 WebGL2 rig，导出 `rig.json` 与 PNG 资源，不是 Cubism 模型。 |
| [Live2D From Image](https://github.com/shino369/live2d-from-image) + [PSD2Live](https://github.com/tsunehimatoi/psd2live) | Agent 工作流处理分层图像、图层注册、位置校准和质量检查。它可以接收 Nano Banana 3 生成的分层素材，但项目没有声明内置 Nano Banana 3 API。 | 项目宣称通过另行安装的 PSD2Live 导出 Cubism 5 `.moc3`、纹理和 VTube Studio 文件。仍需要检查配准、姿态与动作效果，且该工具链本身不是桌宠运行时。 |

NanoLive2D Studio 的[项目说明](https://github.com/Return7-T/nano-live2d-studio)同时描述拆件和桌宠入口。LangCore 的[中文文档](https://github.com/Misakago/langcore-live2d-studio/blob/main/docs/README.zh-CN.md)与[演示](https://www.bilibili.com/video/BV1vgCez2Ekv/)描述其拆件和自有渲染工作台。Lobe 的[格式说明](https://github.com/lobehub/lobe-live2d-editor#-compared-with-cubism)明确区分自有 rig 和 Cubism。Live2D From Image 的[导出说明](https://github.com/shino369/live2d-from-image#exercise-the-actual-exporter)要求另行安装 PSD2Live，并对导出模型做验证。该组合适合作为 Nano Banana 3 图层的后续制作路线，文档没有证明它已将 Nano Banana 3 集成为内置步骤。

截至调查日，对新发布响应最快的是作者工具、图像拆层与 WebGL 动画工作台。它们降低了从单张立绘制作可动角色的门槛，但与现有桌宠导入 Cubism 文件是两类不同能力。可直接迁移到既有宿主的链路需要产出该宿主可读的模型格式，或由宿主实现相应的自有 rig 兼容。

## 对 z-pet 的当前关系

z-pet 的 `.zpet` 素材清单接受 PNG 与 WebP。运行时没有发现 `.model3.json` 或 `.moc3` 的解析与渲染路径。因此，Nano Banana 3 拆出的部件或自有 WebGL rig 不能直接作为当前套组导入。短期可复用价值是借它生产风格一致的静态动作图。将 Cubism 或别的 rig 纳入套组仍涉及格式、运行时和作者工具的独立取舍，本文不据此提出产品决定。[z-pet 素材清单](../../../src/suite/pet-suite-package-manifest.ts) [制作链路调查](./nano-banana-live2d-agent-pipeline-research-2026-12-15.md)

## 证据边界

本文按公开文档和仓库页面核对，没有安装第三方桌宠，也没有逐个运行生成或导入流程。项目公开的格式支持、平台和兼容范围是维护者自述。Nano Banana 3 发布后“未找到集成证据”表示此次检索没有发现公开说明，不代表私有分支或未发布功能不存在。
