ID: ZP-2026-0023
Kind: maintenance
Priority: P1
Title: Agent 驱动的桌面 E2E Harness
Owner: qzq
Created: 2026-09-14
Updated: 2026-12-08
Scope: testing, tauri, desktop-ui, ai-chat, agent-workflow
Source: user-request（将真实桌宠窗口自动化和 Agent 视觉验收沉淀为可重复 E2E）
Children: ZP-2026-0023.1, ZP-2026-0023.2
Related: ZP-2026-0020, ZP-2026-0021, ZP-2026-0022, ZP-2026-0093, ZP-2026-0129, ZP-2026-0195.7

# Agent 驱动的桌面 E2E Harness

## 当前交接摘要

2026-12-08 维护者确认关闭本任务并移除旧的原生桌面输入 E2E 基建，原因如下：

- 原方案中隔离真实窗口聊天主链路、文件工具、取消、恢复、多会话并行与双平台覆盖已由 `npm run ops:hosted-chat-webview-e2e`（[ZP-2026-0195.7](../done/ZP-2026-0195.7-session-rollout.md)）、`npm run ops:ai-release-e2e`（[ZP-2026-0093](../done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md)）等跨平台 WebView 门禁替代；显式真实 provider 冒烟已由 `npm run ops:pi-live-webview-e2e`（[ZP-2026-0129](../done/ZP-2026-0129-ai-upstream-runtime-convergence.md)）替代。
- GitHub CI 已收敛为纯 Linux checks，不再规划 macOS 无障碍 GUI 进入默认 PR 门禁。
- 早期切片 [ZP-2026-0023.1](../done/ZP-2026-0023.1-macos-native-unicode-input-e2e.md) 的 macOS 原生输入脚本与测试夹具（`ops:desktop-input-e2e` 及配套 helper / driver / fixture 钩子）已同步退役清理；子任务 [ZP-2026-0023.2](./ZP-2026-0023.2-macos-native-unicode-input-negative-matrix.md) 一并移入 `invalid/`。

历史记录（2026-10-10）：中文原生自动化输入调查已完成。ZP-2026-0023.1 当时交付了仓库内 macOS AX / paste / readback / send driver、隔离 loopback 编排和 SQLite / fixture 三方核对并通过 5 轮门禁；ZP-2026-0023.2 当时延期承接异常路径。下方原始设计与验收清单保留作历史参考，不再推进。

## 目标

把 Pi 聊天与文件工具实验中一次性的 macOS 原生窗口验收，整理成可重复、可隔离、可由本地开发者、CI 或另一个 Agent 调用的桌面 E2E Harness。首轮覆盖真实 Tauri 聊天窗口的启动、输入、流式回复、取消、错误恢复、工具执行和进程清理，并产出机器可判定的结果与可选视觉证据。

Harness 不绑定 Pi。确定性主套件使用 fixture backend 验证 z-pet 自己的窗口、聊天、IPC 和生命周期；真实 Pi / provider 只作为显式启用的 live smoke。截图与 Agent 观察用于补充布局、状态和体验判断，不能替代文件、数据库、事件和进程等事实断言。

## 当前事实

- Vitest、Rust 测试和 Pi fixture worker 已覆盖大量模块与协议边界；仓库已有隔离原生 E2E 编排，但正式 OS Accessibility 输入 driver 与可重复 GUI 输入 Harness 尚未实现，现有 DOM composer 场景不能替代该覆盖。
- [ZP-2026-0020](../done/ZP-2026-0020-pi-chat-experiment.md) 和 [ZP-2026-0021](../done/ZP-2026-0021-pi-file-tool-experiment.md) 已证明：macOS Accessibility 可以按精确 PID 操作聊天输入框、发送和停止按钮，并可结合截图、native diagnostics、子进程和文件系统完成交叉验证。
- 上述验收依赖会话内临时驱动和人工编排，不是可提交、可复跑的测试工具；曾复用现有 1420 开发服务，因此不能直接作为隔离测试方案。
- Vite 开发端口固定为 1420 且严格互斥；测试不得停止、替换或误操作用户已有的 z-pet / Vite 实例。
- 仓库规范不提交本地视觉 QA 截图或 baseline PNG。长期证据只记录入口、窗口尺寸、DPR、结构化度量、观察结论和可复现命令。
- 2026-10-10 对原生 `cua_repl` 输入进行隔离复现：10-09 debug bundle 的聊天框用 `typeText` 输入中文后仍为空，ASCII 正常；`paste` 同一中文串可完整读回。现有 release E2E 未覆盖 OS 输入，不能排除此问题；正式 driver 需校验 Unicode 输入完整性。方法、版本、根因假设与边界见 [调查报告](../../material/reports/zpet-accessibility-unicode-input-investigation-2026-10-10.md)。

## 测试分层

### A. 确定性桌面 E2E

作为主套件，使用仓库内 fixture backend，不访问模型网络，不读取真实 provider 凭据。它负责验证应用自己的行为，可在稳定后成为 PR 门禁。

必须覆盖：

- 启动隔离的测试应用并精确取得 app PID、目标窗口 label / 标题和测试数据目录。
- 通过真实可访问性树打开或定位 `pet-chat`，向 composer 输入消息并触发发送，不用内部函数调用代替 GUI 操作。
- 观察首个增量早于完成态、唯一终态、输入与发送 / 停止控件状态，以及消息持久化后的恢复结果。
- 覆盖等待首段和流式途中取消；取消后没有迟到文本、意外工具执行或遗留 worker。
- 注入一次可控执行器错误；错误提示可恢复，下一次请求能成功完成。
- 在测试专用临时目录验证文件工具成功、拒绝覆盖、拒绝越界和取消。测试根目录只能由 native test 配置提供，不能由 WebView 或模型指定。
- 正常退出与失败清理都只回收本次 Harness 创建的进程、窗口和临时数据。

### B. 真实 AI / Agent smoke

作为显式 opt-in 套件，使用选定的真实 provider 和 Pi 执行层，验证发布候选链路没有与真实服务脱节。它消耗额度、依赖网络和外部服务，不作为默认 PR 硬门禁。

- 输入只使用短、低成本、可核对的请求；凭据通过专用 credential reference 获取，不把明文 secret 放入参数、环境变量、日志或截图。
- 不逐字比较自然语言回复。只断言有增量、唯一终态、请求身份一致、工具调用符合 allowlist、实际结果与回复不矛盾。
- provider 波动、限流和网络失败必须与产品回归分开归类，不能用无边界重试把外部故障伪装成稳定测试。

### C. Agent 视觉与探索验收

视觉 Agent 操作同一个隔离测试实例，按目标 surface 的 product / design 文档审阅真实状态。它可以截图、读取 Accessibility tree 和结构化测试结果，输出 `pass`、`fail` 或 `needs-human`；不能仅凭模型回复自称成功来通过工具验收。

首轮聊天窗口清单：

- 第一眼仍是当前桌宠、消息时间线和 composer，不退化为通用 AI 控制台。
- 初始、思考、流式、完成、取消、错误和工具结果状态之间没有空白窗口、重叠、裁切或不可恢复控件。
- 长消息、代码块、长模型名及错误提示不撑破消息列；滚动归属、composer 和 titlebar 操作保持可用。
- 默认窗口与低于正式最小尺寸的诊断场景分别记录窗口尺寸、DPR、overflow / 可见性度量和观察结论；窄窗口检查不冒充移动端产品验收。
- 截图保存到本机或 CI 临时 artifact 目录，不提交 Git；报告不得包含 prompt 全文、凭据、用户真实历史、本机敏感路径或 provider raw body。

## 隔离与安全契约

- Harness 必须拥有独立 app 数据、聊天数据库、临时文件工具根目录和诊断输出。不能读取、迁移或清理用户真实 z-pet 数据。
- 目标进程必须由本次运行创建并按 PID 校验；同名窗口、已有 1420 服务或另一份 z-pet 实例均视为外部资源，不得终止或接管。
- 首轮允许 macOS-only，明确列出 Accessibility 与 Screen Recording 权限的预检和缺失提示；驱动层保留平台 adapter 边界，不把 macOS AX 细节写进场景定义。
- 输入动作优先使用稳定的 accessibility role / name；确有必要时可补低噪音可访问性标识，但不得为测试在正式 UI 增加可见说明或调试控件。
- 每个步骤有超时、当前状态和失败证据；禁止无限等待、无限重试或用固定长时间 sleep 掩盖竞态。
- Harness 只允许执行场景清单中的受控动作。新增文件、终端、窗口或凭据能力必须单独评审，不能因为执行者是 Agent 就扩大权限。

## 交付切片

- [ ] 定义平台无关的场景、结果 schema、artifact 目录和退出码；提供一个非交互单命令入口及 `--help`，失败时指出具体步骤。
- [ ] 实现隔离启动器：独立数据与临时目录、精确 PID / 窗口识别、既有实例保护、超时和可靠清理。
- [ ] 将临时 macOS Accessibility 操作整理为仓库内可测试 driver，覆盖输入、发送、停止、可见文本 / 控件状态读取和窗口截图。
- [ ] 建立 fixture 驱动的聊天主链路场景，覆盖流式、完成、持久化、取消、执行器故障恢复与 worker 回收。
- [ ] 建立测试目录内的受限文件工具场景，以文件系统和 native diagnostics 作事实断言，运行后不在 Desktop 留测试文件。
- [ ] 提供显式 opt-in 的 Pi live smoke，控制请求数、额度和凭据边界，并与确定性套件分开报告。
- [ ] 固化 Agent 视觉验收输入和输出模板，关联具体 surface 文档，记录尺寸、DPR、结构化度量、截图位置和 `needs-human` 原因。
- [ ] 在同一机器连续重复运行，证明不会碰触已有实例和用户数据；稳定后再决定哪些确定性场景进入 CI 门禁。
- [ ] 更新 `docs/AGENT_NAV.md` 与长期测试文档，说明本地开发者、CI 和 Agent 分别如何调用；仓库测试、构建、文档和子模块检查通过。

## Agent 执行清单

后续接手验收的 Agent 应按下面的顺序工作：

1. 读取本任务、目标 surface 的 product / design 文档和测试命令说明；确认本轮是 fixture、live 还是视觉探索。
2. 运行 preflight，报告权限、端口、已有 z-pet 进程、测试数据根目录和凭据引用是否满足；不主动终止外部实例。
3. 执行确定性场景并读取结构化结果；任何机器断言失败时先保留本次 artifact，不用截图主观判断覆盖失败。
4. 只有在任务要求时执行 live smoke；记录 provider、model、低敏请求 ID、耗时区间和额度请求数，不记录 secret 或完整对话。
5. 按对应设计文档检查真实窗口状态并截图；对事实给出 `pass` / `fail`，对产品取舍使用 `needs-human`，不擅自修改设计规则。
6. 汇总复现命令、通过 / 失败步骤、清理结果和剩余风险；确认本次 app、worker 和临时文件均已回收，失败证据按策略保留。

## 验收标准

- [ ] 新环境按文档完成一次 preflight 后，可以通过单条命令运行确定性桌面 E2E，无需手工点击窗口。
- [ ] 用户已有 z-pet、1420 服务、聊天数据库和桌面文件在成功、失败、取消三种路径下均不被修改或终止。
- [ ] 聊天 fixture 场景能够稳定证明 GUI 输入、真实事件流、取消、错误恢复、持久化和进程清理，而非只验证内部 API。
- [ ] Unicode 输入覆盖 ASCII、中文及混合文本；记录注入方法、发送前读回和持久化结果，值不一致时明确失败。粘贴可作为文本注入方法，但不能冒充中文输入法 / marked-text 键盘路径已通过。
- [ ] 文件工具场景同时有 GUI 指令、tool lifecycle 和临时文件内容证据，并验证越界 / 覆盖 / 取消拒绝。
- [ ] live smoke 可以独立启用和跳过；未配置凭据时明确 `skipped`，不导致确定性套件失败。
- [ ] 视觉 Agent 报告包含目标文档、状态、窗口尺寸、DPR、结构化度量和判断依据；截图不进入 Git。
- [ ] 连续运行至少 5 次无残留进程、跨运行数据污染或偶发失败，再将对应 fixture 场景提升为 CI 门禁。
- [ ] macOS 首轮局限、Windows 后续 adapter、已知不稳定点和故障排查入口都有明确记录。

## 非目标

- 不用 E2E 替代 Vitest、Rust 单元 / 集成测试或 provider 协议样本测试。
- 不让真实模型输出成为逐字 golden snapshot，也不因模型措辞变化判定产品回归。
- 不在首轮承诺无人值守的跨平台 GUI CI；Windows driver 需要独立实现和验证。
- 不把 Codex Computer Use、某个专用 Agent 或一次聊天会话作为唯一执行环境；Harness 应有稳定命令和机器可读结果，Agent 只是调用与审阅者。
- 不借测试之名开放任意终端、任意文件系统、真实用户数据或正式应用调试后门。

## 风险与回滚

macOS Accessibility tree 在 WebView 重绘时可能短暂缺失，视觉渲染、系统动画和 runner 性能也会引入时序波动。实现应等待可观察状态转换并保留有界超时，不能依赖一次 AX 空快照或固定秒数。截图像素差异易受字体、DPR 和系统版本影响，首轮以结构化断言加 Agent rubric 为主，不建立脆弱的全窗口像素 golden。

在隔离与既有实例保护未通过前，不把 Harness 接入默认 CI。出现误操作、数据污染或残留进程时，立即关闭对应 E2E 入口并保留单元 / Rust 测试；测试能力退场不能改变产品运行时和用户数据格式。
