# Pi 执行层

> 状态：done（macOS Apple Silicon / Windows x64 通用操作助理；全部受支持 AI 路线的唯一默认执行层）
> 维护人：qzq
> 最后更新：2026-12-30（对齐桌面互动和 v14 传输协议）

## 所有权与支持范围

Pi AI / Agent Core 1.5.2 承担一次请求内的模型 HTTP / SSE 调用和 Agent loop。z-pet 拥有会话、人格与上下文、凭据、请求身份与取消、工具执行边界和桌宠表现，不加载完整 coding-agent、Pi 配置、技能或外部会话。

ADR 0015 的会话内核另有隔离探针。Pi SDK 1.5.2 的 `SessionManager` 按文件路径重开有效历史，`AgentSession` 可以用显式模型、资源和工具配置运行。宿主可观察 assistant `message_end` 划分模型步骤，用收敛后的 `prompt()` 和 `isIdle` 确认运行，再核对最终 Pi 条目与宿主轮次记录可读。流片段、工具执行结果和中断恢复须由宿主记录承接。打包和并发实测的范围及后续切片入口见 [可行性回执](../../material/reports/pi-session-spike-2026-12-04.md)。

Pi 1.5.2 的 stream function 接收 `TranscriptContext`：system prompt 与工具声明位于 `messages` 内。WebView 先以独立、必保留块发送宿主 Agent 执行契约与桌宠陪伴 / persona 上下文，再按预算加入 memory、lore 和 Skill 内容；Pi 随后按能力开关拼接 `FILE_CAPABILITY`、文件路线下的 `assistantContext`、`WEB_SEARCH_CAPABILITY`、其他启用工具说明、`PET_ACTION_CAPABILITY` 与 `APP_CAPABILITY`。工具说明定义清单、参数、业务范围和运行环境，执行契约负责当前目标、结果驱动续步、验证与真实状态。入口工具集合仍由宿主开关决定，提示块不授予能力或权限（ZP-2026-0178、ZP-2026-0149.1）。预算过滤使用 Pi 的 `getCurrentTools` 解析当前声明，每次模型调用重新生成含本轮提示和剩余工具声明的 system 消息。预算提示只在模型调用中出现。Pi 的 `@earendil-works/pi-schema` 校验器支持工具参数 coercion；适配器比较原始流式 JSON 与 Pi 解析参数，各工具再经严格 `prepareArguments` 与 host 校验后才执行。Pi 1.5.1 对带工具历史且本轮无可用工具的 Chat Completions 请求省略空 `tools` 字段。旧版兼容网关若拒绝此请求形状，可通过模型级 `requiresToolsWithToolHistory` 兼容元数据启用旧格式。`finishTurn` 继续负责完成后的停止决策，错误和取消继续硬退出。generic Chat Completions 不默认发送 `function.strict`。

完整聊天和快捷输入在发送边界捕获套组、模型、凭据引用、图像理解路线及相同规则装配的逐轮上下文。Pi 每次调用模型时重新投影本轮的 system 文本和仍有额度的工具。宿主会话接入可使用 `createPetChatAiTurnAssembler` 的 Pi 历史模式，提供系统上下文和当前用户消息，再由 `runTurn` 接受 Pi 的有效历史、消息写入回调及 SDK 的历史转换函数。历史中的旧 system 块和工具声明在运行时过滤，已提交的对话、工具结果与压缩摘要仍由 Pi 历史投影。工具权限由宿主按原生任务和模型路线选择。发起窗口用于投影、诊断与交互路由。模型凭据仍在原生边界读取。 [工具权限](./companion-assistant-workspace.done.md#权限与文件边界) · [合成验收](../../material/reports/pi-turn-context-acceptance-2026-12-04.md)

长会话压缩由 session worker 在追加当前用户条目后、首次模型请求前执行。worker 使用锁定 Pi 1.5.2 的 `prepareCompaction()` 计算原生历史投影和保留边界，再调用 Pi 的 `compact()` 由当前会话模型生成结构化 checkpoint 摘要并写入 Pi 原生 `compaction` 条目；切点落在轮次中间时 Pi 会分别总结更早历史与当前轮前缀，即两次摘要请求。[ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md) 于 2026-12-23 按对标调查确认这一路线。摘要请求经与主轮次相同的 `providerFetch`、模型注册、请求头与 reasoning 分派发出，但保留 Pi 自带的 summarization system prompt，不携带工具声明与桌宠 persona，不计入模型轮次或工具预算；输出上限 8,192 token、单次请求 60 秒超时。摘要请求失败（HTTP 或网络错误、`stopReason` 为 `error` / `length`、试图调用工具、只剩文件清单或分轮脚手架的空摘要）时，worker 回退到 `createDeterministicCompactionSummary` 的确定性限长摘录并写入同一个条目，本轮对话继续；宿主取消或 worker 期限到达发生在摘要期间时不写压缩条目。失败的摘要请求不改变本轮的失败分类。Pi 会话文件仍由 worker 单独写入。实施与回环矩阵见 [ZP-2026-0222](../../tasks/done/ZP-2026-0222-pi-native-compaction-model-summary.md)，边界与分支语义见 [ZP-2026-0221](../../tasks/done/ZP-2026-0221-hosted-session-compaction.md)。

触发规则按会话归属区分（[ZP-2026-0226](../../tasks/done/ZP-2026-0226-companion-context-compaction.md)、[ADR 0018](../../KB/decisions/0018-companion-and-work-chat.md)）。宿主在 `PiSessionBinding` 上用 `companion: true` 标记套组主聊天（`turn_sessions.companion_day` 非空），经协议 v14 的 `session` 对象传给 worker；worker 只读这个标记，不按日期、标题或窗口来源推断，独立对话不携带该键，`false` 与其他值按 `invalid-request` 拒绝。

- 两类对话共用窗口保护。首次模型请求前，worker 对 `convertToLlm(sessionHistory)` 投影出的较早摘要、历轮消息和工具结果逐条估算并做中文修正。本次固定提示、工具声明和当前问题单独计算。窗口检查取两者之和与 Pi 基于用量的整次保守估算中的较大值，达到 `contextWindow − 输出预算 − 安全余量` 时压缩。
- 仅主聊天另设 32K token 的有效历史预算，排除本次必要输入及前次用量中的固定提示和工具声明。仅容量触发时，近期原文保留目标为 8K token，受窗口可用空间限制。worker 先将原文目标按中文比例换算为 Pi 切点单位，再加上当前问题的 Pi 原生估算，交给 `prepareCompaction()` 从末尾倒数，避免长问题挤掉原话。摘要另计，实际保留量受合法切点与消息粒度约束。两种条件同时满足时优先使用窗口保护的保留量。32K 与 8K 为内部试验值，依据见任务中的回放对比。

切点落在工具结果之后时工具调用与结果一起被摘要，落在带工具调用的助手消息之前时一起保留，保留尾部不会出现未配对的工具消息；没有可压缩前缀时记 `compaction.skipped` 并按原请求继续，必要内容本身超限仍由既有检查显式拒绝。主聊天的每次摘要（首次、增量、分轮前缀）都通过 Pi `compact()` 的 `customInstructions` 追加陪伴摘要重点（未完话题、最新决定与纠正、限制、约定、未兑现承诺、语气、区分用户原话 / 桌宠建议 / 猜测），格式仍由 Pi 的 summarization prompt 决定；摘要请求不带工具，不写 `MEMORY.md`，长期偏好仍由正常对话中的 `memory` 工具维护，`APP_CAPABILITY` 明确压缩摘要本身不能成为长期事实。回环对比脚本为 `ops/pi/measure-companion-compaction.mjs`。

`session-commit` 仅传递条目种类、ID 与父 ID；宿主在活动尝试的游标事务中保存“发生过压缩”的布尔事实。宿主结算时为已经落库的用户行补写 `contextBudget: summarized`，无需聊天窗口保持打开。冷启动从 Pi JSONL 识别 compaction 条目并补记。重建展示索引按用户消息 ID 合并所有尝试的整理标记，包括只有重试时才发生的整理，不调用模型或工具。该事实也随 `chat_turn_list` 快照提供给前端，窗口仅在最近有效用户轮次显示一次提示。worker 使用中文字符额外安全余量与输出预留作触发估算，并记录估算输入与 provider usage 差异供诊断核对。诊断以 `agent.compaction.summarySource` 区分 `model` 与 `deterministic`，以 `agent.compaction.trigger` 区分 `window` 与 `companion-budget`，并记录 `estimatedTokens` / `requiredTokens` / `keepRecentTokens`（主聊天另有 `historyTokens`），记录摘要 usage，并以 `provider.request.purpose = compaction-summary` 标记摘要请求；`compaction.summary_failed` 只记失败种类、状态码、失败分类与错误名，不含 provider 正文；`compaction.skipped` 只记没有可压缩前缀的原因。分支与编辑继续由 Pi 的 `firstKeptEntryId` 边界处理，完整原始条目保留在 JSONL 文件中。实施及测试见 [ZP-2026-0221](../../tasks/done/ZP-2026-0221-hosted-session-compaction.md)、[ZP-2026-0222](../../tasks/done/ZP-2026-0222-pi-native-compaction-model-summary.md) 与 [ZP-2026-0220](../../tasks/done/ZP-2026-0220-chat-context-and-session-followup.md)。

当前支持 macOS 14.0 及以上的 Apple Silicon 与 Windows x64。[ADR 0005](../../KB/decisions/0005-macos-apple-silicon-only.md) 规定 macOS 最低版本和芯片范围；Linux 与 Windows ARM64 尚不选择 Pi。SDK 内包含其他供应商不代表 z-pet 已经支持或验证它们。自 ZP-2026-0129（2026-10-22）起，Pi 是全部受支持 AI 路线的唯一默认执行层：普通聊天、标题、图片、连接测试 / probe 与 auth-status 在 Node 与资源自检通过后统一进入 Pi worker，`ZPET_AI_BACKEND` 环境变量与 pi-runtime.json 的 `backend` 回滚开关已删除（旧配置中的 backend 字段被忽略）。某路线出现问题时通过回退整个已验收应用 / worker 版本处理，不再支持按请求切回旧执行器；已开始执行后的失败不会重放到其他执行器。

| 能力 | 执行归属 |
| --- | --- |
| 兼容 Chat Completions 纯文本聊天 | Pi worker（含桌宠助理 auto 路线） |
| OpenAI / OpenRouter / xAI / 自定义兼容连接的 Responses 路线 | Pi `openAIResponsesApi`；OpenAI 官方默认即为 Responses，OpenRouter 官方默认仍为 Chat |
| Anthropic / Gemini 预设的纯文本聊天（2026-10-21） | `anthropic-messages` / `gemini-generate-content` 走 Pi 公开 Messages / GenerateContent SDK；官方 profile 支持隐式默认根，anthropic `/v1` 端点形态精确转换；openai-compatible 单模型 A/G 覆盖（2026-10-22 起同样经 Pi 执行，仍要求显式根地址） |
| 上述路由的非流式标题 | 收集同一 Pi 流；文件、搜索、应用和桌宠动作工具全部关闭 |
| 图片聊天（全部受支持格式，2026-10-22） | 同一 worker 契约以 user 消息 `parts` 携带有界图片（≤4 张、base64 ≤8 MiB/张，文本帧仍 512 KiB）；Pi 适配器转为 openai `input_image` / anthropic base64 source / gemini inlineData；模型 input 显式带 `image`，禁止 SDK 静默降级为占位文本 |
| 图片工具 `view_image` / `analyze_image`（ZP-2026-0159，2026-11-01） | 请求行 `imageTools`/`imageAnalysis` 独立门控：视觉主模型路线声明 `view_image`（tool-result 帧独立 image 通道回传 ≤5 MiB 交付像素，操作记录仅元数据）；配置图像理解用途后文本路线声明 `analyze_image`，由原生 broker 以任务开始时冻结的路线快照发起 60s 有界无工具子请求（父取消贯穿、凭据只在原生边界解析）。受控附件引用 `zpet-attachment:<sessionId>/<attachmentId>` 以 chat 数据库归属校验解析，仅 image 工具可用 |
| 结构化桌宠动作工具 | 受支持平台 debug、`pet-chat` 与 `ZPET_PI_PET_FEEDBACK=1` 时注册 `suggest_pet_action`；只产生受控建议，不直接执行 Runtime |
| assistant emoji 表情反馈 | 继续由 z-pet Gateway 归一化并交给受控动作入口 |
| Pi 随包公共模型目录 | 由构建期 Pi provider 快照和独立 protocol 7 catalog worker 提供；无凭据、无 provider 网络请求，只返回有界分页目录，不改变用户成员或默认模型 |
| 连接测试与认证状态 | 全部路线共用 resolver、临时凭据 store 和 protocol 7 probe/auth-status；连接成功不等于 Node 环境可用 |
| 连接级模型发现 | 保留当前 `/models` 实现（Rust 侧最小请求），不因 Pi 静态目录而删除 |
| 其他供应商、模型、API 格式 | 按 Pi 已注册 factory 与 resolver 规则解析，不因 Pi SDK 的支持列表扩大承诺 |
| 文件与系统命令工具 | macOS Apple Silicon / Windows x64、`pet-chat`、有效 suiteId 与受支持 Pi 助理路线使用正式原生 broker；图片工具在同一 broker 边界内按显式视觉元数据门控（ZP-2026-0159 起路由图片能力与工具图片结果不再互相排斥） |

图片工具的 worker 业务协议当前不回传 token usage 帧。主模型请求与 `analyze_image` 视觉子请求因此只能记录 request / model / prompt 字符数、交付字节、耗时、结果和终态等可核实字段；token 用量与费用保持 `unknown`，不能写入 0，也不能从模型回复完成事件推断实际用量。后续若扩展协议，应在独立版本变更中补齐父请求与分析子请求的关联和取消 / 失败用量语义。

这些是请求发出前的能力分工，不是收到部分回复后的重放策略。`supports_chat_request` 在流式和非流式两个入口一致使用，图片对全部受支持格式放行；ZP-2026-0158 D 起 assistant 任务门控 `supports_request` 同样按路由图片能力判断——图片轮次在有界附件校验、512 KiB 文本帧 + 图片字节独立预算与 worker 诊断 elide 的投影下直接创建 assistant 任务并保留应用工具，不再回落普通聊天路由。通用 provider-native 动作工具仍默认关闭，只有 native Pi transport 标记的 `pi-pet-feedback` 建议能越过该默认门控。旧 genai / native wire 与 WebView AI SDK 执行器已删除，不存在第二套同能力默认分支。

## 安装与本机配置

macOS Apple Silicon 与 Windows x64 应用随包提供私有 **Node 24.22.3**，普通用户无需安装 Node、npm、Homebrew 或创建运行时配置。Tauri macOS 配置声明应用最低支持 **macOS 14.0**，高于随包 Node 二进制的 `LC_BUILD_VERSION` 最低要求（13.5）。运行时随应用升级，不修改系统环境。应用默认不探测系统 Node，也不运行 shell 初始化文件。

仅开发、排障或本机 Node 覆盖时，可在 macOS 的 `~/.zpet/pi-runtime.json` 或 Windows 的 `%USERPROFILE%\.zpet\pi-runtime.json` 配置；以下为 macOS 路径示例，Windows 覆盖需使用 JSON 转义后的绝对路径：

```json
{
  "nodePath": "/absolute/path/to/node"
}
```

`nodePath` 必须是绝对路径，显式覆盖仍接受 **22.19.0 及以上的 22.x，或 24.x**；省略时使用 macOS 包内 `Contents/MacOS/zpet-node` 或 Windows 应用可执行文件旁的 `zpet-node.exe`。包内运行时缺失、损坏、目标架构或精确版本错配均报 `pi-runtime-invalid`，不会借用系统 Node 掩盖分发错误。配置至多 8 KiB，未知字段和无效 JSON 明确报错（旧配置遗留的 `backend` 字段在 ZP-2026-0129 后被忽略，不再具有回滚语义）；配置不保存凭据，也不进入 preferences 或套组导出。

`ZPET_PI_NODE` 优先于 nodePath。开发启动 `npm run dev:pet -- --open-chat`（或对应的 `dev:pet:agent` 隔离入口），可用 `ZPET_PI_NODE` 指定受支持版本；桌宠动作实验按需追加 `--pi-pet-feedback`。`ZPET_AI_BACKEND` 与 `dev:pet:pi` / `--ai-backend` 已随单执行层收敛删除。旧 `--pi-file-tools` 不再控制正式工具。

启动前用清空环境的 `node --version` 做限时、限长校验；包内版本必须与 manifest 完全一致。`pi-node-invalid` / `pi-node-version` 用于显式覆盖的诊断，`pi-node-missing` 保留历史错误兼容；本机配置无效为 `pi-config-invalid`。普通界面引导组件故障用户更新或重新安装应用，自定义配置故障则提示移除覆盖；普通诊断摘要不暴露本机路径、API key 或 SDK 原始错误。debug 独立详细日志按下述边界保留受限错误现场。

安装后的可执行文件提供 `--check-pi-runtime`：用同一 Node 探测、主 worker 与连接测试 probe worker 资源校验，以及真实主 worker ready 握手做自检，然后回收 worker，输出固定 JSON 摘要并以退出码 0 / 1 表达结果。不打开桌宠窗口、不读取凭据、不发网络请求、不授予工具权限；整个自检至多 5 秒。环境变量和本机配置同正常应用一致。

开发入口 `npm run tauri dev` 与 `npm run dev:pet*` 在启动 Tauri / Cargo 前串行构建 Pi 和 authoring 资源；Tauri `beforeDevCommand` 只负责启动 Vite。Tauri 会并发启动 `beforeDevCommand` 与 Cargo，若把资源构建留在 hook 中，Rust debug 进程可能在生成清单更新前解析旧 worker 协议并拒绝连接测试。

Tauri CLI 的 dev watcher 监视整个 `src-tauri/`，只按 `src-tauri/.taurignore`（加内置的 `node_modules/`、`target/`、`gen/`、`Cargo.lock`）过滤，不读 `.gitignore`。Pi 运行时、随包 Node、authoring 组件与 JS 许可清单这些生成物都在它的范围内，所以仓库把根 `.gitignore` 中全部 `/src-tauri/` 生成物同步登记到 `src-tauri/.taurignore`：同一 checkout 里并发的 `npm run build` 或第二个 dev 启动器重写资源时，不再把每个路径当成源码变更去逐轮重建并重启桌宠（2027-01-01 一次并发构建触发了 6 轮）。目录模式不带尾斜杠，使已删除目录的事件同样被过滤；`src/tauri-config.test.ts` 固定两份清单一致。忽略清单在 watcher 启动时读取一次，运行中的实例需重启才会应用新增规则。

## 资源与许可

`ops/pi/build-runtime.mjs` 从锁文件和实际 bundle 模块图构建独立 `worker.mjs`，产物位于忽略的 `src-tauri/resources/pi/`。Tauri 安装包内落在 macOS 的 `Contents/Resources/pi/` 或 Windows 应用目录的 `pi/`，包括版本 / 哈希 manifest、第三方清单和完整许可文本。manifest 的 platform 分别为 `darwin` / `win32`，Node 目标与可执行文件名随目标平台记录。Pi 代码不进入 WebView bundle；运行时不依赖 npm、node_modules 或源码 checkout。

同一资源输出目录的构建通过相邻 `<输出目录>.build/lock.sqlite` 的 SQLite 写事务串行化，最多等待 60 秒。构建先在独立 staging 目录写入并校验 manifest、文件长度与 SHA-256，再暂存旧目录并发布新目录。发布失败时恢复旧目录。进程异常退出会释放锁，下一次构建先在锁内恢复中断的替换并清理遗留 staging。两次目录改名之间，外部读者可能短暂找不到输出路径。若此时退出或回滚也失败，旧产物保留在 `.build/previous`，下次构建取得锁后可恢复。锁文件和临时目录均位于 Tauri 的 Pi 资源目录之外。

`ops/pi/node-runtime.lock.json` 锁定 Node 官方 macOS arm64 tar.gz 与 Windows x64 ZIP、版本及 SHA-256。构建 CLI 调用 `prepare-node-runtime.mjs`，校验归档后仅提取可执行文件与完整 LICENSE；不安装 npm。下载发生在构建期，通过校验的忽略缓存可离线复用。`TAURI_ENV_TARGET_TRIPLE` 选择目标架构，未指定时使用当前平台；接受 `aarch64-apple-darwin` 与 `x86_64-pc-windows-msvc`，macOS Intel / universal、Windows ARM64 / x86 等未支持目标在下载前拒绝。`src-tauri/build.rs` 同时拒绝非 aarch64 的 macOS 原生构建。Linux 不供应 Node。

`tauri.macos.conf.json` 与 `tauri.windows.conf.json` 通过 `externalBin` 打包目标架构的 `zpet-node` / `zpet-node.exe`，macOS 辅助程序进入 Tauri 签名流程。归档哈希在构建期验证，Node 精确版本与目标身份在启动时验证；不以官方二进制原始哈希校验签名后的 Mach-O，因为签名会改变文件字节。正式签名与公证仍属发布流程。只有 Cargo 开发输出目录内的 debug 可执行文件允许使用生成的 `src-tauri/binaries/` 回退；开发启动器不会把运行 npm 的系统 Node 自动设为覆盖。

Node 保持默认 V8 / WebAssembly 支持，不能使用 `--jitless`（Node fetch 的 HTTP 解析器依赖 WebAssembly）。`src-tauri/Entitlements.plist` 为 hardened runtime 声明 `com.apple.security.cs.allow-jit`。当前 Tauri 会将同一 entitlement 同时应用于宿主和辅助程序，正式发布前需维护者审核该安全变更。安装包验收会对临时副本的 Node 重新做 ad-hoc hardened 签名（使用该配置），验证真实 worker 握手与本地 HTTP fetch；这不等同 Developer ID 签名或公证完成。

`pi_runtime.rs` 使用 Tauri resource directory；release、macOS debug `.app` 和移出 Cargo 开发输出目录的 Windows debug 应用均不允许源码回退。只有未打包的 debug checkout 可以读取构建生成的 resources 目录。执行前验证 manifest schema、worker protocol v14、SDK 版本、entrypoint、文件长度和 SHA-256；公共目录另外要求 `catalogProtocolVersion: 7` 与 `model-catalog-worker.mjs`，auth-status / probe operation worker 还要求 `operationProtocolVersion: 7` 和白名单文件名，JSONL ready 再确认对应协议与 SDK 版本。会话 worker 同样按清单校验文件长度与 SHA-256，`--check-pi-runtime` 只确认它能启动并握手，不打开会话，也不访问模型。Windows 的 Node 探测与 worker 使用隐藏子进程，不弹出终端窗口。哈希用于检测错配和损坏，不能替代安装包签名或 OS 沙箱。

第三方清单声明 Pi 执行资源与随包 Node，包含 Node 官方完整 LICENSE 中的依赖声明；其他既有前端 / Rust 依赖与角色素材不因此获得许可确认。公开发行前的维护者审阅已于 2026-09-26 通过，见 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)。

Pi 1.5.2 运行时 manifest 精确记录构建时实际参与 bundle 的 44 个 npm 包，含 Pi AI、Pi Agent Core、pi-schema、Pi Telemetry、OpenAI 7.19.0、Anthropic / Google adapter 依赖与 partial-json 0.1.7；TypeBox 不再进入 worker。ZP-2026-0195.4 为会话 worker 增加 `@earendil-works/pi-coding-agent` 与其 `cross-spawn` 依赖链共 7 个包，主聊天 worker 的包集合不变。Pi npm 包缺少 LICENSE 的部分由官方 v1.5.2 标签 MIT 文本补齐。目录构建快照生成于 2026-11-10，当前 43 个上游 provider 共 1,643 个聊天模型；z-pet 绑定的 provider 子集通过独立 catalog worker 提供 550 个候选。资源 manifest、worker ready 与 native SDK 版本检查一起锁定 1.5.2，混用版本会被拒绝。该资源验收不替代新安装包的 Windows 实机、正式签名与发布验收。

## 请求与进程生命周期

`ai_stream_text_chat` 在诊断 scope 外用 `Box::pin` 将流式聊天 future 放到堆上，使 Tauri 在 Windows UI 线程提交异步任务时只传递轻量的命令状态。完整聊天和快捷输入共用该入口。自 ZP-2026-0195.7 起，macOS Apple Silicon 与 Windows x64 的桌面完整聊天和快捷输入只经宿主轮次执行：该入口在桌面上只服务标题请求，其余调用者是浏览器演示与注入 responder 的测试，发行包没有窗口执行路径或回退开关（[会话生命周期](conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)）。宿主轮次通过同一 Pi transport 派发到独立的 `session-worker.mjs`：请求携带会话目录、已绑定的文件、分支边界、尝试身份，以及仅套组主聊天携带的 `companion` 标记（协议 v14，决定按容量整理上下文，见上文触发规则），worker 用 Pi `SessionManager` 从边界分支、逐条提交消息并上报 `session-commit` 帧，宿主以这些帧推进恢复游标。边界或文件缺失时 worker 返回 `session-unavailable`，不调用模型。会话 worker 通过 `ops/pi/pi-session-surface.mjs` 使用 `pi-coding-agent` 的会话管理、消息投影和压缩模块，不带入其 TUI、MCP 或 Codemode 依赖。正文观察者脱离发起窗口，宿主停止确认涵盖握手和写入请求阶段，只有子进程和原生任务排空后才释放轮次。有效历史与恢复的存储归属见 [ZP-2026-0195.4](../../tasks/done/ZP-2026-0195.4-session-persistence-and-recovery.md)。排查请求尚未发出就发生的 Windows 栈溢出时，应使用 release 构建复测。

每次请求启动一个可信 Node 子进程，轮次结束即退出，没有空闲 worker 池；cwd 为执行资源目录。通过 stdin 传入一次请求和工具结果，stdout 仅为严格 JSONL。debug 原生流式请求或 Pi operation 开启独立详细日志时，宿主显式设置 worker 的 `ZPET_CHAT_DIAGNOSTICS=detailed` 并接收受限 stderr；其他情况下 stderr 丢弃。清空继承环境，只保留必要 OS 路径和临时目录变量，不继承 `NODE_OPTIONS`、其他 provider 凭据或代理配置。

模型活跃等待预算 120 秒，工具 RPC 等待不消耗这项预算。Node 版本探测另有限时 3 秒且包含在请求时限内。请求上限为 512 KiB / 128 消息，普通帧上限为 64 KiB，工具调用帧上限为 2 MiB，以容纳写入参数的 JSON 转义。worker 到宿主的累计输出上限为 4 MiB / 65536 帧。聊天协议 v14 新增主聊天当轮引用 `desktopObservation` 与无会话、空工具集的短答标记 `touchReply`，详见[桌面互动与下一条主聊天](./conversation-execution-lifecycle.done.md#桌面互动与下一条主聊天)。该协议可接收模型配置的上下文窗口、最大输出与可选的思考强度、开关或预算（ZP-2026-0188），并显式声明 webSearch、appTools、imageTools、imageAnalysis 与 dailyTools。短文本增量按 4096 个 UTF-16 码元或 16 毫秒合并发送，工具调用和终态之前会先发送已缓冲文本。文件、终端、搜索和应用工具 RPC 共享工作预算，搜索另限 8 次。桌宠动作 RPC 独立计数，`suggest_pet_action` 最多一次。完成必须有可见文本、唯一完成事件、无额外协议输出和干净进程退出。

含桌面引用的首次请求关闭 Pi 会话缓存关联。worker 在 Agent 收到任何增量前检查完整终态，纯文本直接复用原始流，因此首字需要等待。合法工具提案触发一次只带正式上下文的独立请求，可能产生额外费用。两次都计入现有模型轮数和活跃等待预算，仅正式调用消耗工具次数。引用因预算舍弃时沿用普通流式路径。

聊天和标题每次模型调用按 [OpenBitFun 的预算公式](https://github.com/openBitFun/OpenBitFun/blob/d0e7aea86dbc398551af085bd97eaa4ffb6b310f/src/crates/contracts/core-types/src/token_estimate.rs#L5-L20) 计算输出。上下文取模型池配置或端点精确匹配的内置目录值，缺省用 128128 token，已知目录上限会约束模型池配置。模型配置或同一目录记录的最大输出为正数且不超过上下文的 40% 时采用该值。自动档从 8000、16000、24000、32000、64000 中选择不超过上下文四分之一的最高档，低于首档时取四分之一，64000 档要求至少 400000 上下文。目录记录还约束实际采用的输出上限。工具聊天按 Pi SDK 的输入估算保留余量，剩余窗口不足时收紧当前调用的输出预算。应用工具已启用且窗口至多 32,768 token 时，Pi 使用简短的工具提示与参数说明，预留窗口的八分之一，工具参数和执行仍经过同一校验。其他工具聊天沿用 10,000 token 余量。连接 probe 的默认预算为 16 token。Pi Chat Completions 路线若按服务预设、provider、模型和实际根地址精确匹配内置目录中的推理模型，则预算为 256 token。worker 与披露文案共享 `src/ai/ai-connection-probe-budget.json`。

成功响应的 SSE 字节上限为每个预算 token 512 字节，范围为 4–256 MiB。错误响应和每轮解码后的模型输出各有 4 MiB 上限。详细诊断记录有效上下文、输出预算、实际发出的输出上限及服务商返回的 token 用量。

图片工具结果有互斥形状：成功 `view_image` 携带有界像素、可恢复业务失败不带像素、`analyze_image` 只返回文本。原生与 worker 校验保持一致；用户取消与无效协议仍终止任务，业务失败则作为工具结果交给模型处理。图片交付 MIME、字节和尺寸来自同一次编码结果，源文件元数据仍描述原始文件；像素与解码分配预算在构造 payload 前检查。图片结果的独立像素通道沿用 v7 引入的形状。

公共目录查询使用独立的 protocol v7 worker，不复用聊天协议或 provider 凭据。宿主发送 `catalog-list` 请求，最多携带 provider、service preset、api format、规整后的根地址、模型过滤和 cursor；worker 只读取构建期的 `model-catalog-data.json`，返回 SDK / catalog revision、binding 摘要和有界模型页。Tauri request registry 负责窗口关闭或取消时回收该 worker；坏 cursor、越界输入、协议 / manifest 不匹配和超出响应上限均失败关闭。目录候选是推荐事实，不能证明连接或账号权益，也不会自动加入模型池、修改默认值或覆盖用户 metadata。

auth-status 与 probe 使用独立的 `operationProtocolVersion: 7` worker。Rust 宿主在 ready 阶段使用独立 5 秒上限，auth-status 执行上限 5 秒，probe 执行上限 30 秒，并要求恰好 ready + 一个 operation frame、requestId / operation 匹配、正常 EOF 和成功退出；合法 error frame 需要对应 exit 1。重复帧、额外 stdout、协议版本或结果形状错误失败关闭。未知执行错误归一为 `provider-unavailable`；错误帧只可附带有界 HTTP status，不带原始 message 或 secret。取消、超时和协议错误回收子进程并有界排空 stderr。

auth-status 接收宿主压缩后的 `configured` / `missing` / `unavailable`，并通过一次性 stdin 临时 provider-scoped CredentialStore 调用 `checkAuth()`；`none` 不转发 key。probe 复用聊天 worker 的 `runTurn`，使用一句固定提示、对应路线的输出预算、禁用全部工具，并排空至合法终态与非空 assistant 文本。它从宿主的临时凭据 store 获取 Key；自定义兼容路线传递 `credentialPolicy`，`none` 强制 keyless。`ai_test_connection` 接入该 probe。聊天、标题、auth-status 与 probe 共用 `model-resolver.mjs`；请求可携带 `providerId` / `apiFormat`，不猜测模型别名、不更换 endpoint 或认证目的地，执行失败不跨后端重放。

Responses 由 Pi 公开 `openAIResponsesApi` 执行；公开 SDK hook 校验最终 payload 仍含有界 `max_output_tokens`，不自行拼接 wire。仅接受事件类型与 status 一致的 `completed`，或 `incomplete_details.reason == "max_output_tokens"` 的 `incomplete`；重复终态、终态后事件、缺失 / 非终态 status、provider error 均失败。probe 还要求 assistant `output_text`，拒绝 refusal-only、reasoning-only 和 user echo。显式模型 Chat 覆盖仍走 Chat；Responses 可执行目录元数据还要求快照 endpoint 精确匹配，不把官方 reasoning / compat 自动带到自定义代理。

Anthropic / Gemini 文本由 Pi 公开 `anthropicMessagesApi` / `googleGenerativeAIApi` 执行（2026-10-21）。两处锁定版本 SDK 边界有防御：anthropic 适配器把显式 `reasoning: "off"` 算成 NaN thinking 预算，当前目录允许显式关闭时，worker 走适配器的禁用路径；google 适配器拒绝 per-call fetch，单请求 worker 在 turn 期间以同一引用替换模块级 `globalThis.fetch` 并在 agent idle 后恢复。端点 profile：z-pet 保存的 anthropic 官方 `/v1` 形态被精确剥去 `/v1` 交给 SDK 根（最终 `.../v1/messages`，SDK 附加 `?beta=true` 属同端点），其余代理形态原样转发不猜测；Gemini base 携带版本路径原样使用。A/G 目录元数据合并同样要求转换后 base 与目录根精确相等。认证分别走 `x-api-key` 与 `x-goog-api-key`，均不发送 `Authorization`；opencode.ai 域全部端点族附加必需的 `x-opencode-session`。openai-compatible 单模型 A/G 覆盖自 2026-10-22 起同样经 Pi 执行（仍要求显式根地址），不再保留 native 路线。

普通聊天和标题默认使用服务端思考设置。Auto 省略档位、开关和预算覆盖，并抑制 Pi 适配器会自动生成的关闭参数。显式选择经原生传输进入协议 v14，worker 对照当前目录验证档位与开关。持久化目录选择失效时回退到 Auto，手动映射则要求当前模型、服务预设、兼容模式和根地址全匹配。

`reasoning-request.mjs` 在发送前验证手动映射并写入最终 JSON body 的单个标量字段。字段保护清单由前端和 worker 共用。固定 probe 复用 Auto 请求逻辑，并要求在请求预算内取得可见文本。详细诊断通过 operation stderr 采集。

2026-10-21 在已安装 Windows x64 验收包内实测：OpenCode Go 默认 `kimi-k3` 收到 HTTP 200，16-token 测试预算全用于推理，probe 以 `missing-final-text` 归一为 `provider-unavailable`。[Windows x64 live 验收报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)

2026-12-01 在本机 DeepSeek 和智谱 GLM Coding Plan 的 Chat Completions 路线上观察到相同的预算耗尽。用重新构建的 macOS probe worker 和私有 Node，向 `deepseek-flash` 与 `glm-5.3-flash` 的已配置官方端点各发送一次固定测试请求。两条请求的实际输出上限均为 256 token，均收到 HTTP 200 和非空助手文本。

单请求的 operation / catalog helper 写完后显式释放 stdin，向 worker 发送 EOF；Tokio Unix `ChildStdin.shutdown()` 本身不关闭管道。无 preset 的旧兼容调用同样遵守显式 `credentialPolicy`，未提供时保留 legacy optional，固定套餐策略保持不受覆盖。2026-10-19 新版 macOS 调试包的 checkout 外自检、Go/DeepSeek 真实短文本及 Go 单次受控 worker 工具往返已通过；该次历史验收中的真实 16-token probe 失败；本次修复不改写旧结果，完整历史证据见 [脱敏验收报告](../../material/reports/pi-convergence-live-acceptance-2026-10-19.md)。

受控文件 / 终端 / 搜索工具调用在 native streaming 边界转换为 provider-neutral `chat-execution-started` / `chat-execution-ended`，一轮内使用短 execution ID 配对。聊天事件仅携带 `category: "work"` 与 `succeeded | failed | cancelled`；应用请求和文件路径通过当前 suite 的独立 assistant 快照展示。实际开始执行后发送 started。询问用户范围时使用普通回复结束该轮。每个已开始的调用在 broker 返回或取消后先发唯一 ended，再把脱敏结果送回 worker。`suggest_pet_action` 不产生 working lifecycle；合法参数被净化为带 `source: "pi-pet-feedback"` 的内部 stream chunk，Gateway 再补齐 conversation、message 和 suite identity。

停止、Channel 断开和流错误显式杀死并等待子进程，future 超时或丢弃由 kill-on-drop 兜底。完整聊天收起时保留 WebView，registry 请求继续归原窗口所有。窗口销毁或页面重载取消该窗口的 registry 请求，重载入口在 `platform/windowing.rs` 的 `handle_page_load`。宿主退出关闭请求注册并取消所有活跃请求，在真正退出时最多等待 3 秒，让原生任务和受监管的子进程完成清理。worker 收到 stdin EOF / close 或终止信号会取消 Agent，异常收尾设置短退出上限。套组切换沿用前端 AbortController 和 turn / suite 身份过滤，阻止旧轮次迟到的文本与后续工具执行。

正式文件 broker 由 `commands/assistant/` 拥有，取代固定测试目录实验。七种通用工具 read/write/edit/bash/grep/find/ls 与旧五种文本工具共享每任务 64 次调用、每循环 66 次模型请求。通用读取上限 4 MiB，写入/替换参数 256 KiB，正文预览 48 KiB、序列化工具结果 64 KiB；结果协议帧另预留 1 KiB envelope。旧文本接口保留 24 KiB 限制；搜索另有限制遍历和累计读取预算。相对路径进入该桌宠持久空间，外部路径按本轮任务与私有数据边界检查。旧 update 需要读取 hash；新 write/edit 在原生执行时固定原件并保留备份。bash 由异步 native 执行，遵循取消、只读与系统执行边界，失败命令输出和退出码作为失败工具结果回到模型。空间、文件、取消和私人记录边界见 [助理文件工作架构](./companion-assistant-workspace.done.md)。桌宠建议仍有独立一次调用预算，未知字段与非法动作值 fail closed。

`bash` 保留统一工具名：macOS 执行受 Seatbelt 约束的 Bash，Windows 执行当前用户 Windows PowerShell 5.1，模型提示与 schema 明确语法差异。Windows 终端不提供 OS 文件系统隔离；只读任务直接拒绝终端并使用结构化读取工具。固定引导程序在 Job Object 绑定成功前不接收用户脚本；正常结束、超时、取消及 future 丢弃回收 Job 内后代。服务、WMI、计划任务等外部委托不在该后代监管范围，模型契约禁止启动。具体边界见上述助理架构。

`web_search` 通过独立工具结果契约接入同一工作循环，native 从固定 Exa 匿名 MCP 入口获取公共检索结果。无需搜索 Key，模型凭据不发送给 Exa。只有具备当前桌宠 task 的助理请求启用，标题请求关闭；每次网络 25 秒、256 KiB HTTP 预算，摘录 24 KiB，输出 64 KiB。接收方、来源、取消与记录契约见 [助理公共网页搜索](./companion-assistant-workspace.done.md#公共网页搜索)。聊天协议 v14 的 native、worker 与 manifest 必须一起升级；应用工具与 inbox 契约见 [应用工具与桌宠包导入](./companion-assistant-workspace.done.md#应用工具与桌宠包导入)。

两个聊天入口在拥有可用的原生助理任务时设置 `dailyTools`，声明 `web_fetch`、`exec_start`、`write_stdin`、`image_import`、`image_crop`。工具参数、回执和预算在 worker、JSONL 运输层及原生执行边界校验。五项共用 64 次工作调用总额，网页读取和网络图片导入各限 8 次。标题和连接测试使用无工具路线。配套 catalog 与 operation 仍使用各自的 v7 协议。前台命令 RPC 的运行回执只表明该轮交互成功，任务结束事件在 process session 回收之后发送。工具终态及权限事实见 [助理工作空间架构](./companion-assistant-workspace.done.md#日常工具)。

应用工具集当前共二十六个（应用工具契约为 v19，宿主↔聊天 worker 传输协议为 v14，保留 `imageTools`/`imageAnalysis` 能力位和有界 image 通道，两端版本钉死）：ZP-2026-0081 在原有十个之上加入 `skills_list` / `skills_set_external_discovery` 与 `pet_hatch_start` / `pet_hatch_status` / `pet_hatch_cancel` / `pet_hatch_prepare_install`，ZP-2026-0110 再加入只读 `skills_load`，随后增加只读 `skills_read_reference` 让 Agent 根据自然语言意图读取入口及其有界 reference，ZP-2026-0158 加入只读 `authoring_check` 就绪检查（六阶段 readiness 由 `contracts/authoring-readiness.v4.json` 冻结——v4 起核验固定版本与哈希的 `zpet-v2-assembler`，v3 起 `runtime-managed-python` 的 `ready` 由已交付运行时与版本事实支持，v2 起 image-input 路由感知）、按工具种类和任务范围执行的 `skill_run` 受管脚本（私有 Node 经 Pi 同源解析、受管 Python 经 `resources/authoring/python` 构建清单解析，均为绝对路径执行）与只读 `suite_package_status` 安装终态查询、`authoring_attach_image` 附件→作者 workspace 交接（storageRef 锚定 attachmentId、≤8 MiB、原子写 `authoring/inputs/`、sha256/bytes/mediaType 身份、幂等与冲突拒绝，`skill_run.inputs` 消费同一目录）；ZP-2026-0130 加入 `memory` read/add/patch/remove，读写按操作受只读约束，写入当前 suite 私人 MEMORY.md，使用 revision/CAS 且免通用确认卡；用户以自然语言提出需求后，模型依据 Skill 元数据按需选择入口并使用相关工具，不提供消息内 Skill token 调用语法。它们复用同一 `appTools` 协议能力位、每任务共享调用预算与严格 per-tool 结果 schema；worker 侧契约仍在 `ops/pi/app-tools.mjs` 单点维护，与 native broker、宿主执行器三层镜像。ZP-2026-0183 将唯一目标桌宠切换与明确指令的 Skill 外部源设置改为直接执行；ZP-2026-0196 移除全部工具审批，用户明确范围内的生成计划与内置或其他脚本调用直接执行，付费生成或脚本范围不清楚时由普通对话澄清，不产生待审批的宿主请求。内置制作 Skill 的 `scripts/assemble.py` 使用 `skill_run` 快照校验：受管 Python / Node 与固定作者组件 ready 后才接入组件，输出通过 canonical parser 后，用户已要求安装时可用导出包路径直接调用 `suite_package_install({path})`。带原生生成计划的 `pet_hatch_start` 经 native 一次性请求身份与计划校验后执行；原有请求上限、服务与凭据接收方绑定、参考图和脚本输入快照校验仍执行。同一任务的 `pet_hatch_retry` 沿用既有请求 / 重试上限，`resume-submission` 只查询或下载已提交任务，不增加生成请求。结果只回 opaque taskId；`pet_hatch_status` / `pet_hatch_cancel` / `pet_hatch_prepare_install` 为 Rust 本地执行的低敏投影。边界细节见 [助理工作空间架构](./companion-assistant-workspace.done.md#agent-skill-注册表-zp-2026-0081)。

## 开发日志与错误归属

2026-10-20 的 operation 诊断、Go / DeepSeek 固定预算 probe、显式 compatible Responses 实网切片和新版 macOS 工件证据见 [切片验收报告](../../material/reports/pi-responses-slice-acceptance-2026-10-20.md)。同日后续 [WebView 验收报告](../../material/reports/pi-responses-webview-acceptance-2026-10-20.md)补齐 macOS 生产设置保存 → probe → 聊天 → 自动标题及冷启动历史，覆盖真实表情反馈、取消、503 失败和五次请求各一次。该全链路使用真实 SDK / native 与 loopback fixture，Windows、官方账号和默认推广仍是独立门禁；其中 Windows x64 已于 2026-10-21 补验通过（同一 runner 的 win32/x64 分支，见 [Windows WebView 验收报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)）。

2026-10-21 的 Anthropic / Gemini 文本切片以构建产物 worker + 私有 Node 在 macOS 完成用户授权的真实有预算实测（OpenCode Go 原生协议端点，A/G 各 probe 16 / 聊天 128 / 标题 128），证据与边界见 [P3 A/G 切片报告](../../material/reports/pi-anthropic-gemini-slice-acceptance-2026-10-20.md)；官方 Anthropic / Google 账号端点与 Windows x64 未实测。生产 worker 依赖清单因此扩至 36 个分发包（新增 `@anthropic-ai/sdk`、`@google/genai` 及传递树），资源目录约 12.85 MB。

2026-12-06 完成 Pi 会话内核路线的默认切换与双平台验收：macOS Apple Silicon 与 Windows x64 的桌面聊天只走宿主轮次，窗口执行路径的写历史 IPC 与窗口间协调退役，宿主轮次每次尝试写入聊天诊断。双平台隔离 WebView 验收、候选安装包核对、真实 provider（DeepSeek `deepseek-flash`）、新旧路径性能对照与升级 / 回退演练见 [ZP-2026-0195.7 验收报告](../../material/reports/pi-hosted-chat-rollout-acceptance-2026-12-06.md)。

2026-10-22 完成默认切换与退役：openai 家族图片与 openai-compatible 单模型 A/G 覆盖显式迁到 Pi（[图片切片报告](../../material/reports/pi-anthropic-gemini-image-slice-acceptance-2026-10-22.md)），随后全局默认路由到 Pi 并删除 genai / 四种手写 native wire adapter / WebView AI SDK 执行器及其依赖；`ZPET_AI_BACKEND` 与 `backend` 回滚开关同步删除。Windows x64 新版安装包实测、真实 provider 回执（openai 家族图片与单模型 A/G 覆盖路线）与官方 Anthropic / Google 账号端点登记为后续补验项，回滚方式为回退整个已验收应用版本。

2026-10-21 在 release CI 验收包（`com.qzq.zpet.ci`）内完成**已安装应用**的真实 provider 验收：生产设置面板与生产聊天窗口对真实 OpenCode Go 订阅端点发出一次 16-token probe、一次聊天与一次自动标题，全部唯一 `completed`，回复与标题落库并可见，唯一聊天开始、无自动重试。release 构建按边界禁止正文采集，因此该验收的证据由应用内断言、低敏原生请求生命周期与连接 probe 摘要组成，wire 级明细仍由独立 worker harness 回执承接。`pi-live-*` 动作在 release 下需要 `ZPET_PI_LIVE_ACCEPTANCE=1` 与 CI 验收身份同时成立，正式发行身份仍拒绝；证据与边界见 [Windows x64 live 验收报告](../../material/reports/pi-windows-x64-live-chat-acceptance-2026-10-21.md)。同一入口在 macOS Apple Silicon 也支持 `--exe <app>/Contents/MacOS/…` 直接验收已构建 `.app`；2026-10-21 macOS 侧补齐退役后证据（WebView 全链路重跑、随包 app 自检、CI 身份 release 包内真实 probe / 聊天 / 自动标题、退役放开的 A/G 单模型图片覆盖路线），随包 Pi 资源在 macOS 解析为 `Contents/Resources/pi`，并新增运行前后真实用户数据目录快照断言，见 [macOS 退役后补验收报告](../../material/reports/pi-macos-post-retirement-acceptance-2026-10-21.md)。

debug 默认保存原生流式请求及连接测试 / auth-status 的独立请求日志；Pi operation 的 requestId 与 worker 协议身份一致。`ZPET_CHAT_DIAGNOSTICS=off`、`0`、`false` 关闭正文采集，release 不允许开启。宿主捕获启动 / 握手 / 协议 / 执行错误，并将 requestId、causeCode、failureStage 返回低敏 native summary；前端不认识的新内部 code 映射为 `unknown`，仍保留原因及 worker 阶段。

worker 的 `provider.request` 记录 fetch 边界的实际 SDK 请求，`provider.response` 记录 HTTP 状态与耗时，`provider.response.error_body` 提供有字节上限的错误预览。错误兜底也会输出受限 worker 异常；stdout 不混入诊断。stderr 在原生日志中以 `stage: "worker-diagnostic"` 保存，worker 阶段位于 data.stage。日志采集有独立的事件 / 总量限额和截断标记，异常不能改变业务协议或聊天结果。

operation 另外记录 `operation-start` / `operation-end`、worker ready / exit 与 `request-end`；worker `operation.request` / completed / exception 表达单请求生命周期。`agent.reasoning`、`agent.message_end` 和 Responses `provider.terminal` 记录请求的 reasoning 选择、实际终态及是否有可见文本，便于区分固定预算耗尽与 HTTP / 协议失败。SDK console 输出同样经过 stderr 脱敏边界，包含取消后的收尾阶段。

凭据、Authorization 和敏感字段先由 worker 脱敏，再通过 native 日志的统一详细清洗；请求、回复与工具上下文仍属于私人数据。普通低敏 SQLite 和报告只收阶段 / 状态摘要。用 `npm run ops:chat-diagnostics -- --latest` 找到失败编号，再按 `--request <requestId> --details` 查看；文件路径、保留期及各后端覆盖边界见 [本机诊断架构](../local-diagnostics.done.md)。Pi 标题虽向调用者返回一次性文本，底层仍收集同一 worker stream，本轮 Responses 标题的实际请求与终态进入独立详细日志；不能据此推断其他非流式后端同样具备覆盖。

## 代码地图

- `src-tauri/src/commands/ai/pi_runtime.rs`：本机配置、Node 探测和打包资源校验。
- `src-tauri/src/commands/ai/pi_transport.rs` 保留宿主调用入口、路由和请求组装。`pi_transport/operations.rs` 管理目录、认证状态、探测和会话分支等一次性操作。
- `pi_transport/protocol.rs` 校验流帧、预算和会话提交。`pi_transport/tool_protocol.rs` 校验工具结果及随帧图像。`pi_transport/stream.rs` 管理流式子进程的握手、读写和退出。
- `src-tauri/src/commands/ai.rs` 的 `ai_get_model_catalog`：公共目录查询命令；`src/ai/ai-tauri-model-catalog-runner.ts`：WebView 侧无密钥目录 runner。
- `src-tauri/src/commands/ai.rs` 的 `ai_get_auth_status` 和 `pi_transport/operations.rs` 承接 auth-status/probe 宿主入口。`ops/pi/operation-worker.mjs`、`auth-status-worker.mjs`、`probe-worker.mjs` 是 protocol 7 工件。
- `src-tauri/src/commands/ai/streaming/pi.rs`：Channel、取消与原生 TaskGuard 工具桥。
- `ops/pi/agent.mjs` 装配 SDK 轮次，`worker-input.mjs` 管理双向输入，`worker-runtime.mjs` 管理 worker 生命周期。
- `ops/pi/context-budget.mjs` 计算输出预留、中文和历史投影估算、压缩触发与原文保留量。会话 worker 按这些预算执行 Pi 原生压缩。
- `ops/pi/provider-request.mjs` 适配模型请求、流和诊断。 `ops/pi/compaction-summary.mjs` 使用独立的摘要预算、超时和降级合同。 `ops/pi/turn-events.mjs` 负责 SDK 事件转发、持久化接线和输出校验。
- `ops/pi/model-catalog-core.mjs`、`model-catalog-worker.mjs`、`model-catalog-dev.mjs`：构建快照投影、protocol 7 校验和分页目录。
- `ops/pi/diagnostics.mjs`：受限 stderr 日志、凭据脱敏、请求正文和 HTTP 错误预览。
- `src-tauri/src/commands/ai/chat_diagnostics.rs`：请求日志身份、stderr 收集和本机详细日志；`ops/read-chat-diagnostics.mjs` 提供只读查询。
- `ops/pi/build-runtime.mjs`：可复现资源、实际分发依赖和许可输出。
- `ops/pi/prepare-node-runtime.mjs`、`node-runtime.lock.json`：构建期私有 Node 准备与版本锁。
- `ops/run-pi-responses-webview-e2e.mjs`、`ops/pi-responses-webview-fixture.mjs`：macOS 与 Windows x64 WebView 隔离三进程验收与真实 SDK loopback，严格核对五次请求、取消时序、终态和诊断结构完整性。Windows 的平台差异（WebView2 的 `http://tauri.localhost` 页面 origin、Local / Roaming AppData 分工、引擎缓存作为平台产物）见 [Windows WebView 验收报告](../../material/reports/pi-windows-x64-webview-e2e-acceptance-2026-10-21.md)。
- `src/bootstrap/e2e-pi-responses-view.ts`、`e2e-pi-responses-chat.ts`：驱动生产设置 / 聊天控件并在原生窗口读取持久化结果；仅在专用 profile 和 loopback fixture 下工作。
- `ops/run-pi-live-webview-e2e.mjs`：Windows x64 已安装包内的真实 provider 验收编排（生成验收包配置、安装 / 卸载 NSIS、预置隔离凭据、核对低敏诊断与泄漏扫描）；`--emit-config` 只产出验收构建配置。
- `src/bootstrap/e2e-pi-live-view.ts`、`e2e-pi-live-chat.ts`：live 验收的生产设置面板 / 聊天窗口驱动；只接受隔离验收身份与 OpenCode Go 订阅端点，release 下还需要 `ZPET_PI_LIVE_ACCEPTANCE=1`。

分发验收与维护者人工审阅结论（2026-09-26 通过）记录在 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)。

助理 v1 的文件、权限、UI 与隔离资料验收见 [ZP-2026-0030](../../tasks/done/ZP-2026-0030-companion-assistant-v1.md)。

通用操作基线、命令权限及七工具端到端验收见 [ZP-2026-0049](../../tasks/done/ZP-2026-0049-assistant-pi-operation-baseline.md)。

Windows 实现与验收见 [ZP-2026-0061](../../tasks/done/ZP-2026-0061-windows-pi-assistant.md)：三个真实 Pi SDK / loopback / native broker 集成测试通过；WebView 默认 auto 路由经 OpenCode Go `deepseek-flash` 完成八种工具、九次操作，覆盖中文空格文件、编辑备份、PowerShell 重命名及 Exa 实际来源。任务保留本机与分发验证进度，不改变上述既有任务的审核状态。
