# AI 桌宠品类竞品全景调查：Coopanion / CrossPet 深度解剖与 2026-12 品类地图

核对日期：2026-12-07（UTC+8）。来源类型：client-derived，GitHub API / raw 源码阅读（经本地代理 7890 取证）与 Web 搜索二手资料；未运行任何竞品应用。触发问题：维护者发现 [Coopanion](https://github.com/Pal-AI-Lab/Coopanion) 与 z-pet 定位重合，担心"这个项目已经被做过，继续推进没有意义"。同日二次触发：维护者转述外部对比笔记，点名 [CrossPet](https://github.com/lokicorvus/crosspet) 的"一张待机图就能运行"与"自建角色响应多个 AI"，当日补做第 3 节深度解剖。本文只记录调查证据与建议，不构成产品决定。

## 结论先行

- **"AI 桌宠陪伴"这一笼统定位已是红海**：GitHub "AI desktop pet" 检索命中 1,236 个仓库、"AI 桌宠" 726 个；专门清单 [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion)（1,342★）收录 264 个项目链接。头部项目体量远超 Coopanion：[airi](https://github.com/moeru-ai/airi) 52.1k★、[cc-haha](https://github.com/NanmiCoder/cc-haha) 15.8k★、[Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber) 15.2k★。
- **Coopanion 不是这个品类最大的，而是打磨最完整的后起者**：2026-09-23 开源（仓库创建与 v0.1.0 发布同分钟），2.5 个月 4.1k★，Electron + 自研 Cortico 框架（MIT），差异化在语音（本地 ASR）+ CUA（截屏看屏幕、模拟键鼠）+ World 扩展市场；协议从 MIT 收紧为 AGPL-3.0 + CLA（v0.1.11，2026-10-03 起）。
- **CrossPet（705★）是"跟着编程工具干活"路线的成熟样本**：自己不调用任何模型（唯一联网行为是查 GitHub 新版本），靠 16 个 AI 编程工具的钩子事件驱动角色换装与演状态动作；自定义角色"一张 idle 图 + 几行 JSON 就能跑"，自带场景演练控制台（见第 3 节）。它不进陪伴聊天红海，压的是"跟着 AI 干活"叙事与创作生态的低门槛侧翼。
- **Coopanion 桌宠动画不是序列帧**：是自研 Live2D-like 部件化 rig（PNG 拆件贴图 + rot/warp deformer 树 + WebGL 逐帧变形），形象包 api 2 契约沙盒加载，且支持第三方直接喂 Live2D `moc3` 模型。与 z-pet"静态整帧图 + motion token 效果层 + 动作组路由"是两条完全分开的技术路线，分叉根源是各自创作生态的取舍（AI 生图整图产线 vs 手工拆件绑骨）。
- **z-pet 的三条主线中，"陪伴聊天"撞车最严重，"文件助理深度"正在被蚕食，"创作生态"仍是空隙**：桌宠文件助理方向已有早期动手者（[lingling-desktop-pet](https://github.com/linggan121/lingling-desktop-pet)、[wimipet-agent](https://github.com/jiran214/wimipet-agent) 的多宠工作空间与 z-pet 多宠切换几乎同构）；创作生态最接近的只有 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的 AI 视频造宠素材链（7.1k★）和 [awesome-codex-pet](https://github.com/legeling/awesome-codex-pet) 的形象包画廊（1.3k★），均无 z-pet 级别的动作编辑器 + 开放包格式 + Hatch 生成 + 作者产线组合。
- **调查建议（非决策）**：把公开叙事重心从"一只会陪你的 AI 桌宠"移向"桌宠创作平台 + 能干活的桌宠"，避免在陪伴红海与 50k★ 头部正面竞争；开源发布前尽快确定这一定位表述，占位窗口随品类爆发在收窄。是否采纳由维护者裁决。

## 1. 来源和方法

| 对象 | 取证方式 | 日期 |
| --- | --- | --- |
| Coopanion | 仓库树 GitHub API + `README_zh.md`、`web/kit/rig.js`、`web/figure-frame.js`、`web/motion-frames.js`、`web/whale/model.json`、`web/coo/figure.json` raw 源码阅读 | 2026-12-07 |
| CrossPet | 仓库树 GitHub API + `README.md`、其 docs 目录下《自定义角色》、`characters/claude/character.json` raw 源码阅读 | 2026-12-07 |
| 品类检索 | GitHub Search API 三关键词（"AI desktop pet" / "AI 桌宠" / "desktop pet LLM"），按 star 排序取前 8 | 2026-12-07 |
| 关键仓库数据 | GitHub Repos API 逐仓核对 star 与 push 时间 | 2026-12-07 |
| 品类清单 | [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion) README 全文（502 行，264 个收录链接） | 2026-12-07 |
| 社区 | Web 搜索：Reddit（r/SillyTavernAI、r/LocalLLaMA、r/linux_gaming）、2026 桌宠横评类文章 | 2026-12-07 |

补充说明：

- 全部 star 数为 2026-12-07 当日 API 快照，品类热度下衰减很快，引用时注意时效。
- Coopanion 源码分析基于当日 `main` HEAD，未逐文件精读；其渲染结论以源码注释与模型 JSON 结构为直接证据。
- CrossPet 分析基于当日 `main` HEAD 的 README、自定义角色文档与角色清单实例；宿主侧姿态特效实现（`app/web/effects.js`）只采用文档描述，未逐行核对；"16 个接入对象"以其支持表口径为准，各钩子实测状态沿用其 README 自述（多项标注"待实测"），本文未真机验证。
- 社区条目（KuroCat 27 万下载、N.E.K.O 7k★、HachimoDock 硬件、B 站"监工派/室友派"横评）为搜索摘要二手信息，未逐一核实原始出处，仅作品类热度旁证。

## 2. Coopanion 深度解剖

### 2.1 基本盘

- 仓库 [Pal-AI-Lab/Coopanion](https://github.com/Pal-AI-Lab/Coopanion)：2026-09-23T01:24Z 创建，01:25Z 发布 v0.1.0——公开当天带完整安装包一次性开源。2026-12-07 时 4,097★、31 open issues、最后 push 2026-12-06，活跃度高。
- 协议演变：v0.1.10 及之前 MIT（v0.1.10 约 2026-09-30），自 v0.1.11（2026-10-03）起改为 **AGPL-3.0-or-later + CLA**。开源仅 10 天收紧协议，配合 Cortico 框架（MIT）独立仓库，形成"内核宽松、应用收紧"结构。
- 技术：Electron + Cortico；平台 Windows 10/11（x64 + Arm64）、macOS 13+（Apple + Intel）、Linux x64（X11/XWayland）；无签名无公证。
- 功能面：屏幕底边走动桌宠 + 气泡聊天；按住说话键语音（FunASR/Whisper 本地 ASR，可选转写服务）；记忆 `PARTNER.md` + 按主题日期整理（Git 留版本）；13 家模型供应商 + ChatGPT 账号登录；闹钟、节日、OBS 透明导出；World 扩展市场（QQ 机器人、画室、小游戏）；匿名遥测 + 自动更新。
- **CUA（电脑操作）**：默认关闭，四档询问时机（每轮/操作前/询问一次 30 分钟有效期/从不）；截屏看屏幕 + 模拟鼠标键盘；用户一动键鼠即让位；终端输入与 Win+R 需再次确认；单次唤醒默认 40 次模型请求上限。

### 2.2 桌宠动画路线：Live2D-like rig，不是序列帧

`web/kit/rig.js` 文件头自述："A small Live2D-like renderer: textured grid meshes (parts) hang from a tree of deformers." 要点：

- **部件**：每形象几十张 PNG 拆件贴图（鲸鱼娘 26 部件、猫娘 31 张：`arm_far`、`bangs`、`ahoge`、`cloak`、`tail` 等），贴图铺在 rig 空间矩形上切网格 mesh（默认 6×6 quad，头发 8×12）。
- **骨架**：部件挂 deformer 树，仅两种变换——`rot`（绕 pivot 旋转/缩放/平移）与 `warp`（位移场，做布料头发柔性弯曲）。`model.json` 有完整关节表（`body/waist/neck/armNear/armFar/legBack/legFront/tail/head/ahoge`）与眼球 `feat` 结构（`lash/ball/iris` + `lidFit/rimFit` 拟合系数——眨眼、眼神跟光标是参数计算）。
- **逐帧绘制**：CPU 遍历 deformer 链变形网格顶点 → WebGL 1/2 自写 shader 绘制；`@mix` 双贴图 crossfade 做配色切换淡入淡出，`multiply` 混合做投影层，逐部件 z 序 / alpha / tint。
- **动画程序化、时间驱动**：`motion-frames.js` 提供帧率无关缓动（`1-e^(-rate·dt)`）与 tween 曲线，动效高/中/低三档跟随系统"减少动态效果"；走动/下落/拎起/甩飞是形象包 JS 内物理状态机（`arrived/interrupted/throw/crash/touch` 事件，甩晕叠 dizzy 表情）。
- **第三方形象包 api 2 契约**：ESM 模块 + 沙盒 iframe（opaque origin，CSP 限 pet server 资源，其余 postMessage），body 实现 `step/layout/do/walk/pointer/setScheme`；manifest 带 `axes`（配色轴）、`vocab`（37 动作词汇）、`moves`、`can`。**沙盒明确支持 `fetch(asset('model.moc3'))`——第三方可直接使用 Live2D 官方模型**。

### 2.3 与 z-pet 动画路线的关系

两条路线完全分开：Coopanion 靠参数化变形出连续动作，素材量小但制作管线复杂（拆件+绑骨+调 pivot），AI 生图产线用不上，三只内置形象全为手工精雕；z-pet 是静态 PNG/WebP 整帧图（开放包格式明确只收 png/webp，理由"强依赖 AI 生成图片、透明通道和静态可控表现"，见 `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`）+ canonical motion token 效果层（`soft-opacity-breath` 等，见 `docs/architecture/runtime/pet-action-motion-semantics.done.md`）+ 动作组路由。分叉根源是各自创作生态的取舍，属合理差异化而非落后；若未来需要连续动作表现，现实路径是把 Live2D `moc3` 作为可选形象类型接进包格式（包格式 v2 级演进，属产品决策）。

## 3. CrossPet 深度解剖（2026-12-07 同日补充）

### 3.1 基本盘

- 仓库 [lokicorvus/crosspet](https://github.com/lokicorvus/crosspet)：2026-10-03 创建，2026-12-07 时 705★、54 fork，最后 push 2026-12-06，活跃度高。定位一句话："跟着你用的 AI 换形象、跟着 AI 的工作状态做动作"。
- 协议：代码 MIT；角色立绘、文字设定与生图提示词（CrossPet 仓库的 `characters/`、`prompts/`、`images/` 三个目录）为 CC BY-NC-SA 4.0（署名、禁商用、相同方式共享）。立绘大量取自社区既有 AI 拟人二创（README 致谢节逐个标注来源与二创边界）。
- 技术：JavaScript + Swift（macOS）+ WebView2（Windows）；macOS 13+ 同时支持 Apple Silicon 与 Intel、Windows 10+ 单包覆盖 x64/ARM64（约 20 MB）、Linux 实验性由社区维护。无付费开发者签名，靠 `curl | bash` 安装脚本绕过 quarantaine 标记（README 明示并解释原理）。
- **关键定位事实：自己不调用任何模型。** README 隐私节声明 CrossPet 自身唯一联网行为是每 3 小时（及睡眠唤醒时）查一次 GitHub 版本号；额度数字由本机 Codex/Antigravity/DeepSeek 插件代查，CrossPet 不碰凭据。所有气泡台词都是角色清单里的罐头文案，没有自有会话、没有记忆引擎（"小本子"是统计日记与好感度，不是记忆）。本质是**编程工具状态镜像 + 罐头台词演出**，与陪伴聊天红海完全错身。
- 功能面：跟随前台 App / AI 工作事件换形象并演对应状态动作；多会话并行时左右忙碌、各对话一张卡片；额度/余额显示与峰谷时段换装；多桌宠（几个 AI 各来一只）+ 好感友谊系统；时段/节日登场换装；贴边、红温、彩蛋、皮肤系统（6 套衣服级皮肤，每套 38–45 张立绘 + 专属台词）。

### 3.2 接入面：16 个编程工具当事件源

支持表列 16 个接入对象，三种接法（官方 hooks 配置 / 宿主插件 / 增强版 mod），`tools/integrate.py install <id>` 一条命令接入、撤销可还原且只追加自身条目：Claude Code（钩子或增强版 mod）、Codex 钩子、DeepSeek Harness 插件、Antigravity 钩子、智谱 ZCode 钩子、WorkBuddy、OpenCode 插件（V2）、Hermes Agent、Qoder、Qwen Code、Kimi Code、Cursor 观察钩子、CC GUI 统一插件、Grok Build、TRAE、MiniMax Code。模型识别按模型名判断，"Claude Code 走 DeepSeek 兼容接口也换成 DeepSeek 角色"；认不出的由当前角色兜底。其 README 自述多项接入"待实测"，本文未真机验证，广度口径以仓库自述为准。

### 3.3 「一张图起步」的自定义角色机制

- **角色即文件夹**：`characters/<角色id>/character.json` + 按状态名命名的单帧 webp（`idle.webp` 唯一必需，其余可选）。内置状态名约 40 个（idle/listening/thinking/reading/writing/running/searching/delegating/drawing/happy/proud/oops/surprised/pat/tired/compact/asking/sleeping/greet_*/fest_* 等），姿态名可自起（文件名 + `lines` 同名键对上即可）。
- **退回链明确**：缺图一律退 `idle`；`compact`→`writing`、`asking`→`listening` 有专属退回；`idle-2` 同姿态轮换、`idle-blink` 眨眼帧。文档原话："缺哪个姿态就用 idle 顶上，只有 idle 也能跑"。改完右键「重新载入」即时生效，无重启、无打包、无安装步骤。
- **`reactTo` 一个字段实现跨工具**：写 `["claude","gpt"]` 或 `"*"`，自建角色即替演全部 AI 的工作状态、多会话与额度庆祝；自己没画的姿态退 `idle`。
- **场景演练是产品级试演**：按住 ⌥ 右键开「开发者控制台」——逐姿态点播与轮播（缺图标明退回）；**「场景演练」用与真实 AI 一致的事件流重放**（一轮工作、大活戴皇冠、出错被纠正、压缩上下文、快速连发、额度紧张、GPT reset、DeepSeek 充值、彩蛋、摸头戳、睡着叫醒、闲置小动作、眨眼、切角色），每场景写明预期效果；实时事件可暂停；逐项标「正常/有问题」+ 备注，导出到 `dev-feedback.md` 并复制剪贴板。
- **作者产线配套完整**：仓库 prompts 目录按角色存真实生产生图提示词全集（定妆/基础/进阶/专属/时段与节日/贴边/红温/多会话），配参考图；`tools/import.py` 自动抠白底、取 alpha、统一尺寸、对齐眨眼帧、转 WebP，`tools/prepare.py` 处理单张，`tools/fxcheck/run.sh` 做特效重叠检查。从提示词到上屏，单人一个下午可走通。
- **个性承载较浅**：性格靠每姿态罐头台词 `lines` + 少量单字段开关（`pokePose`、`correctedPose`、`longThink`、`fx` 具名特效、`milestones` 成就台词、`notebook` 批注落款）。无 lore、无世界书、无对话记忆；"有角色个性的反应"实际由宿主事件 → 姿态 → 台词的固定映射承担。

### 3.4 与 z-pet 装配方式的对比

形似的部分：状态名整帧图 + JSON 清单 + 宿主把事件路由到状态名，与 z-pet 套组"槽位 + 动作组路由"同构；同为静态整帧素材路线（第 2.3 节对 Coopanion 的分叉结论同样适用于解释其素材形态——单帧静态图，无绑骨）。

神不像的三点：

1. **它不是装配得更快，是没有要装配的东西。** CrossPet 角色不带动作模板、不带路由选择、不带 lore、不带版本升级语义——文件夹即包即运行态，改完重载即生效。z-pet 套组的多出来的重量，正是它多出来的表现力与治理：motion token 效果层、idle 呼吸样式、动作组逐组选片、lore/persona、manifest `format`/`version` 校验先行、安装投影与升级交换。对照本仓内部经验：z-pet 槽位的内置默认动作模板曾让未显式选片的砂金组播出 OOC 动作，CrossPet 以"根本不做动作、纯换图"绕开了这一整类问题，代价是放弃连续动作表现。
2. **事件源外置 vs 对话内生。** 它 react 的是 16 个外部编程工具的钩子事件，自己零模型调用；z-pet react 的是自有对话轮次与文件助理。两者对"桌宠为什么动"的答案完全不同：一个是"你正在用的工具在干活"，一个是"她自己在陪你干活"。
3. **分发：拷文件夹 vs 开放包。** CrossPet 把角色给别人的方式是把文件夹拷进对方 characters 目录 + 重新载入（内置角色启动会被重新同步覆盖，需复制改名），无版本、无兼容校验、无商店；z-pet 有 `.zpet` 开放包格式、版本升级与官网 hub 分发。

三条轴线（普通作者多快做出有个性反应 / 能否当场试演修改 / 能否交给另一个人直接用）的判定：**前两轴 CrossPet 现状更强**——一图几行 JSON 即运行，场景演练控制台让"改完立刻看见"成为产品功能而非开发流程；**第三轴 z-pet 更强**——包格式、版本与 hub 是"交给陌生人可直接用"的承载，文件夹拷贝只适合熟人分发。

### 3.5 对定位与工作的含义（调查建议，非决策）

- **侧翼压力更新**：CrossPet 对 z-pet 的现实威胁不在聊天，而在两处——"跟着 AI 干活"叙事正被"16 工具接入广度 + 一图起步门槛"的组合抢注；创作生态的低门槛端（普通作者分钟级上手）已被占住。z-pet 若押"能干活的桌宠"，公开表述需要与"自有助理深度"绑定，避免被镜子类桌宠以接入广度模糊化。
- **值得吸收的具体单件**：场景演练控制台（真实事件流重放 + 逐项反馈导出）与 z-pet playground 思路可衔接，作为桌宠动作/路由的验收工具候选；"一图起步 + 明确退回链"可作为普通作者上手门槛的参照线。
- **接入广度本身是工程量的护城河**：16 个工具 × 三种接法 × 双平台是持续维护成本，不是单点功能；观察其钩子接法（只拿事件名/工具名/模型名、写本机状态文件、不碰凭据）与 z-pet 助理权限方向的兼容性即可，不建议对标接入数。



## 4. 品类地图（2026-12-07 快照）

### 第一层：正面重合（AI 桌宠陪伴/助理）

| 项目 | star | 定位与差异 |
| --- | --- | --- |
| [moeru-ai/airi](https://github.com/moeru-ai/airi) | 52,128 | 自托管、数据归用户的 AI 伴侣/电子生命，浏览器+桌面，Live2D/VRM；品类最大项目，当日仍活跃 |
| [NanmiCoder/cc-haha](https://github.com/NanmiCoder/cc-haha) | 15,753 | Claude Code/Agent 桌面工作台：多 Agent、Git Worktree、技能市场、Computer Use + 桌宠形态；侧翼威胁最大 |
| [Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber) | 15,180 | 语音+Live2D 本地 AI 伴侣，跨平台桌宠模式；2026-05 后 push 放缓 |
| [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) | 7,078 | 透明动画桌宠，多开 + "AI 视频自造专属宠物"DIY 素材链；压创作生态侧翼 |
| [rullerzhou-afk/clawd-on-desk](https://github.com/rullerzhou-afk/clawd-on-desk) | 6,869 | "监工派"：盯 AI 编程工具状态的像素桌宠 |
| [Pal-AI-Lab/Coopanion](https://github.com/Pal-AI-Lab/Coopanion) | 4,097 | 见第 2 节 |
| [edison7009/EchoBird](https://github.com/edison7009/EchoBird) | 3,611 | All-in-one AI 桌面应用（Claude Code/Codex CLI 一键装） |
| [SlimeBoyOwO/LingChat](https://github.com/SlimeBoyOwO/LingChat) | 2,478 | Galgame 式 AI 聊天 + 情感表情 + 桌宠 + 日程（Rust） |

### 第二层：压到 z-pet 侧翼（助理与创作生态）

| 项目 | star | 与 z-pet 的关系 |
| --- | --- | --- |
| [legeling/awesome-codex-pet](https://github.com/legeling/awesome-codex-pet) | 1,331 | 社区桌宠形象包画廊 + 动作预览 + 一键安装；与"套组库+开放包格式"生态位相撞 |
| [lokicorvus/crosspet](https://github.com/lokicorvus/crosspet) | 705 | 跟随所用 AI 换形象、按工作状态做动作；深度解剖见第 3 节 |
| [jiran214/wimipet-agent](https://github.com/jiran214/wimipet-agent) | 未取数 | 多桌宠工作空间，每宠独立 AI 配置与会话数据；与 z-pet 多宠切换+独立记忆几乎同构 |
| [linggan121/lingling-desktop-pet](https://github.com/linggan121/lingling-desktop-pet) | 96 | "拖文件给她，真的干文件活"；桌宠文件助理方向已有动手者，体量尚小 |
| [jihe520/Agentic-Desktop-Pet](https://github.com/jihe520/Agentic-Desktop-Pet) | 346 | Agentic 桌宠 = LLM + 记忆 + 情感 + RPG |

其他同层观察：[Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)（423★，内置 4B 本地模型鲸鱼娘桌宠）、[worm128/AI-YinMei](https://github.com/worm128/AI-YinMei)（1,045★，Vtuber/桌宠/智能体）、[liupig/xiaokeai](https://github.com/liupig/xiaokeai)（557★，3D 陪伴）、[Zao-chen/ZcChat](https://github.com/Zao-chen/ZcChat)（564★，Galgame 桌宠）、[kiyotakali/Miru](https://github.com/kiyotakali/Miru)（213★，Live2D 桌宠+屏幕感知+Markdown 记忆）、[JulesLiu390/PetGPT](https://github.com/JulesLiu390/PetGPT)（110★，桌宠+社交账号驻留）。

### 第三层：生态与基础设施

- [character-card-spec-v2/v3](https://github.com/malfoyslastname/character-card-spec-v2)：AI 角色卡可移植社区规范（SillyTavern 生态）；"人格可移植"理想已有先例，与 z-pet 开放包格式的定位语言可以互相参照。
- [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion) 分区直接对应 z-pet 能力面：Companion Clients、Memory & Identity、Voice/Embodiment、Perception，以及专门的 **Continuity & Data Ownership** 板块（记忆搬家、平台倒闭自救工具）——数据主权用户确实在意，但多做成周边工具而非产品内置。
- Cortico（MIT）作为可复用框架，会放大 Coopanion 生态的衍生速度。

## 5. z-pet 三条主线的缝隙分析

1. **"AI 陪你聊的桌宠"——红海。** 头部 50k★，Coopanion、LingChat、ZcChat、N.E.K.O（社区口径 7k★）等大量同形产品；这一条不构成差异化，公开叙事不宜压在上面。
2. **"真文件助理的桌宠"——正在被蚕食，窗口收窄。** 当前没有等量竞品正面压住（cc-haha 是"工作台带桌宠"，不是"桌宠是助理"；lingling/wimipet 体量小），但 2026 年新增项目几乎都往 agentic 方向卷，且 cc-haha 15.8k★ 的引力会加速收敛。
3. **"桌宠创作生态"——最空的缝隙。** 动作编辑器 + 开放 `.zpet` 包格式 + Hatch 一键生成 + 外部 z-pet-tool 产线的组合，目前最接近的只有 dsh-pet 素材链与 awesome-codex-pet 画廊两个雏形，无一具备完整创作工程。非 AI 时代的 Shimeji / VPet 证明了"桌宠创作平台"生态位的持久价值；AI 桌宠时代的对应位置尚无占据者。

## 6. 对定位的含义（调查建议，非决策）

- z-pet 的"做了很久才开源"换来的恰恰是品类新项目普遍没有的部分：包格式规范、动作编辑模型、助理工作空间与权限、备份恢复/凭据隔离、文档纪律。慢速积累的独特资产与快消竞品的差异在"作者生态"和"助理深度"，不在"陪伴体验"。
- 建议方向（待维护者裁决）：公开叙事以"桌宠创作平台 + 能干活的桌宠"为尖刺；发布节奏上，定位占位宜早不宜全——先以最小公开面立住创作平台身份，再逐步放助理能力。
- 协议提醒：Coopanion 为 AGPL-3.0（Cortico 为 MIT）。借鉴思路与观察架构安全；任何代码级搬运会触发 AGPL 传染，z-pet 筹备开源（`docs/ops/public-source-migration-checklist.md`）期间需保持干净。CrossPet 代码为 MIT（思路借鉴不受限），但其立绘、台词与生图提示词为 CC BY-NC-SA 4.0 且大量基于社区二创，素材层不可搬运进 z-pet 的可商用素材体系。

## 7. 数据快照与局限

- 品类检索命中数：`AI desktop pet` 1,236 / `AI 桌宠` 726 / `desktop pet LLM` 179（GitHub Search API，2026-12-07）。
- 局限一：star 与活跃度为当日快照；品类增速高（Coopanion 2.5 个月 4.1k★），本图有效参考期估计以周计。
- 局限二：Coopanion 功能面来自其 README 与部分源码，未实测；CUA、语音质量等体验层结论未经真机验证。
- 局限三：社区条目（KuroCat、N.E.K.O、HachimoDock、B 站横评分类）为搜索摘要，未追溯原始出处。
- 局限四：airi、cc-haha 等头部项目仅核对了定位描述与活跃度，未做源码级功能解剖；若后续需要可与本报告同法补做。
