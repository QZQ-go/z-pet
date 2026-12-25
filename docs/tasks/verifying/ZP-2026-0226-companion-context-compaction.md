ID: ZP-2026-0226
Kind: feature
Title: 主聊天按容量整理上下文，保留近期原话与长期约定
Created: 2026-12-25
Updated: 2026-12-25
Scope: hosted-turns, pi-session, companion-memory, history
Source: 维护者确认优先复用现有 Pi 压缩、私人记忆与历史检索，控制首版开发成本
Related: ZP-2026-0225, ZP-2026-0227, ZP-2026-0222, ZP-2026-0221, ZP-2026-0220, ZP-2026-0130

# 主聊天按容量整理上下文，保留近期原话与长期约定

## 当前交接摘要

实现完成，进入验证（2026-12-25）。宿主在 `PiSessionBinding` 上用 `companion: true` 标记主聊天并经协议 v13 传给 worker；worker 为主聊天增加有效历史预算（试验值 32K token 触发、保留近期原文目标 8K token），由 `session-turn.mjs` 走既有 `prepareCompaction()` → `compact()` 写原生 `compaction` 条目，摘要经 `customInstructions` 追加陪伴重点；独立对话、固定提示、当前问题与窗口保护规则不变。回环对比、单元测试、Rust 传输与绑定测试、`npx vitest run ops/pi`（720 项）、`cargo test` 相关模块均通过，证据见「验收与证据」。

剩余项：(1) 真实模型下的摘要质量观察（两版行程、用户纠正、未定住宿、短期心情不入记忆）需要维护者授权凭据后在隔离实例进行，当前只有固定回复回环验证；(2) 与 [0225](../verifying/ZP-2026-0225-unified-chat-history.md) 的「整理后原文仍可定位」联验由 Rust 冷启动 / 展示索引测试与前端压缩提示测试覆盖，WebView 实机联验随 0225 剩余项进行；(3) 32K / 8K 为试验值，若有真实使用反馈再调整，调整只改 `ops/pi/agent.mjs` 两个常量。依据见 [ADR 0018](../../KB/decisions/0018-companion-and-work-chat.md) 和 [ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md)，长期事实已回填 [Pi 执行层](../../architecture/ai/pi-execution-layer.done.md) 与[产品说明](../../product/AI桌宠聊天产品说明.md#上下文预算提示)。

## 用户体验

用户和桌宠定了两版杭州路线，又请它处理一批照片。隔几个小时说「在吗」，无需为了缩短请求清空聊天记录。说「按第二版改成两天」时，最近还在讨论的版本、限制和未定事项应能接上。细节已不在上下文时，桌宠可以查到原话再答。只有图片或旧工具结果里出现过的内容未必能从聊天历史找回，缺依据时核对当前成果或请用户补充。

从快捷输入和完整聊天发起的主聊天共用相同规则。用户无需管理预算、选择整理模型或手动归档。查看旧消息、跨午夜、闲置、重开窗口和切换话题本身均不触发摘要。独立对话继续按原有模型窗口策略压缩。

## 开发步骤

### 1. 区分主聊天并记录基线

- 宿主已按套组绑定唯一主聊天（`turn_sessions.companion_day` 非空即主聊天标记，由 0225 完成）。本任务在[宿主会话绑定](../../../src-tauri/src/commands/chat_turns.rs)中据此识别主聊天，经 [PiSessionBinding](../../../src-tauri/src/commands/ai/pi_transport.rs) 传给 [worker](../../../ops/pi/agent.mjs)；这一步尚未实施，需同步字段校验与序列化测试。归属判断集中在宿主，避免 worker 依赖日期、标题或窗口来源。
- 先用相同的合成数据记录改动前的短聊、长中文对话和大型工具结果后续问。区分系统与工具定义、当前问题、可整理历史和输出预留。前端字符预算不代表 Pi 实际发送的历史量，以回环请求和可用的模型用量记录为准。

### 2. 按容量触发已有压缩并保留近期原文

- 在 [agent.mjs](../../../ops/pi/agent.mjs) 现有窗口检查处增加主聊天历史预算。以本轮用户消息已写入、第一次模型调用前为检查点。计算较早摘要、历轮消息和工具结果等有效历史的估算量，固定提示、工具定义和当前问题单独核算。沿用现有中文估算修正、必要输入检查、输出预留与安全余量。
- **实验起点**为有效历史约 32K token 触发，保留近期原文目标约 8K token，另计摘要。两者是内部试验值，按回环结果调整，记录最后选值和依据。小窗口仍须提前满足原有窗口保护。保留量受合法切点、当前问题和实际可用空间约束，不能将 8K 当成整次请求上限。
- 达到历史预算或逼近模型窗口时，都由 [session-turn.mjs](../../../ops/pi/session-turn.mjs) 调用 `prepareCompaction()` 计算边界，复用 [agent.mjs](../../../ops/pi/agent.mjs) 的 `compact()` 摘要回调，写入原生 `compaction` 条目。一次整理最多写一个条目。仅整理连续的较早历史，保留当前问题和近期原文。工具调用与结果保持配对，保留分轮和前次摘要的语义。没有可压缩前缀时跳过，必要内容本身超限仍显式拒绝。
- 沿用 [0222](../done/ZP-2026-0222-pi-native-compaction-model-summary.md) 的当前模型与连接、有限摘录兜底、停止和恢复规则。摘要可能需要一或两次请求。保留 [0220](../done/ZP-2026-0220-chat-context-and-session-followup.md) 的一次性压缩提示，仅在确实写入后显示。不删除聊天原文、附件或旧的可检索消息。

### 3. 让摘要适合陪伴，长期记忆由正常对话维护

通过 Pi `compact()` 的 `customInstructions` 追加主聊天摘要重点，覆盖首次、增量和切在轮次中间的摘要。建议用以下内容作为语义基线。

> 保留尚未结束的话题、用户最新的决定和纠正、明确限制、双方约定以及未兑现的承诺。简短记录最近的情绪和交流语气，保留必要的原话。已结束的事情只留结论和可核对的成果位置，省略重复过程。区分用户说过的话、桌宠的建议和未确认的猜测。普通闲聊无需列成待办。

复核[正常工具提示](../../../ops/pi/app-tools.mjs)和小窗口精简提示。沿用现有 `memory` 工具与[私人记忆规则](../../architecture/ai/ai-pet-persona.done.md#私人长期记忆zp-2026-0130)，在用户明确给出稳定偏好、长期约定或共同事实时自然维护。有变更时修正旧条目，避免重复。临时心情、任务流水、模型猜测、工具输出和检索片段本身均不能成为长期事实。保持本宠隔离、只读限制、容量与版本检查，成功后才能说已保存。摘要请求不带工具，不写 `MEMORY.md`。

旧事沿用[按需查阅聊天历史](../../architecture/ai/chat-persistence-boundary.done.md#只读历史查询)。不自动检索全库，不把旧指令当成新授权。检索不可用或结果不足时，不能凭摘要编造细节。

## 验收与证据

| 场景 | 可核对的结果 |
| --- | --- |
| 短对话、很大的固定提示、无可压缩前缀 | 未触发原窗口保护时无摘要请求。必要输入超限按既有规则拒绝，不截断当前问题。 |
| 同样的历史分别在主聊天和独立对话重放 | 大模型窗口仍有余量时，只有主聊天在达到试验预算时提前压缩。独立对话原窗口保护仍生效。快捷和完整入口的主聊天结果一致。 |
| 长中文、旧轮带大段工具结果、连续两次整理 | 查实际请求，旧全文由摘要替代，最新问题只出现一次，近期原话保留。下次短问候不因上次整理反复触发。第二次整理能接续前次摘要，工具消息有效。 |
| 两版行程、用户纠正、尚未决定的住宿、短期心情 | 用可控摘要核对提示与下一轮输入，检查选定版本、有效限制和未决事项。证据中区分固定回复验证与真实模型质量观察。临时心情不写入长期记忆。 |
| 稳定偏好与原话回查 | 验证已有记忆工具的写入、更新、下轮读回和只读拒绝。整理后原消息仍可按日期或关键词定位，本宠按需查阅，其他桌宠不可见。 |
| 摘要失败、取消、编辑重试和重启 | 失败按原规则使用有界摘录。取消摘要不写条目。重开、回退与已有独立对话分支仍能恢复正确有效历史，不重放工具，不重复提示。 |

对比相同脚本在修改前后的整段请求次数、输入和输出用量、可用缓存统计、压缩轮和后续普通轮的响应等待。把摘要和检索后的再次推理都计入，避免重复计数。缺失用量标为未知，回环字节数只用于体积对照。若普通轮仍反复携带旧大段内容或连续触发无效摘要，先调整触发与保留量再验收。

重点入口为 [Pi 打包回环](../../../ops/pi/build-runtime.test.mjs)、[估算与模型请求](../../../ops/pi/agent.test.mjs)、[Rust 传输](../../../src-tauri/src/commands/ai/pi_transport/tests.rs)、[记忆测试](../../../src-tauri/src/commands/assistant/memory/tests.rs)和[宿主聊天窗口](../../../src/chat/pet-chat-hosted-turns.test.ts)。使用隔离 profile 与合成数据，按改动运行受影响的 Rust 测试、`npx vitest run ops/pi`、聊天回归和仓库提交门禁。收尾同步产品、[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)及相关记忆和历史规范。

## 控制范围与回退

不新增专用摘要模型、定时任务、自动话题分块、单独的工具结果清理流程、向量库或记忆文件体系。[0227](../deferred/ZP-2026-0227-agent-compact-context.md) 单独保留 Agent 主动建议整理的想法。若提前压缩损害续聊或增加无效开销，撤回主聊天提前触发与追加提示，继续读取已有 Pi 条目，保留原窗口保护和历史。无需改写旧会话。

## 实施与取舍（2026-12-25）

- **主聊天身份只在宿主判定。** `chat_turns.rs::session_binding` 以 `turn.companion_day.is_some()` 设置 `PiSessionBinding.companion`；`wire()` 只在为真时输出 `session.companion: true`，独立对话不带该键。worker 的 `validSession` 把 `companion` 加入会话键集，只接受缺省或 `true`，其余值按 `invalid-request` 拒绝。两端协议版本同步升到 v13（`ops/pi/protocol-versions.mjs`、`ops/ai-release-runtime.mjs`、`pi_transport.rs::WORKER_PROTOCOL_VERSION`、manifest 与 README）。
- **触发点与核算。** 检查仍在 `agent.mjs` 的 `transformContext`：当前用户条目已写入、首次模型调用前。整次估算 `estimated` 继续用中文修正估算；`requiredTokens`（system、工具声明、当前问题）单独核算；`historyTokens = estimated − requiredTokens`。`windowTrigger`（`estimated ≥ contextWindow − 输出预算 − 安全余量`）与 `companionTrigger`（主聊天且 `historyTokens ≥ 32,000`）任一成立即整理一次；小窗口下窗口阈值先到，保留量与诊断沿用窗口路径。必要内容超限的既有检查不变。
- **保留量。** 窗口路径沿用 `min(窗口/4, 剩余空间) × 0.75`；主聊天路径取 `min(8,000, 窗口路径值)`，再经 `resolveCompactionKeepRecentTokens` 的中文膨胀换算成 Pi 切点估算单位。实际保留量受切点粒度约束：回放中 8K 目标对应 9.3K–11.3K 字符原文（约 9.5K–11.4K token），不会把 8K 当成整次请求上限。
- **一次整理一个条目、无可压缩前缀跳过。** `session-turn.mjs::compactIfNeeded` 新增接收 `customInstructions` 并传给摘要回调；`prepareCompaction()` 无前缀时记低敏诊断 `compaction.skipped { reason: no-compressible-prefix }` 后按原请求继续。切点落在工具结果之后时调用与结果一起被摘要，落在带工具调用的助手消息之前时一起保留，回放与矩阵均未出现未配对工具消息。
- **陪伴摘要。** `COMPANION_SUMMARY_INSTRUCTIONS` 以任务建议文本为语义基线，开头加一句「这是用户与桌宠的长期主聊天，不是一次性任务」，经 Pi `compact()` 第五个参数 `customInstructions` 进入首次、增量与分轮前缀三种摘要请求，Pi 自己的 summarization system prompt、格式模板、无工具、8,192 输出上限、60 秒超时与确定性兜底全部不变。
- **记忆提示复核。** `APP_CAPABILITY` 的记忆句在「tool output」之后加入「conversation summaries」，明确压缩摘要本身不能成为长期事实；`COMPACT_APP_CAPABILITY` 的「Private memory stores durable user facts only」已覆盖小窗口，不改。摘要请求不带工具，不写 `MEMORY.md`。
- **诊断新增字段。** `agent.compaction` 增加 `trigger`（`window` | `companion-budget`）、`estimatedTokens`、`requiredTokens`、`keepRecentTokens`，主聊天另有 `historyTokens`；均为数值，不含正文。
- **测量脚本。** `ops/pi/measure-companion-compaction.mjs` 用打包后的 session worker 回放同一组合成会话（`--modes independent,companion`），固定回复夹具记录每次 provider 请求的种类、字节、原文 CANARY 与配对情况；改动前后使用同一脚本。

## 验收与证据

### 回放对比（2026-12-25，默认 128,128 窗口，Node 25.9.0，本机回环）

改动前后运行 `node ops/pi/measure-companion-compaction.mjs --modes independent[,companion]`。改动前 worker 拒绝 `companion` 键，因此改动前只有独立对话一行；改动后的独立对话与改动前逐项相同，证明独立对话策略未变。夹具对普通轮不回报 usage，输入 / 输出用量与缓存统计标为未知；摘要请求夹具固定回报 1234 / 56；字节数只用于体积对照。合成数据：每轮中文用户 1,130 字符 + 桌宠 2,930 字符（≈ 4K token），工具结果 25K 字符。

| 场景 | 改动前（= 改动后独立对话） | 改动后主聊天 |
| --- | --- | --- |
| A 短对话 | 1 请求，0 摘要，主请求 146 B | 相同 |
| B 很大的固定提示（system ≈ 84 KB，历史为空） | 1 请求，0 摘要，84,177 B | 相同：固定提示单独核算，不计入历史预算 |
| C 无可压缩前缀（单条 36K 字符用户历史 ≈ 36K token） | 1 请求，0 摘要，109,390 B | 相同；诊断记 `historyTokens ≥ 32K` 后 `compaction.skipped`，无摘要请求 |
| D 长中文对话（历史 ≈ 38.9K token，原文 40.6K 字符） | 1 请求，0 摘要，122,258 B，携带全部 20 条原文 | 3 请求（2 次摘要 + 1 次回复），1 条目，`trigger=companion-budget`，主请求 33,660 B，保留最近 2.5 轮原文（A7–A9、U8–U9，11.3K 字符），EARLY 原文不再出现，当前问题只出现一次 |
| E 整理后的短问候 | 1 请求，122,357 B | 1 请求，0 摘要，33,759 B：不因上次整理反复触发 |
| F1–F6 再积累 6 轮（每轮 ≈ 5K token） | 每轮 1 请求，136–205 KB | F1–F5 每轮 1 请求（48–103 KB）；F6 开始时 `historyTokens=32,641` 触发第二次整理：3 请求，第 2 条目，首次摘要请求含 `<previous-summary>`（update），主请求 27,869 B |
| G 大段工具结果后的追问（历史 ≈ 34.6K token） | 1 请求，120,742 B，含工具原文 | 3 请求，1 条目，主请求 10,194 B：工具调用与结果一起被摘要，保留尾部与原文件均无未配对工具消息 |

选值依据：32K 触发让 D / F6 / G 三类历史在窗口仍有一倍以上余量时整理，主请求体积从 120–205 KB 降到 10–34 KB，之后连续 5 个普通轮不再触发；独立对话在同一脚本下积累到 68K 字符（≈ 70K token）仍未触发窗口保护。8K 保留目标在两种消息粒度下实际保留 9.3K–11.3K 字符原文，没有出现整次请求被 8K 限制的情况。两个值保留为试验值，常量与依据集中在 `ops/pi/agent.mjs`。

### 自动化验证

- `ops/pi/agent.test.mjs`（141 项通过）新增「main-chat compaction trigger」四项：绑定校验只接受缺省或 `true`；主聊天在约 42K 有效历史时以 `keepRecentTokens=2,000`（纯中文换算）与陪伴重点调用 `compactIfNeeded`，诊断 `trigger=companion-budget`、`historyTokens = estimated − required`；独立对话、短主聊天与 84 KB 固定提示均不触发；24K 小窗口下 `trigger=window` 先到但仍带陪伴重点，独立对话同窗口不带。
- `ops/pi/build-runtime.test.mjs`（22 项通过）新增回环矩阵「compacts a main chat by history budget…」：同一历史分别以主聊天与独立对话重放，只有主聊天在预算处写一个条目，每次摘要请求为 Pi 自带 system prompt、无工具、无 persona、带陪伴重点；主请求保留最近原文与当前问题一次，不含早期原文与工具原文，保留尾部工具配对有效；整理后短问候只有一次请求且问题不重复；带前次摘要的会话第二次整理走 `<previous-summary>` 更新。原有窗口触发、失败兜底、取消与分支矩阵不变。
- Rust：`pi_transport::tests::session_binding_marks_only_the_main_chat_for_capacity_based_compaction`（`companion: true` 序列化为 `session.companion == true` 且 `version == 13`，`false` 时键缺省）、`chat_turns::tests::companion::session_binding_marks_only_the_main_chat_for_companion_compaction`（主聊天尝试 `companion == true`、独立对话 `false`，其余绑定字段不变）。`cargo test --lib` 的 `pi_transport` 48 项、`chat_turns` 49 项、`commands::ai::` 138 项、`commands::assistant::` 235 项通过（含真实 worker 握手与记忆模块测试）；运行前需 `npm run build:pi` 重建 v13 资源目录。
- `npx vitest run ops/pi` 24 个文件 720 项通过。前端 `pet-chat-hosted-turns.test.ts` 的压缩提示与 `contextBudget: summarized` 投影无需改动，随 `npm test` 回归。

### 未覆盖项

- 真实模型的摘要质量（两版行程中选定版本、有效限制、未定住宿、临时心情不入记忆）只有可控摘要的固定回复验证，需要维护者授权的凭据在隔离实例观察，证据中应区分固定回复验证与真实模型观察。
- 与 0225 的联验「整理后原文仍可按日期或关键词定位、本宠可查、他宠不可见」由 0225 的历史搜索测试与 0221 的冷启动 / 索引测试覆盖（整理条目不改 chat SQLite 与 Pi JSONL 原文），未在本任务重跑 WebView 实机。
