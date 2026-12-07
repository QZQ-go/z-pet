# AI 桌宠品类竞品全景调查：Coopanion 深度解剖与 2026-12 品类地图

核对日期：2026-12-07（UTC+8）。来源类型：client-derived，GitHub API / raw 源码阅读（经本地代理 7890 取证）与 Web 搜索二手资料；未运行任何竞品应用。触发问题：维护者发现 [Coopanion](https://github.com/Pal-AI-Lab/Coopanion) 与 z-pet 定位重合，担心"这个项目已经被做过，继续推进没有意义"。本文只记录调查证据与建议，不构成产品决定。

## 结论先行

- **"AI 桌宠陪伴"这一笼统定位已是红海**：GitHub "AI desktop pet" 检索命中 1,236 个仓库、"AI 桌宠" 726 个；专门清单 [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion)（1,342★）收录 264 个项目链接。头部项目体量远超 Coopanion：[airi](https://github.com/moeru-ai/airi) 52.1k★、[cc-haha](https://github.com/NanmiCoder/cc-haha) 15.8k★、[Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber) 15.2k★。
- **Coopanion 不是这个品类最大的，而是打磨最完整的后起者**：2026-09-23 开源（仓库创建与 v0.1.0 发布同分钟），2.5 个月 4.1k★，Electron + 自研 Cortico 框架（MIT），差异化在语音（本地 ASR）+ CUA（截屏看屏幕、模拟键鼠）+ World 扩展市场；协议从 MIT 收紧为 AGPL-3.0 + CLA（v0.1.11，2026-10-03 起）。
- **Coopanion 桌宠动画不是序列帧**：是自研 Live2D-like 部件化 rig（PNG 拆件贴图 + rot/warp deformer 树 + WebGL 逐帧变形），形象包 api 2 契约沙盒加载，且支持第三方直接喂 Live2D `moc3` 模型。与 z-pet"静态整帧图 + motion token 效果层 + 动作组路由"是两条完全分开的技术路线，分叉根源是各自创作生态的取舍（AI 生图整图产线 vs 手工拆件绑骨）。
- **z-pet 的三条主线中，"陪伴聊天"撞车最严重，"文件助理深度"正在被蚕食，"创作生态"仍是空隙**：桌宠文件助理方向已有早期动手者（[lingling-desktop-pet](https://github.com/linggan121/lingling-desktop-pet)、[wimipet-agent](https://github.com/jiran214/wimipet-agent) 的多宠工作空间与 z-pet 多宠切换几乎同构）；创作生态最接近的只有 [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的 AI 视频造宠素材链（7.1k★）和 [awesome-codex-pet](https://github.com/legeling/awesome-codex-pet) 的形象包画廊（1.3k★），均无 z-pet 级别的动作编辑器 + 开放包格式 + Hatch 生成 + 作者产线组合。
- **调查建议（非决策）**：把公开叙事重心从"一只会陪你的 AI 桌宠"移向"桌宠创作平台 + 能干活的桌宠"，避免在陪伴红海与 50k★ 头部正面竞争；开源发布前尽快确定这一定位表述，占位窗口随品类爆发在收窄。是否采纳由维护者裁决。

## 1. 来源和方法

| 对象 | 取证方式 | 日期 |
| --- | --- | --- |
| Coopanion | 仓库树 GitHub API + `README_zh.md`、`web/kit/rig.js`、`web/figure-frame.js`、`web/motion-frames.js`、`web/whale/model.json`、`web/coo/figure.json` raw 源码阅读 | 2026-12-07 |
| 品类检索 | GitHub Search API 三关键词（"AI desktop pet" / "AI 桌宠" / "desktop pet LLM"），按 star 排序取前 8 | 2026-12-07 |
| 关键仓库数据 | GitHub Repos API 逐仓核对 star 与 push 时间 | 2026-12-07 |
| 品类清单 | [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion) README 全文（502 行，264 个收录链接） | 2026-12-07 |
| 社区 | Web 搜索：Reddit（r/SillyTavernAI、r/LocalLLaMA、r/linux_gaming）、2026 桌宠横评类文章 | 2026-12-07 |

补充说明：

- 全部 star 数为 2026-12-07 当日 API 快照，品类热度下衰减很快，引用时注意时效。
- Coopanion 源码分析基于当日 `main` HEAD，未逐文件精读；其渲染结论以源码注释与模型 JSON 结构为直接证据。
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

## 3. 品类地图（2026-12-07 快照）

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
| [lokicorvus/crosspet](https://github.com/lokicorvus/crosspet) | 705 | 跟随所用 AI 换形象、按工作状态做动作 |
| [jiran214/wimipet-agent](https://github.com/jiran214/wimipet-agent) | 未取数 | 多桌宠工作空间，每宠独立 AI 配置与会话数据；与 z-pet 多宠切换+独立记忆几乎同构 |
| [linggan121/lingling-desktop-pet](https://github.com/linggan121/lingling-desktop-pet) | 96 | "拖文件给她，真的干文件活"；桌宠文件助理方向已有动手者，体量尚小 |
| [jihe520/Agentic-Desktop-Pet](https://github.com/jihe520/Agentic-Desktop-Pet) | 346 | Agentic 桌宠 = LLM + 记忆 + 情感 + RPG |

其他同层观察：[Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)（423★，内置 4B 本地模型鲸鱼娘桌宠）、[worm128/AI-YinMei](https://github.com/worm128/AI-YinMei)（1,045★，Vtuber/桌宠/智能体）、[liupig/xiaokeai](https://github.com/liupig/xiaokeai)（557★，3D 陪伴）、[Zao-chen/ZcChat](https://github.com/Zao-chen/ZcChat)（564★，Galgame 桌宠）、[kiyotakali/Miru](https://github.com/kiyotakali/Miru)（213★，Live2D 桌宠+屏幕感知+Markdown 记忆）、[JulesLiu390/PetGPT](https://github.com/JulesLiu390/PetGPT)（110★，桌宠+社交账号驻留）。

### 第三层：生态与基础设施

- [character-card-spec-v2/v3](https://github.com/malfoyslastname/character-card-spec-v2)：AI 角色卡可移植社区规范（SillyTavern 生态）；"人格可移植"理想已有先例，与 z-pet 开放包格式的定位语言可以互相参照。
- [awesome-ai-companion](https://github.com/DasterProkio/awesome-ai-companion) 分区直接对应 z-pet 能力面：Companion Clients、Memory & Identity、Voice/Embodiment、Perception，以及专门的 **Continuity & Data Ownership** 板块（记忆搬家、平台倒闭自救工具）——数据主权用户确实在意，但多做成周边工具而非产品内置。
- Cortico（MIT）作为可复用框架，会放大 Coopanion 生态的衍生速度。

## 4. z-pet 三条主线的缝隙分析

1. **"AI 陪你聊的桌宠"——红海。** 头部 50k★，Coopanion、LingChat、ZcChat、N.E.K.O（社区口径 7k★）等大量同形产品；这一条不构成差异化，公开叙事不宜压在上面。
2. **"真文件助理的桌宠"——正在被蚕食，窗口收窄。** 当前没有等量竞品正面压住（cc-haha 是"工作台带桌宠"，不是"桌宠是助理"；lingling/wimipet 体量小），但 2026 年新增项目几乎都往 agentic 方向卷，且 cc-haha 15.8k★ 的引力会加速收敛。
3. **"桌宠创作生态"——最空的缝隙。** 动作编辑器 + 开放 `.zpet` 包格式 + Hatch 一键生成 + 外部 z-pet-tool 产线的组合，目前最接近的只有 dsh-pet 素材链与 awesome-codex-pet 画廊两个雏形，无一具备完整创作工程。非 AI 时代的 Shimeji / VPet 证明了"桌宠创作平台"生态位的持久价值；AI 桌宠时代的对应位置尚无占据者。

## 5. 对定位的含义（调查建议，非决策）

- z-pet 的"做了很久才开源"换来的恰恰是品类新项目普遍没有的部分：包格式规范、动作编辑模型、助理工作空间与权限、备份恢复/凭据隔离、文档纪律。慢速积累的独特资产与快消竞品的差异在"作者生态"和"助理深度"，不在"陪伴体验"。
- 建议方向（待维护者裁决）：公开叙事以"桌宠创作平台 + 能干活的桌宠"为尖刺；发布节奏上，定位占位宜早不宜全——先以最小公开面立住创作平台身份，再逐步放助理能力。
- 协议提醒：Coopanion 为 AGPL-3.0（Cortico 为 MIT）。借鉴思路与观察架构安全；任何代码级搬运会触发 AGPL 传染，z-pet 筹备开源（`docs/ops/public-source-migration-checklist.md`）期间需保持干净。

## 6. 数据快照与局限

- 品类检索命中数：`AI desktop pet` 1,236 / `AI 桌宠` 726 / `desktop pet LLM` 179（GitHub Search API，2026-12-07）。
- 局限一：star 与活跃度为当日快照；品类增速高（Coopanion 2.5 个月 4.1k★），本图有效参考期估计以周计。
- 局限二：Coopanion 功能面来自其 README 与部分源码，未实测；CUA、语音质量等体验层结论未经真机验证。
- 局限三：社区条目（KuroCat、N.E.K.O、HachimoDock、B 站横评分类）为搜索摘要，未追溯原始出处。
- 局限四：airi、cc-haha 等头部项目仅核对了定位描述与活跃度，未做源码级功能解剖；若后续需要可与本报告同法补做。
