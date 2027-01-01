# Material

`docs/material/` 保存"可按需查阅的原始物料"，不回答"系统应该怎么做"：

- 官方 API 文档、协议快照、网页导出和版本信息（`external/`）
- 基准、验收、审计、数据修复和供应商联调报告（`reports/`）
- 状态码、字段、枚举映射表、兼容矩阵和样例报文（`mappings/`）
- 发布回执、迁移 dry-run 结果、截图和脱敏诊断包（`receipts/`、`evidence/`）
- 需要跨多轮调查、持续积累多份资料的主题空间（`topics/`）；主题目录的 `README.md` 只负责索引证据、研究问题和晋升路径，不代替产品或架构决策

子目录在第一次实际需要时创建，不预建空目录。

## 与 navigation/ 的关系（迁移期声明）

`docs/navigation/` 的存量调查报告（27 篇）原地保留，作为历史研究输入继续可读。自 2026-09-04 起，新的外部调查、参考资料和第三方文档快照写入 `docs/material/`（默认其 external 子目录，首次使用时创建）；调查中形成的稳定结论按性质提升到 `docs/product/`、`docs/architecture/`、`docs/design/` 或 `docs/KB/`。

## 当前对标基线

2026-10-18 专项决定：AI 设置 UI 与配置产品流程优先采用 OpenBitFun 已发布版本，避免在基础设置功能上重复设计；证据见 [采用调查](./reports/ai-settings-openbitfun-adoption-2026-10-18.md)，实现、验收与维护者批准见 [ZP-2026-0127](../tasks/done/ZP-2026-0127-ai-settings-openbitfun-adoption.md)。这不改变其他 Agent 领域或外部协议事实的对标范围。

[ADR 0006](../KB/decisions/0006-agent-product-benchmark-baseline.md)（2026-09-29 增补）将 OpenBitFun、OpenClaw、OpenCode、智谱 ZCode 定为 Agent 产品与架构的一级开源对标。分别重点观察桌面 Agent 工作台与会话投影、长驻 Gateway / 工作空间 / 权限与后台任务、Agent loop / 持久化 / 日志和终端工作流、provider 账号连接 / 订阅与通用 endpoint 区分 / 首启配置与远端模型权限。涉及流式性能、工具生命周期、恢复或诊断时，优先从前三类实现取证；涉及 provider 账号连接与订阅 endpoint 时优先从 ZCode 取证。

Cherry Studio、Open WebUI 等通用 AI Chat 项目仍可用于聊天密度、provider 设置 IA 和管理界面等局部问题，但报告必须写明适用表面，不得将局部 UI 参考扩张为整体 Agent 架构结论。各对标对象的不可照搬边界见 ADR 0006 Decision 一节；ZCode 的细化边界见 [ZCode 连接与 Provider 配置调查](./reports/zcode-provider-connection-research-2026-09-28.md)。

当前 Pi 发布门禁返工与双平台实机证据见 [2026-10-26 报告](./reports/pi-ai-release-gate-repair-2026-10-26.md)。

## 入库规则

本轮运行时收敛证据：[Pi 诊断 / probe 闭环与 Responses 文本切片验收](./reports/pi-responses-slice-acceptance-2026-10-20.md)，记录固定 16-token 实网 probe、三次有预算 Responses 请求及 macOS 工件；同日后续 [Pi / Responses WebView 全链路验收](./reports/pi-responses-webview-acceptance-2026-10-20.md)补齐 macOS 保存、probe、聊天、自动标题、表情、取消 / 失败不重放与冷启动。后者是 SDK / native loopback 集成，未扩大为 Windows 或真实官方账号验收。

Windows x64 补验：[Pi 收敛 Windows x64 本机验收](./reports/pi-windows-x64-acceptance-2026-10-21.md)记录当前 `z-pet-ci` NSIS 安装、随包 Pi/Node、WebView 多实例和卸载检查通过；续测确认旧 Go endpoint 已停用，当前 Go 订阅 endpoint 经 Windows 随包 Pi worker 的 `kimi-k3` 短文本请求成功。该回执不等同于已安装 WebView 内发起的聊天。

[Pi / Responses WebView 全链路 Windows x64 验收](./reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)把 macOS 侧的三进程 WebView 验收在 Windows x64 上跑通：修复宿主 e2e 导航的 `tauri://` scheme、runner 的结果双载体与隔离目录、以及退役引入的自动标题 `missing-credential` 跨平台回归；保存 / 运行 / 冷启动恢复 49 项断言与五次 fixture 请求全通过。仍是 loopback 集成与 debug 产物，不等于安装版内真实 provider 聊天。

[Pi 已安装包内真实 provider 聊天验收（Windows x64）](./reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)补齐上一条的缺口：release CI 验收包内经生产设置面板与聊天窗口对真实 OpenCode Go 订阅端点完成 probe / 聊天 / 自动标题三次请求，全部唯一 `completed`，runner 24/24 检查通过；同轮登记 Go 路线 16-token probe 对推理型模型（含默认 `kimi-k3`）必然失败的已知限制，并记录 release 构建无法采集正文时的证据组合方式。

- 外部物料尽量保留来源 URL、获取时间、版本或哈希；不具备时不伪造完整元数据。
- 原始资料与项目解释分离：物料文件本身不改写，项目结论写在任务或 KB 中并链接物料。
- 个人信息、凭据、未脱敏 token 不入库；只保留脱敏摘要、哈希或安全存储引用。
- 大文件和临时诊断包应注明保留期限或清理条件，避免本目录变成无界归档区。
- 普通浏览器截图、视觉 QA 图片和临时日志可留在本机；任务保留入口、环境、度量与观察结论，不要求把所有截图提交 Git。`/tmp` 路径只能表示当时的本机产物，不能充当长期原始证据。
- 关键且难以重放的验收应留下持久脱敏报告，记录版本、环境、方法、结果和覆盖局限；需要保留原始录屏、日志或回执以供复核时，链接 CI artifact 或受控存储并注明保留期或清理条件。报告在原始产物到期后继续保留结论与证据去向，不声称原始产物永久可用。
- 主题调查形成明确产品承诺、架构边界或可独立验收工作后，分别提升到 `docs/product/`、`docs/architecture/`、`docs/KB/decisions/` 或 `docs/tasks/`；不要让 `topics/` 变成平行事实源。

## 主题调查

- [AI 角色陪伴与角色扮演](./topics/ai-character-companion/README.md)：角色卡、剧情模式、世界书、故事记忆、市场机会、z-pet 适配度与拟人化互动安全合规。

## 调查报告

- [动作台词与互动追问验收](./reports/pet-action-lines-and-interaction-2026-12-30.md)记录蓝图创作、离线分享、macOS 与 Windows 两种 WebView 窗口、真实触摸与主聊天追问，以及工具提案和临时资料的隔离。
- [自定义桌宠短片在 Windows 上的实测与跨机回传](./reports/portable-clip-windows-2026-12-30.md)记录两种 WebView 窗口的点击与播放、蓝图换片、Mac 与 Windows 双向收发、长片读回、资源回收和混合备份回滚。
- [自由活动短片与分享验收](./reports/portable-clip-acceptance-2026-12-29.md)记录汤圆离线复建、Mac 点击和播放、蓝图三档窗口、二创接收、升级回收、混合备份、小 Z 切换及官网本地联验。
- [成品桌宠的演出能带走吗？收到后能只改一处吗？](./reports/pet-performance-sharing-and-remix-2026-12-29.md)复核复制与导出再导入时的短片、立绘和角色知识差异，登记换装、局部二创和升级保留修改的待验证问题。
- [交互蓝图该帮用户做哪些决定](./reports/blueprint-and-pet-authoring-2026-12-28.md)对照小 Z 编辑、复制、分享前后的短片可用性，实测八张图的两种出场节奏，讨论手工微调与 Agent 制作的分工。
- [桌宠首启与气泡引导调查](./reports/pet-first-meeting-research-2026-12-28.md)核对 Coopanion 的开场脚本、DesktopCat 和 Fureverdock 的互动取舍，并在 z-pet 浏览器预览对照拖动、右键菜单和未配置模型的两个聊天入口。见[小 Z 第一次见面讨论稿](../draft/pet-first-meeting.md)。
- [自由活动短片接入调查](./reports/free-activity-motion-architecture-2026-12-26.md)对照小 Z 原型与正式运行时，记录分页 WebP、逐帧命中、独立 WKWebView 与 v3 包解析实验，以及内置演出和开放套组各自的改动范围。
- [小 Z 自由活动短动画原型](./reports/xiaoz-free-activity-motion-prototype-2026-12-26.md)记录用静息或持物立绘约束视频首尾、描述中间表演、抠像和接回待机的方法，以及三个样片的成本和验证范围。接入桌宠需另行立项。
- [dsh-pet 调查](./reports/dsh-pet-competitor-research-2026-12-26.md)：固定 `v0.4.14` 源码与 2026-12-26 的 GitHub / npm 快照，核对三种运行形态、115 段透明视频素材、自造流程的实际门槛、pet pack 目录约定和没有工具调用的 AI 边界，并记录衍生生态、用户声音以及与 z-pet 的逐项对照。建议待维护者裁决，不构成产品决定。
- [桌宠待机开销同机实测与架构对照](./reports/desktop-pet-idle-cost-same-machine-measurement-2026-12-26.md)：在 Apple M5 Pro 上沿用 ZP-2026-0213 的采样口径，测 dsh-pet 独立版、CrossPet 与 z-pet WebView 覆盖层的可见待机，两轮各 40 秒，并列出既有 NSH 实验数据、双方成本来源与架构分轴对照；脱敏摘要见[证据文件](./evidence/desktop-pet-idle-cost-2026-12-26.json)。整机口径一轮作废，NSH 当日未重测，不构成渲染器决定。
- [长会话压缩对标调查](./reports/session-compaction-benchmark-research-2026-12-23.md)：固定 Coopanion / Cortico、airi、Open-LLM-VTuber、LingChat 等桌宠项目与 OpenBitFun / OpenCode / OpenClaw / ZCode、Pi 1.5.2 的源码提交，核对各自压缩是否额外发模型请求生成摘要、触发、保留内容与失败回退；一级对标与 Pi 都额外发一次且无确定性回退，Coopanion 则是「模型记笔记 + 确定性交接」零请求。只记录证据与可选路径；维护者同日据此修订 ADR 0015，实施见 [ZP-2026-0222](../tasks/done/ZP-2026-0222-pi-native-compaction-model-summary.md)。顺带指出 ZP-2026-0018 对 OpenBitFun 压缩器的描述不准确。
- [AI 桌宠聊天缺口复核与改进优先级](./reports/ai-chat-gap-reassessment-2026-12-19.md)：以 `dev` 的 `443c8070` 为代码基线，逐项复核 10 月 BitFun / ZCode 聊天缺口调查；记录后台执行与恢复已落地、工具审批已移除等与旧报告冲突的变化，指出默认桌面路径不压缩会话历史的新缺口，并按桌宠体验优先给出 0217–0220 的拆分建议。维护者已于同日按建议裁决六项取舍，长会话续聊拆为 ZP-2026-0221。
- [NSH 宿主扩展前的成本与可靠性补测](./reports/nsh-pet-host-readiness-and-cost-2026-12-19.md)：以 `dev` 的 `443c8070` 加 ZP-2026-0215 的实现为基线，在 Apple M6 上用三个隔离 release 包完成三轮分阶段采样、WebView 全程计数和五类原生故障回放，并给出 Windows x64 的源码级工作量；逐项建议继续、缩小或暂缓，不构成迁移决定，是否进入下一阶段由维护者另行判断。

- [Coopanion 对话气泡、工作过程与回复节奏调查](./reports/coopanion-chat-bubble-experience-research-2026-12-18.md)：固定 Coopanion 0.2.28 / 2026-12-16 源码快照，核对活动提示、气泡打字机、Markdown 记忆与共享会话历史；对比 Z-Pet 当前记忆、跨会话检索和快捷输入，评估按日短聊会话方案。文稿提出改进建议，尚未形成产品决策。

- [桌宠小窗口与透明覆盖层架构调查](./reports/desktop-pet-overlay-windowing-research-2026-12-16.md)。核对本机 Coopanion 窗口、N.E.K.O. 实验版 Tauri 宿主与 Electron 分窗文档，对照 Z-Pet 拖动、缩放、气泡和穿透，估算透明表面大小并提出实机验证方案。

- [桌宠竞品 Live2D 支持与 Nano Banana 3 跟进](./reports/desktop-pet-live2d-support-followup-2026-12-15.md)。回看 AIRI、N.E.K.O.、Open-LLM-VTuber 等既有桌面伴侣的 Cubism 导入方式，并区分 Nano Banana 3 后的新自有 rig 桌宠和可导出 `.moc3` 的 Agent 制作链。

- [Nano Banana 3、Live2D 与 Agent 制作链路调查](./reports/nano-banana-live2d-agent-pipeline-research-2026-12-15.md)：核对 Google 官方图层生成能力、社区 47 层演示、Agent 自动绑定与 Cubism 导出项目，区分自有 WebGL 动画和原生 Cubism 资产，并评估对 z-pet 静态图片套组链路的直接影响。

- [Windows NSIS 原位安装与 updater 验收](./reports/windows-nsis-in-place-install-acceptance-2026-12-07.md)：ZP-2026-0176 的双语手动安装、同版本重装、升级、降级、签名 updater 原位重启 / 数据哈希和旧 WiX MSI 的 HKLM 卸载迁移实测；记录验收中发现并修复的问题及清理回执。

- [NSH 与 Z-Pet 技术路线调研](./reports/nsh-z-pet-architecture-research-2026-12-09.md)：固定 NSH 0.9.0 和 OpenBitFun 2.0 beta，核对双平台能力、实际项目基线、混合架构与待验证问题；不构成迁移决定。
- [轻量图片桌宠运行时竞品横向技术综合](./reports/lightweight-pet-runtime-competitor-synthesis-2026-12-07.md)：综合 CrossPet、NekoAI、Shijima-Qt、VPet 的调度时钟、帧提交、资源装配/缓存和平台成本，列出对照 z-pet 的可验证问题；不以源码结构推断实测功耗。
- [VPet 原生序列帧运行时研究](./reports/vpet-native-sprite-runtime-research-2026-12-07.md)：固定源码核对 WPF/Win32 窗口、PNG 序列生成 spritesheet、按需裁帧与闲置缓存回收、MOD 装配和活动动画逐帧调度，记录其平台与内容契约成本。
- [NekoAI 图片桌宠运行时与素材装配调查](./reports/nekoai-sprite-pet-runtime-research-2026-12-07.md)：核对 Tauri Canvas 绘制、单帧停表、状态/指针轮询、pet.json 与逐帧 PNG 装配、Linux 窗口 shape IPC，并指出项目架构文档的帧调度描述与源码不一致。
- [CrossPet 图片桌宠运行时与装配架构调查](./reports/crosspet-lightweight-pet-runtime-research-2026-12-07.md)：固定源码分析单帧姿态图、idle fallback、CSS/SVG 动画及空闲计时器、图像预热与跨平台窗口实例，区分省电代码和未经复测的维护者性能自述。
- [Shijima-Qt 图片桌宠运行时源码研究](./reports/shijima-qt-sprite-runtime-research-2026-12-07.md)：固定归档前提交，核对 Shimeji XML/PNG 资产、10ms 行为 tick、变化触发重绘与路径级图片缓存，记录 Qt 跨平台维护成本及证据边界。

- [AI 桌宠品类竞品全景调查](./reports/ai-desktop-pet-competitor-landscape-research-2026-12-07.md)：Coopanion 深度解剖（Live2D-like rig 渲染路线、CUA、AGPL 演变）与 CrossPet 深度解剖（一张图起步的角色格式、16 编程工具钩子接入、场景演练控制台与 z-pet 装配方式对比）及 2026-12-07 品类地图（airi / cc-haha / Open-LLM-VTuber 等分层清单）；按 z-pet 三条主线给出缝隙分析，定位建议待维护者裁决。

- [AI 设置层级精简调查](./reports/ai-settings-hierarchy-simplification-research-2026-11-27.md)：固定 OpenBitFun v1.0.12 发布提交与 ZCode v4.0.0、OpenCode、DeepSeek Harness、Cherry Studio、Codex 的当日快照，对照 z-pet「管理服务商」服务商卡的动作、状态与验证语义；区分层级深度与行内密度。当前实施范围与维护者裁决见 [ZP-2026-0182](../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md)。

- [Agent 执行提示分层与工具往返评测](./reports/agent-execution-prompt-and-evaluation-2026-11-25.md)：ZP-2026-0178 的宿主提示与 persona 分层、固定 fixture 行为矩阵，以及实际 WebView 到桌宠制作 Skill / 工具 / 安装状态往返；明确不把预置 tool calls 当作模型自主规划评测。

- [Z-Pet 宣传片重新立项调查](./reports/promo-relaunch-research-2026-11-10.md)：核对旧片需求偏差、真实功能证据与原始角色素材；旧项目清理清单及保留产物见 [ZP-2026-0168 归档](./evidence/zpet-promo-0168/README.md)，新企划由 [ZP-2026-0169](../tasks/done/ZP-2026-0169-promo-relaunch.md) 承接。

- [0036 范围与收尾调查](./reports/zp-0036-scope-reassessment-2026-11-03.md)：核对 ready / doing 时间线、0129 / 0085 已交付范围与后续产品取舍；维护者接受建议后归档旧组合目标，将明文 resolve IPC 清理独立为 0165，OAuth 与系统存储保留明确的重新立项条件。

- [0150 验收成本与磁盘事故复核](./reports/zp-0150-acceptance-cost-investigation-2026-11-03.md)：追溯可得图形指标升级为硬门槛和约 300.8 GB ktrace 累积，区分已证实事故与未证实清理原因；建议以人工体验、生命周期断言与轻量资源对照收尾，维护者随后取消剩余重型验收并归档任务。

- [代码结构与项目健康审阅（2026-11-02）](./reports/architecture-health-audit-2026-11-02.md)：固定 dev 提交，四路审阅与受控复现确认 7 项事务、聊天生命周期及图片协议缺陷；区分已知遗留，记录依赖图、工程门禁与限制。仅审阅，未实施修复。

- [Z-Pet 图片读取 Windows x64 隔离 WebView 验收](./reports/pi-image-reading-windows-webview-acceptance-2026-11-02.md)：补齐 ZP-2026-0159 的 Windows 实机证据，覆盖直接看图、委托分析、外部文件授权 / 拒绝、附件引用、Stop 和重开持久化；记录 CLI 配置兼容与规范路径比较修复及隔离清理结果。

- [Z-Pet 图片读取 DeepSeek 官方端点验收](./reports/pi-image-reading-deepseek-live-acceptance-2026-11-02.md)：以生产凭据解析与 `stream_impl` 通过三条合成图片路线，验证视觉主模型直接看图、文本主模型委托视觉分析及独立子调用；记录随机图内数字、图形事实、请求顺序与用量限制。

- [OpenBitFun 诊断与错误日志调查](./reports/openbitfun-diagnostic-logging-research-2026-11-01.md)：固定 v1.0.8 / 当日 main，核对统一 logger、启动归档、崩溃恢复、FlowChat 有界队列与 ZIP 导出；对照 z-pet 的采集、关联和 fallback 缺口，明确上游导出并非统一脱敏；正式开发由 [ZP-2026-0162](../tasks/done/ZP-2026-0162-local-diagnostics-reliability-and-lifecycle.md) 承接，已实施完成并通过双平台验收。

- [Agent 主动看图与 OpenBitFun 对标调查](./reports/agent-image-reading-openbitfun-research-2026-11-01.md)：从真实请求确认本地 PNG 被文本 `read` 拒绝，区分已有图片附件与当时缺失的图片工具结果链路；固定 OpenBitFun v1.0.8 / 当日 main，比较直接看图和独立视觉模型分析两条路线。后续实现与真实 provider / 双平台验收已由 ZP-2026-0159 完成交付。

- [交互蓝图工作区验收历史（2026-09-04 – 2026-10-25）](./reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md)：ZP-2026-0010 在 demo 验证与工作区建设阶段的 36 次逐项验收存档，含入口 URL、视口、DPR、度量与结论；长期规则已转出到工作区决策日志，本报告只作证据追溯。

- [代码结构与架构健康审查（2026-10-24）](./reports/architecture-health-audit-2026-10-24.md)：对比0109治理基线，四路审查与隔离故障复现；记录20项主要问题、依赖图、门禁与验证限制，并区分新增回归、存量漏项和0112验收阻断。仅审查，未实施修复。

- [桌宠上下文与角色细节自然提及调查](./reports/companion-context-relevance-research-2026-10-23.md)：核对重复开场的 persona 注入路径，对照 SillyTavern / OpenClaw / Hermes，区分人格、背景与本轮对话策略，提出最小修正和多轮验收；未实施。
- [桌宠上下文剪枝调查](./reports/companion-context-pruning-research-2026-10-24.md)：复核字段往返、分块边界与最终装配预算，对照 Character.AI / SillyTavern 官方资料；结合新用户模仿创作目标，推荐保留浅层分框、简化填写规则，全文迁移作为备选。含合成复现和作者/聊天质量验收建议，未实施运行时改造。
- [宿主说明精简的多轮聊天最小对照](./reports/host-prompt-trimming-multiturn-comparison-2026-10-24.md)：用 DeepSeek 官方模型对 ZP-2026-0149.1 切片 B 的改前/改后宿主说明做 8 个位置 × 2 版本共 16 条对照；记录无能力/转题回归、未复现无关重复，以及单次采样与 Agent 初筛的限制。维护者复核结论为两版差别不大，并要求保留 A 版的悬置请求延续性，结论与后续调整见报告末尾。

- [Pi 收敛切片真实调用与随包验收](./reports/pi-convergence-live-acceptance-2026-10-19.md)：Go / DeepSeek 的真实文本、Go 单次受控读取、固定16-token probe负例，以及 resolver 认证策略和原生 EOF 修复；记录 P2a 尚未闭环的范围。

- [聊天操作记录空折叠项调查](./reports/chat-operation-disclosure-investigation-2026-10-19.md)：复现 Skill 成功和失败记录的空详情，定位原生摘要缺失与无条件 disclosure；全工具按内容展开、有限摘要和失败解释已由 [ZP-2026-0132](../tasks/done/ZP-2026-0132-operation-record-disclosure.md) 实施并验收。

- [Agent 自维护记忆调查](./reports/agent-managed-memory-research-2026-10-18.md)：固定 OpenClaw、Hermes、OpenBitFun 源码，区分轻量工具记忆、助理本地资料与重型后台管线；核对 z-pet 写回闭环、聊天路线与备份缺口。后续 [ZP-2026-0130](../tasks/done/ZP-2026-0130-companion-memory-markdown-context.md) 已实现私人 Markdown 记忆、用户纠错/撤销、发送时读回与私有备份闭环，不含人格全文合并；实现与双平台验收见 [2026-11-08 报告](./reports/companion-memory-acceptance-2026-11-08.md)。

- [模型供应商与模型目录维护机制调查](./reports/ai-provider-catalog-maintenance-research-2026-10-18.md)：追溯本项目人工预设与连接级发现，核对 OpenBitFun / OpenCode 的共享目录、缓存刷新和 Models.dev 自动同步机制；列出版本差异及分层维护建议，尚未形成实施决定。

- [AI 服务商独立维护验收](./reports/ai-provider-management-acceptance-2026-10-18.md)：服务商直接编辑 / 删除、模型来源快捷入口、同名账号与零模型、Key 隔离、焦点恢复与三档浏览器检查。
- [AI 设置 OpenBitFun 采用验收](./reports/ai-settings-openbitfun-acceptance-2026-10-18.md)：模型池与完整配置流程、成员 / 删空兼容、三档浅深色浏览器、草稿与并发回归、隔离 WebView 11 动作和最终工程门禁；维护者整体流程复核仍待完成。

- [AI 设置采用 OpenBitFun 的固定版本证据](./reports/ai-settings-openbitfun-adoption-2026-10-18.md)：固定 v1.0.6，核对主页面、添加与发现、保存后验证、模型操作、共享服务和草稿恢复；关联整页改造计划，区分上游源码事实与本地隔离页面观察。

- [UI 架构收敛验收](./reports/ui-architecture-acceptance-2026-10-13.md)：ZP-2026-0097 及 `.1` 至 `.6` 的浏览器三档、聊天 / 桌宠菜单、原生九视图主题运行时、透明合成和最终工程门禁；列明真实供应商、备份恢复、DComp 等非目标。

- [交互蓝图端口连线复审与 MVP 取舍](./reports/blueprint-port-binding-decision-review-2026-10-12.md)：保留 ZP-2026-0121 的布局、输入、保存、撤销回归和后续方向；维护者已确认撤回并在 MVP 前暂缓，当前决定及重启条件见工作区 decision 0019。

- [Skill 总纲与 Reference 按需阅读验收](./reports/skill-routing-reference-acceptance-2026-10-10.md)：ZP-2026-0117 的两入口中文展示、搜索、旧 token 发送和三档浏览器窗口度量，独立 Agent 四路创作审阅，以及生产 WebView / 真实模型精确历史工具证据；区分三类验证与生成、安装等未覆盖范围。

- [模型总览实现验收](./reports/ai-model-overview-acceptance-2026-10-10.md)：ZP-2026-0116 的三档浅 / 深色浏览器验收，以及隔离 macOS WebView 从实际模型行发送 A2 和跨账号同名模型的 loopback 回执。

- [Accessibility Unicode 输入调查](./reports/zpet-accessibility-unicode-input-investigation-2026-10-10.md)：复现 macOS 原生 `typeText` 对中文不写入、ASCII 可写入、粘贴可完整写入；将问题定位为 ZP-2026-0023 输入 driver 的 Unicode 注入与诊断缺口，区分 driver 失败和应用层重绘竞态。

- [模型管理页面布局调查](./reports/model-management-layout-research-2026-10-10.md)：固定六个既有对标项目的源码，区分全局模型池、默认展开分组、供应商详情与模型用途选择；五个可比界面中三个提供跨供应商总览。用户确认的模型总览方向已由 [ZP-2026-0116](../tasks/done/ZP-2026-0116-ai-model-overview-workspace.md) 落实。

- [跨会话只读历史检索验收](./reports/chat-history-readonly-acceptance-2026-10-10.md)：ZP-2026-0115 的合成五会话真实 WebView / 模型、具体 Skill 加载与请求正文边界、原生只读预算及 Windows 专项脱敏证据，区分专项通过与既有 Windows 完整壳构建问题。

- [AI 供应商真实页面流程与聊天验收](./reports/zpet-live-provider-page-chat-experiment-2026-10-09.md)：2026-10-09 通过隔离桌面应用实际走 AI 设置、保存、页面测试、聊天选模和真实发送；五家供应商页面测试与聊天均成功，记录历史失败、凭据边界修复、探测契约缺口与覆盖局限。

  2026-10-10 遗留已晋升并完成：[ZP-2026-0113 原生 Responses 探测契约](../tasks/done/ZP-2026-0113-native-responses-connection-probe-contract.md)、[ZP-2026-0114 连接卡聊天入口](../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md)。任务保存源码核对、实现和验收记录；报告保留实验当天结论。

- [原生 Responses probe 验收](./reports/native-responses-probe-acceptance-2026-10-10.md)：ZP-2026-0113 的 Rust loopback、fixture / 编排契约、前端卡片状态及 macOS 隔离 WebView E2E 脱敏回执，记录 16 token 预算、合法终态与正文失败边界。

- [开源桌面应用发行与更新策略调研](./reports/open-source-desktop-update-strategy-2026-10.md)：核对 Tauri v2 updater、VS Code / Obsidian / Joplin / Element / KeePassXC 以及 OpenBitFun / OpenClaw / OpenCode 的发行与更新行为，为 ZP-2026-0112 提供签名整包更新、发布清单、更新状态和分阶段开发方案输入。

- [动作模板与运行时一致性调查](./reports/action-template-runtime-consistency-investigation-2026-10-04.md)：全量核对26个动作定义，记录快乐摇摆、跨槽位、蓝图、idle、复制节奏及低功耗差异；ZP-2026-0102已完成修复，文末包含直接对照和浏览器验收回执。

- [OpenBitFun UI 视觉架构调查与 z-pet 借鉴方案](./reports/openbitfun-ui-visual-architecture-research-2026-09-29.md)：固定 2026-09-29 官方源码，核对设计系统、语义主题、组件状态、外观运行时和防回退检查，对照当前 z-pet 的样式所有权问题并提出分步方案。

- [智谱 BigModel / Z.ai API 端点外部证据](./reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)：2026-09-28 核对官方文档的通用 / Coding Plan 端点、账号与计费规则，附无凭据 `/models` 端点探测；服务 ZP-2026-0090 连接路线。
- [智谱 BigModel / Z.ai 真实 Key 联调验收](./reports/zhipu-live-key-acceptance-2026-09-29.md)：2026-09-29 脱敏记录带 Key 的四条 `/models`、通用 / Coding Chat Completions、余额查询边界与 OAuth 范围；服务 ZP-2026-0090。
- [智谱 ZCode 连接与 Provider 配置调查](./reports/zcode-provider-connection-research-2026-09-28.md)：固定官方文档与 v3.14.3 开源仓库，核对首启三入口、Coding Plan / 通用 endpoint 区分、账号权益模型候选与能力未知三态；落地边界归 ZP-2026-0090。

- [桌宠角色百科与独立空间调查](./reports/character-knowledge-workspace-research-2026-09-24.md)：调查角色百科、world book / lorebook、每只桌宠独立空间与现有助理工作区的边界，提出三层数据模型和按需检索 MVP。

- [OpenBitFun 消息编辑、回退与分支会话调查](./reports/openbitfun-chat-edit-rollback-research-2026-09-19.md)：核对编辑回退与显式 fork，分析 z-pet 消息树、搜索、附件与工作记录的线性化影响；实施方案为提案。

- [OpenBitFun 工作流程 UI 调研](./reports/openbitfun-work-timeline-research-2026-09-19.md)：固定上游源码，核对顺序、命令展开 / 收起与滚动行为，并记录 z-pet 轮次时间线改造。

- [桌宠 Web Search 开源实现调查](./reports/web-search-open-source-research-2026-09-19.md)：固定 Cherry Studio / OpenCode / Open WebUI / OpenClaw 源码版本，比较免 Key 搜索路线并验证 Exa 匿名入口。

- [风铃镇线索与叙事优化调查](./reports/windbell-narrative-research-2026-09-19.md)：核对迎客分支与实际指引，结合互动叙事一手资料比较四种改良方向，提出亲历开场、人物收束和盲玩验证方案；尚非产品决策。
- [风铃镇真实模型试玩与打磨](./reports/windbell-live-playtest-2026-09-18.md)：记录 OpenCode Go 玩家试玩、剧情连续性与阅读交互问题、修订版复测及覆盖限制。
- [Agent 日志自排障调查](./reports/agent-log-self-diagnosis-research-2026-09-18.md)：实测 opencode 与 OpenBitFun 的运行证据落盘、终端转录、截断保全与跨会话查询设计，提炼六条可移植的日志自排障原则。

- [AI 连接激活与聊天选模调查](./reports/ai-connection-activation-research-2026-09-16.md)：比较连接、模型启用、测试结果与会话选择，核对当前全局激活的副作用并提出解耦建议。
- [AI 设置流程与界面模式调查](./reports/ai-settings-ui-patterns-research-2026-09.md)：固定 OpenBitFun / OpenCode 源码版本，核对服务商列表、添加流程、默认模型与高级设置行的组织。
- [助理工作空间与权限产品形态调研](./reports/assistant-workspace-permission-product-research-2026-09-15.md)：核对 OpenClaw / OpenBitFun 的自有空间、空间外访问、审批与持续助理机制，为 z-pet 两档权限方向提供证据。
- [AI Chat / Agent 轻量架构调查](./reports/ai-chat-agent-lightweight-architecture-research-2026-09.md)：桌面 AI Chat、Agent Runtime 与扩展宿主的架构比较。
- [BitFun / ZCode AI 聊天窗口对标与 z-pet 缺口调查](./reports/bitfun-zcode-chat-window-gap-research-2026-10-11.md)：固定 2026-10-11 上游 HEAD / release 页面与公开事件源码，核对聊天时间线、后台任务、上下文、资料、草稿和会话组织；区分当前已实现基线与 P0/P1/P2/P3 缺口，并记录 GitHub 直连超时导致未完成运行态 UX 验证。
- [开源 Harness 的 Provider 与凭据边界调查](./reports/open-source-harness-provider-credential-boundary-research-2026-09.md)：比较 OpenBitFun、Pi、DSH、OpenCode、Aider、Goose、Roo Code、OpenHands 与 ACP 的协议适配、凭据和 OAuth 责任边界。
- [OpenBitFun macOS JavaScript 运行时分发调查](./reports/openbitfun-macos-javascript-runtime-distribution-2026-09.md)：核对安装包是否附带或自动安装 Node，并拆分开发机路径、用户运行时和核心原生化三个问题。
