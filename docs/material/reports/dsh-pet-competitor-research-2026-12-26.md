# dsh-pet 调查：产品形态、素材链、生态与同构性核对

核对日期：2026-12-26（UTC+8）。来源类型：本机只读源码阅读（`PC2005-cloud/dsh-pet` 浅克隆，标签 `v0.4.14`，提交 `41adc39`）、GitHub 与 npm API 当日快照、Web 搜索二手资料，以及维护者本机试用留下的配置与日志（只读、脱敏）。没有把 dsh-pet 当作产品做功能验收；同机待机开销实测见[实测与架构对照报告](./desktop-pet-idle-cost-same-machine-measurement-2026-12-26.md)。触发问题：维护者试用后认为 dsh-pet 与 z-pet 高度同构，要求调查差异化空间。本文只记录调查证据与建议，不构成产品决定。z-pet 侧对照以 `dev` 的 `781d2252` 为准。

## 结论先行

- **dsh-pet 是 DeepSeek Harness（DSH）的 Cordis 插件，有三种运行形态**：DSH Web 界面内的浏览器 overlay、由 Electron helper 承载的桌面透明置顶窗、不依赖 DSH 的独立模式（Node CLI 与 Electron 绿色包）。README 自述「只做桌宠本身，不碰 DSH 内核」，新功能须先开 issue，「偏离太远的需求一般不会做」。
- **体量主要来自宿主与角色。** DSH 当日 300,412★（2026-08-13 创建，官方开源 agent harness，没有官方桌宠）；dsh-pet 当日 7,430★、712 fork，2026-08-14 创建，单人主导（首位贡献者 513 次提交，第二位 12 次），npm 近 30 天下载 264,710 次。v0.4.14 的 Release 资产下载以 Windows 为主（win-x64 8,349，mac-arm64 324，linux 200）。12-07 的[品类调查](./ai-desktop-pet-competitor-landscape-research-2026-12-07.md)记录为 7,078★，19 天增加 352。
- **素材是 115 段透明视频。** VP9-alpha WebM（640×360，共约 56 MB），Safari / WebKit 改用 HEVC-alpha `.mov`；仓库内只有一只内置角色。
- **自造宠物的实际门槛高。** 流程是 AI 视频工具生成绿幕视频、Python 脚本抠像与转码、手写配置、`dsh plugin add` 安装；仓库内全部动作走的是 Premiere 手工抠像路线。所谓 pet pack 是目录约定，没有单文件包、版本、导入界面或市场。
- **有 AI 能力但不是 agent。** 碎碎念、对话、语音、待办提醒、余额展示和可选的外接记忆都有；生成路径里没有工具调用，也没有任意文件读写或 skills。
- **与 z-pet 的同构集中在同一个角色和同一个外壳。** z-pet README 单独展示的社区角色「鲸鱼娘」与 dsh-pet 的内置角色出自同一社区二创原型；两者都是桌宠加气泡加对话。再往下一层，两家的素材形态、包格式和大脑归属不同，见第 6 节。
- **用户声音显示三类诉求并存**：看 agent 状态的工具价值、把桌宠当陪伴的情感价值、对角色的周边式喜爱。最热的抱怨是「太闹」（乱走、动作太密、全屏游戏抢焦点）。
- **两家的优势落在不同的时间点。** dsh-pet 的优势（动画、物理、语音、主动开口）在打开的第一分钟就能看到；z-pet 独有的东西（人格深度、记忆延续、文件助理、开放包）不在首次打开的界面上。可选方向见第 7 节，是否采纳由维护者裁决。

## 1. 来源和方法

| 对象 | 取证方式 | 日期 |
| --- | --- | --- |
| dsh-pet 源码 | 本机浅克隆 `v0.4.14`（`41adc39`）：只读阅读 README / INSTALL / CONFIG / FEATURES / API / CORDIS / MAKE-YOUR-OWN-PET，以及 `dsh-pet/src`、`runtime/electron-helper`、`dsh-pet/assets/config.jsonc`、`scripts/`、`prompts/` | 2026-12-26 |
| dsh-pet 试用痕迹 | 维护者本机 `~/.dsh/dsh-pet/` 下 `standalone-ai.json`（脱敏）、`memory.json`、`logs.txt`，只读 | 2026-12-26 |
| 仓库与下载 | GitHub Repos / Releases / Contributors / Tags / Search API，npm downloads API；关键数字在落档前由主调查逐项复核 | 2026-12-26 |
| 生态 | GitHub Search API、dsh.so 桌宠专题页、DSH Discussions、各衍生仓库 README | 2026-12-26 |
| 社区 | Web 搜索：X、V2EX、Reddit、B 站、知乎、腾讯云开发者与 CSDN 教程（搜索摘要，二手） | 2026-12-26 |
| z-pet 对照 | `dev` 的 `781d2252`：产品与架构文档、相关代码入口 | 2026-12-26 |

补充说明：

- star、fork、下载量都是 2026-12-26 当日快照，品类热度下衰减很快，引用时注意时效。
- 源码结论基于 `v0.4.14` 单个提交，未追踪此后的变更；本地克隆是浅克隆，首次提交日期取自 GitHub Repos API 的创建时间。
- 社区条目（X、V2EX、B 站、知乎）为搜索摘要，没有逐条打开原文；数字类结论以 API 复核为准。
- 第 5 节品类背景中 Codex 桌宠规格、petdex 收录数量和商业产品信息来自子调查的网页转述，未逐条打开原文。

## 2. 基本盘

- 仓库 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)：2026-08-14 创建（比 DSH 晚一天），最后推送 2026-12-12；7,430★、712 fork、29 个开放 issue（issue 累计 336）；代码 MIT。46 个 tag（含 `assets-videos`、`assets-mov` 两个素材 tag），44 个 Release，从 v0.1.0（2026-09-02）到 v0.4.14（2026-12-12）；README 说明「小修不单独发版，累计到下一版」。
- 形象：社区二创的 DeepSeek「大肥鱼」鲸鱼娘，非 DeepSeek 官方形象。README 注明原型「溟月」出自 B 站 @上善无形，DeepSeek 版设计出自 B 站 @ZipZipPipe，形象授权 CC BY-NC-SA 4.0，「不可以以任何形式商业化」。
- 平台：插件形态随 DSH 跑在浏览器和 Electron 桌面应用里；独立绿色包提供 win-x64、linux-x64、mac-arm64（未公证）。
- 独立模式的能力边界：INSTALL.md 写明没有凭据与模型连接时，余额、碎碎念、对话、系统通知不可用；配置好后碎碎念与对话可用。维护者的试用记录与此一致。

## 3. 源码解剖

本节的源码路径：`runtime/…`、`assets/…` 相对 dsh-pet 仓库的包目录 `dsh-pet/`；`host/…`、`standalone/…` 相对其 `src` 目录。行号对应 `v0.4.14`。

### 3.1 运行形态与渲染

- 三种形态共用同一份行为逻辑：`shared` 是与 DOM 无关的共享核（物理、动画链决策、状态协议），浏览器端、桌面 helper 和 Node 宿主都消费它。
- 渲染是纯透明视频，不是序列帧或 canvas：每只宠物两个 `<video>` 元素做 A / B 双缓冲（`dsh-pet/runtime/electron-helper/sprite/init.js` 第 164–167 行），换段时后台元素换源、加载完成后交叉淡入（`dsh-pet/runtime/electron-helper/sprite/playback.js`）。循环段播完原地续播，注释写明「换源会重建整条播放链，代价更大」（`dsh-pet/runtime/electron-helper/sprite/playback.js` 第 110 行）。
- 素材不全部预载：桌面模式把 URL 直接交给 `<video>` 流式加载，浏览器模式每槽位保留一个 Blob，换源即释放。
- 性能相关的实现事实（关后台节流、Windows 关硬件加速、窗口余量等）在[实测与架构对照报告](./desktop-pet-idle-cost-same-machine-measurement-2026-12-26.md)第 4 节展开。

### 3.2 功能面

| 能力 | 实现事实（`v0.4.14`） |
| --- | --- |
| 动画状态 | `dsh-pet/assets/config.jsonc` 的池与 webm 文件名一一对应：`idle`、`turn`、`drag`、`clicks`（5 段）、`impacts`、`moves`（3 段）、`categories`（随机小动作 5 类共 80 段）、`sleep`（入睡 / 循环 / 醒来三段接力）、`baifan`（小游戏专用）；事件类有余额 6 档、碎碎念 3 段、工作状态 6 档 |
| 随机链权重 | `animationWeights` 为 `idle` 10、`turn` 5、`move` 5（`dsh-pet/assets/config.jsonc` 第 511–513 行），其余归随机动作 |
| 交互与物理 | 点击音效；拖拽甩抛、重力、反弹、宠物互撞（动量守恒）、Q 弹挤压；双击弹弓；自主走位；多屏与异构 DPI 线性化；移动端触屏、倾斜改重力、摇一摇 |
| 气泡 | 头顶多槽位；工作状态按工具 / 命令生成台词（如读文件、`git push`）；碎碎念配 27 张内置表情包；待办、笔记、余额、天气面板挂在气泡槽 |
| 其他 | 多开同屏；四角定位与屏宽占比；托盘；右键菜单可配；睡觉状态机含梦话；「吃白饭」小游戏；窗口隐藏时弹系统通知，点击唤回 DSH |

### 3.3 AI 与数据边界

- **碎碎念**：周期默认 300 秒，用宿主 `ctx.llm.stream` 生成一句话，system 为一段人设提示词加名字、时间、节日、天气等「当下」信息（`host/whisper.ts`、`host/environment.ts`）。试用日志显示到期时间跨启动保留：启动后若已到点会立即生成。
- **对话**：完整聊天窗，历史落盘 `memory.json`，每轮带最近 N 轮（默认 10），超 30 分钟的历史给用户消息打时间戳；模型可用 `[图:名称]` 选表情包、`[动作:名称]` 点播一段动画（`host/chat.ts`、`host/plugin/chat-memory.ts`）。维护者试用留下的 `memory.json` 每条回复带 `meme` 与 `action` 两个字段，与此一致。
- **记忆**：provider 注册表，内置 `native`（滚动窗口）与 `powercontext`（外接本机 RAG 服务，默认 `http://127.0.0.1:8000`）（`host/chat-memory-provider.ts`、`host/memory/powercontext.ts`）。
- **语音**：TTS（edge-tts、DeepSeek TTS、宿主实现三选）与按住说话的 ASR（`host/voice/`，25 个模块）。
- **没有 agent 能力**：`host/chat.ts` 与 `host/whisper.ts` 的生成路径里没有 `tools` 或 function call 参数；文件访问限于自己的插件数据目录；没有 shell 和 skills。
- **独立模式的 AI**：自带 OpenAI 兼容与 Anthropic 客户端，硬编码 DeepSeek 官方、opencode Go、commandcode 与自定义四处（`standalone/services.ts`）。
- **对外接口**：宿主暴露 49 条 HTTP 路由（`openapi.yaml`，仅监听 127.0.0.1）和 Cordis 服务，供第三方插件驱动桌宠；README 把它定位为 DSH 插件生态的「实体出口」。HTTP 接口无鉴权，文档自己写明。

### 3.4 pet pack 格式

- 是目录约定，不是单文件包：`$DSH_HOME/dsh-pet/pet/<种类名>-config.json` 加 `<种类名>-animation/*.webm`；设置页能列出种类并写回配置。
- 隔离严格：包只查自己的素材目录，`animations` 与 `animationWeights` 必须写全，缺项按配置错误处理（`host/config/read.ts`、`host/config/validate.ts`）。
- 没有清单版本号、格式版本字段、单文件封包、导入界面或市场；新增一种要在仓库外手工建目录并手写 JSON（CONFIG.md「方式四」）。

### 3.5 自造流程

[MAKE-YOUR-OWN-PET.md](https://github.com/PC2005-cloud/dsh-pet/blob/main/MAKE-YOUR-OWN-PET.md) 的完整步骤：

1. 用 AI 视频工具（可灵、Runway、豆包；本项目素材由豆包生成）按提示词配方为每个动作生成一段 10 秒绿幕视频（16:9，首尾帧标准站立，逐秒分解）。
2. 跑 Python 脚本：水印遮罩、抠像（自动 HSV 色键，或 Premiere 手工抠像后导入）、归一化到 2160×1215、转码为 640×360 WebM，macOS 另转 HEVC-alpha。
3. 把文件复制进插件目录，手写配置，`dsh plugin add` 安装，`npm publish` 发布。

依赖 Python 3、ffmpeg、numpy、scipy；脚本里的 ffmpeg 路径按 Windows 硬编码。文档写明「本项目全部采用路线 B（全部动作均为 PR 手工抠像）」，自动抠像保留为兜底。应用内没有任何生成入口。

### 3.6 工程与安全观察

- 代码规模：`dsh-pet/src` 741 个 TypeScript 文件，其中 271 个测试文件；另有 Electron helper 34 个 JS 文件。设置页支持 7 种界面语言。
- 安全姿态：本机 HTTP 接口无鉴权（自述）；独立模式的 API Key 明文保存在 `standalone-ai.json`（文件权限 0600）；外接记忆服务的 token 默认为空，填入后同样明文落盘；Electron 运行时首次使用时从 npmmirror 自动下载。
- 质量门禁在本地 `prepack`（类型检查、lint、循环依赖、OpenAPI 漂移、素材健康检查），仓库没有 PR 测试工作流。

## 4. 生态与用户声音

### 4.1 衍生与周边

GitHub 搜索 `dsh-pet` 命中 1,216 个仓库（模糊匹配，含同名与提及）。以下 star 为 2026-12-26 API 快照：

| 项目 | star | 定位（原话或描述） |
| --- | ---: | --- |
| [crafter-station/petdex](https://github.com/crafter-station/petdex) | 4,451 | 面向 Codex、Claude Code、DSH 等多个 agent 的宠物画廊，带一条命令安装的 CLI 和桌面端 |
| [MerZlin/dsh-pet-indesktop](https://github.com/MerZlin/dsh-pet-indesktop) | 3,485 | Python + PySide6 独立桌宠，脱离 DSH 运行；分带对话与不带对话两种版本 |
| [kirito1207/claudia-pet](https://github.com/kirito1207/claudia-pet) | 101 | 把同一玩法搬到 Claude |
| [Tony-Chen-Stark/dsh-pet-android](https://github.com/Tony-Chen-Stark/dsh-pet-android) | 152 | 安卓悬浮宠，无 AI、无网络 |
| [Andersen216/dsh-whale-girl-live2d](https://github.com/Andersen216/dsh-whale-girl-live2d) / [A8Chann/dsh-pet-live2d](https://github.com/A8Chann/dsh-pet-live2d) | 105 / 87 | Live2D 化 |
| [louke6572/dsh-Dfy](https://github.com/louke6572/dsh-Dfy) | 105 | 余额挂件、宠物、QQ 卡片与本地记忆合一 |
| [zhu1090093659/dsh-pet](https://github.com/zhu1090093659/dsh-pet) | 80 | 多宠加好感度 |
| [so1lab/so1_dafeiyu](https://github.com/so1lab/so1_dafeiyu) | 75 | 让宠物感知鼠标、文件、窗口 |
| [Yi-111-a/dsh-jingling](https://github.com/Yi-111-a/dsh-jingling) | 50 | 本地优先的 AI 陪伴桌宠 |

衍生项目补的都是 dsh-pet 本体没有的东西：脱离宿主运行、可选的对话、原生单文件、Live2D、好感度、屏幕感知。dsh.so 的桌宠专题页收录 14 个桌宠插件，页面文案是「会话进行到哪一步、是否需要你审批、还剩多少额度，一眼就能看到」；其中 [MeteorNOX/DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（只看余额的鲸鱼娘挂件）当日 7,755★。

### 4.2 用户声音

- **GitHub issue**（累计 336，开放 29）。评论最多的是 Wallpaper Engine 联动接口（#122）、「能不能提供选项别让他移动」（#175）、桌宠与游戏抢焦点和多显示器裁切（#113、#139、#44）、减慢或减少动作的选项（#277）。多个 issue 自带根因分析和修复方案，用户以开发者为主。
- **社交平台**（搜索摘要）：X 上被称作「全民女儿」「大肥鱼」，有「QQ 宠物怀旧」的讨论；V2EX 有《教你如何多快好省来养大肥鱼》；B 站有安装教程、DIY 个性对话方法，以及 Live2D 版、「分身、唱歌、语音互动」的衍生视频；知乎有一键安装对话版的专栏，注明动画素材来自 dsh-pet。Hacker News 上没有条目。
- 应用宝出现过两个套壳打包的同名应用，搜索结果自带套壳风险提示。

### 4.3 三重身份

同一只桌宠被当作三种东西：agent 状态指示器（dsh.so 专题页文案与六档工作状态指向的工具价值）、情感陪伴（碎碎念、对话、语音和「太闹」抱怨的来源）、DeepSeek 周边和眼睛糖果（二创、套壳应用与跨品牌移植的来源）。

## 5. 品类背景

以下为子调查的网页转述，未逐条打开原文，仅作背景：

- **OpenAI Codex 桌宠**：Codex 桌面应用内置，自定义宠物是 `~/.codex/pets/<id>/` 下的 `pet.json` 加 `spritesheet.webp`；v1 规格 8 列 × 9 行、每帧 192×208，v2 增至 8×11，9 条状态行。官方社区帖里最高频的诉求是一个「带预览、元数据和作者署名的包格式」。
- **素材池**：petdex 画廊收录 5,477 只宠物（子调查读数），CLI 的 npm 近 30 天下载 4,937 次（API 复核）；[awesome-codex-pet](https://github.com/legeling/awesome-codex-pet) 收录 409 只，分类含游戏角色、动漫角色、原创角色、吉祥物。
- **其他官方动作**：Claude Code 的 `/buddy` 是终端 ASCII 宠物；腾讯 WorkBuddy 带桌宠皮肤。
- **与 z-pet 能力面更接近的独立项目**：[kallen-noelle/aipets](https://github.com/kallen-noelle/aipets)（大模型选动作、长期记忆、MCP 工具、语音）当日 13★，单人、无许可证、无 Release，社交平台检索不到讨论。
- **z-pet 公开仓库**当日 2★（2026-12-06 创建）。官网下载量与交流群规模本文没有数据。
- **评测与流失**：横评常比的维度是资源占用、记忆、联网与工具、自定义角色格式、隐私、价格、平台；常被提到的流失原因是占用与卡顿、新鲜感过后没有工作流价值、分心。

## 6. 与 z-pet 的逐项对照

按「用户想做的事」对照，而不是按功能清单。z-pet 侧为 0.3.0 现状（子调查核对 `dev` 文档与代码）：

| 用户想做的事 | dsh-pet | z-pet 0.3.0 |
| --- | --- | --- |
| 装好就有一只活泼的宠物 | 115 段视频、物理、音效、语音 | 静态图加 8 个动作模板，状态内没有逐帧播放 |
| 用自己喜爱的那个角色 | 要 AI 视频、抠像、写脚本、手写配置 | 可行：图片库上传或聊天内制作 skill；没有拖放入口（`src-tauri/tauri.conf.json` 第 24 行关闭 drag-drop 且有拦截守卫），应用内不含语义抠图，应用 Hatch 只把图片当生成参考，没有「做出第一只」的引导 |
| 让她以这个角色的身份说话 | 一段人设提示词 | persona、lore、每宠私人 `MEMORY.md` |
| 她先开口 | 周期碎碎念，带时间天气，无记忆依据 | 没有；「持续托付」是第三阶段，尚未接入 |
| 她记得昨天 | 滚动窗口，可选外接 RAG | 主聊天跨日延续、压缩、历史检索 |
| 让她帮忙干活 | 不能 | 文件助理（Pi 执行层） |
| 把桌宠发给别人 | 手工拷目录 | `.zpet` 单文件包，带版本与校验；没有在线 hub，现实渠道是交流群传文件 |
| 不绑定某家模型 | DSH 的模型，或独立模式的 4 家 | 多 provider 加本地模型 |
| 看到我的 agent 在忙什么 | 六档工作状态、系统通知 | 没有；`ops/pet-control.mjs` 能装、切、删套组，不能触发动作组 |
| 同屏多只 | 支持 | 单只活动桌宠加套组切换 |

**同一个角色的事实**：z-pet 的 [README](../../../README.md) 用鲸鱼娘单独演示「角色上下文」，宣传图也含该角色；dsh-pet 的内置角色与它同出一源。z-pet 侧该形象的素材来源与上游许可的对应关系，见 [2026-11-30 素材许可审计](./source-artwork-license-audit-2026-11-30.md)。该形象为 CC BY-NC-SA 4.0。

## 7. 对 z-pet 的含义（调查建议，非决策）

以下为调查中观察到的事实与可选方向，均未实施。

1. **第一印象的角色来源。** z-pet 门面单独展示的社区角色与 dsh-pet 的内置角色同原型，且该形象不可商用。可选的做法是门面改用自有角色和「用户自带图片」的案例，把鲸鱼娘保留为可导入的社区角色。
2. **从一张现成立绘到可用桌宠的最短路径。** 制作 skill 支持以用户图片为最终素材、不必先生图（`.agents/skills/zpet-character-production/references/prerequisites.md` 第 9 行），但要走聊天对话或多步控制台。没有拖放入口、应用内不能抠图、没有引导流程。可选的方向是把这条路径做成首次使用的入口。
3. **帧序列与现成素材池。** Codex 宠物规格公开、存量以千计，z-pet 运行时没有状态内逐帧播放，无法消费。补这项能力同时涉及表现力、包格式演进和常驻开销，需要先做带度量的试验。
4. **开放包与发现渠道。** `.zpet` 已是带版本、校验和预览的单文件包；品类里公开的诉求是包格式，z-pet 缺的是在线 hub、署名展示以及与其他格式的导入导出。
5. **主动行为。** dsh-pet 有周期碎碎念，z-pet 没有任何主动行为；dsh-pet 用户最热的抱怨是太闹（见 4.2）。若做，可以用现有的 `MEMORY.md`、主聊天摘要和「当下」信息，不需要恢复自动长期记忆，且默认应当安静。
6. **DSH 插件方向的证据更新。** [12-07 方向草案](../../draft/pet-product-directions.md)的「轻量 harness 插件」写时只知道 dsh-pet 一个对照；现在 dsh.so 专题页收录 14 个桌宠插件，且在 DSH 内大脑由 DSH 提供，z-pet 的人格与助理优势在那里不成立。宿主无关的薄接口是另一种候选。
7. **基本盘。** dsh-pet 的下载九成以上在 Windows；z-pet 的 Windows 安装包没有 Authenticode 签名，没有开机自启，也没有可公开的常驻内存数字。
8. **一个可选的筛选判据。** dsh-pet 作者公开划定了范围（「只做桌宠本身」「偏离太远的需求一般不会做」），带工具调用与长期记忆的 aipets 被列在 README 的相关项目里。凡是对方一个周末就能加上的能力，不宜当作差异化。

## 8. 数据快照与局限

- 局限一：全部 star、下载量为当日快照。
- 局限二：源码结论基于 `v0.4.14`；浅克隆，未读历史。
- 局限三：社区条目为搜索摘要，未追溯原始出处；B 站播放量等没有抓取。
- 局限四：第 5 节的 Codex 规格、petdex 收录数量、商业产品与评测结论为子调查转述，未打开原文；petdex 的收录数量会持续变化。
- 局限五：z-pet 侧现状为子调查核对，未逐条运行验证；「没有引导流程」一条是从文档缺位推断的。
- 局限六：没有 z-pet 的安装量与用户规模数据，第 5 节的 2★ 只反映公开仓库。
