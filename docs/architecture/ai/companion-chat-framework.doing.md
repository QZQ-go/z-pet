# 自有桌宠聊天框架

> 状态：doing（最小轮次边界已接入；完整 Chat Runtime 建设中）
> 维护人：qzq
> 最后更新：2026-10-11（本轮上下文预算反馈；保留 ZP-2026-0018 上下文与 native / Pi 验收边界）

## 方向与事实源

z-pet 拥有聊天产品框架，底层执行组件可以复用或替换。方向见 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md)，代码基线、调研映射和分阶段验收见 [ZP-2026-0018](../../tasks/doing/ZP-2026-0018-companion-chat-foundation.md)。

Agent 产品与架构的一级开源对标为 OpenBitFun、OpenClaw、OpenCode，分工与证据规则见 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)。Cherry Studio、Open WebUI 只在聊天密度和设置 IA 等局部 UI 问题中作为二级参考，不用于推导本框架的轮次、工具、权限、持久化或恢复边界。

2026-09-15 已确认 [桌宠助理产品方向](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)：自动自有空间、按任务访问外部资源、需审批 / 完全开放两档，工作与陪伴共用聊天入口。v1 已接入正式自有空间、任务内授权与工作记录；2026-09-18 扩展 read/write/edit/bash/grep/find/ls 和独立终端授权，具体边界见 [助理文件工作架构](./companion-assistant-workspace.done.md)。

本文件描述正在形成的技术边界。当前调用链已包含 native Channel 增量传输、请求 registry、取消和边界预算，以及 macOS 按路由与运行环境选择的 Pi 请求进程。Agent 能力优先复用成熟执行组件，参考 OpenBitFun / OpenCode 的成熟边界；会话、人格、上下文、权限、取消和 Pet Runtime 表现仍由 z-pet 拥有，桌宠体验优先于复刻完整 Agent 产品。Pi protocol v5 会把受控工作工具转换成 provider-neutral execution lifecycle；debug-only `--pi-pet-feedback` 还允许 Pi 提交一次受控动作建议，但 presence、动作裁决和 Runtime 表现仍完全由 z-pet 拥有。文件 broker 已拥有持久任务状态与审批；中断任务不自动恢复，后台调度仍未接入。Pi 资源打包、Node 配置和能力矩阵见 [Pi 执行层](./pi-execution-layer.done.md)，集成验收由 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md) 跟踪，反馈生命周期实验 [ZP-2026-0024](../../tasks/done/ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md) 已验收归档。

2026-09-19 加入独立 `web_search`，默认 Exa 匿名 MCP，复用 native 授权、取消与工作事件；不扩大 Pi 路由矩阵。事实与限制见 [助理公共网页搜索](./companion-assistant-workspace.done.md#公共网页搜索)。

## 当前调用链

```mermaid
flowchart TD
    UI[聊天 UI / Reply Controller] --> Context[分支消息投影 + Persona Prompt]
    Context --> Bridge[CompanionAgentBridge：本轮事件归属与终态]
    Bridge --> Adapter[现有 Gateway Adapter]
    Adapter --> Gateway[AI Gateway：Route / 凭据边界 / Provider 归一化]
    Gateway --> Native[Tauri native 请求]
    Native --> Genai[rust-genai：四格式文本与图片输入]
    Native --> Pi[受支持助理路线：Pi Agent Core + Pi AI 请求进程]
    Native --> Legacy[旧 HTTP 兼容：模型保真与非流式动作工具]
    Gateway --> SDK[AI SDK fallback]
    Bridge --> Events[AiChatEvent]
    Events --> History[消息展示与 ConversationStore]
    Events --> Presence[Presence / PetActionIntent]
    Presence --> Runtime[受控 Dispatcher / Scheduler / Orchestrator / Runtime]
```

图中的 Bridge -> Events 是返回事件流。Native 路径通过 Tauri Channel 逐段返回；SDK fallback 继续使用 AI SDK 自身的流。

## 代码职责

| 模块 | 当前职责 |
| --- | --- |
| `src/chat/pet-chat-ai-message-projection.ts` | 从可见分支提取 AI 历史，排除不进入上下文的提示；仅本轮图片进入请求；对历史应用消息 / 字符预算，超限时插入只读本轮临时摘要；必要块（人格、显式 Skill guide）与当前请求整块保留，可选块（lore、Skill index）只在近期对话留有余量时整块加入，无法共存时返回显式 `over-limit` 而不是裁切正文（ZP-2026-0149.1） |
| `src/ai/pet-ai-persona.ts` | 清洗 suite persona、编译系统提示；作者提供的 persona 是描述性数据；emoji 授权白名单从 `src/ai/emoji-emotion-router.ts` 的 `EMOJI_EMOTION_REGISTRY` 派生，与扫描器同源 |
| `src/chat/pet-chat-ai-responder.ts` | 装配人格与完整消息，保持原 lifecycle / trace ID，分配每次调用的 turn ID，进入 bridge；每轮按最新用户消息对套组角色知识 Skill 做按段召回，命中片段追加到 system prompt（`suppressPersona` 不查阅，见 [Character Knowledge Skill](./character-knowledge-skill.done.md)）；Agent Skill 在发送边界捕获快照后按轮装配——可见 Skill 短描述进入路由上下文，`$skill-name` 一次性指定正文，记录 `skill-metadata` / `skill-load` 低敏 trace（见 [助理工作空间架构](./companion-assistant-workspace.done.md#agent-skill-注册表-zp-2026-0081)）；最终按固定顺序把 persona（含宿主规则）、lore、Skill index 与显式 guide 组装成独立 system 块并限制在请求预算内：显式 guide 受剩余预算约束且保持 BEGIN/END 闭合，必要块与当前请求无法共存时本轮不发送并报告 `over-limit`；通用工具诚实性叙述只在 persona 侧保留一份（ZP-2026-0149.1） |
| `src/skills/pet-skill-contract.ts`、`src/skills/pet-skill-chat-assembly.ts`、`src/skills/pet-skill-registry-client.ts` | Agent Skill 的 TS 契约、IPC 边界 sanitizer、发送边界快照客户端与按需装配（统一 metadata 预算、`$skill-name` 解析、正文边界声明）；原生 registry 事实源在 `src-tauri/src/commands/skills/`（ZP-2026-0081） |
| `src/ai/pet-knowledge-recall.ts`、`src/ai/pet-knowledge-skill.ts` | 角色知识 Skill 的 schema 校验与确定性按段召回（切片、关键词命中、预算截断、来源与不可执行声明、`knowledge-recall` 低敏 trace） |
| `src/ai/companion-agent-bridge.ts` | 进程内请求与事件 envelope；过滤身份不匹配、空 delta、重复 start；首个终态后停止，异常 / 无终态转失败 |
| `src/ai/companion-gateway-adapter.ts` | 当前唯一 adapter；将完整消息、suite、route、凭据引用和 trace 交给现有 Gateway，回传本轮事件 |
| `src/ai/ai-gateway-service.ts`、`src/ai/ai-gateway.ts` | 保留 provider / credential / route、图片 capability gate、provider stream 与 emoji 的归一化责任 |
| `src-tauri/src/commands/ai/pi_transport.rs`、`pi_runtime.rs`、`streaming/pi.rs`、`ops/pi/` | macOS / Windows 全部受支持 AI 路线的 Pi 执行层（rust-genai transport 与 streaming 适配已随 ZP-2026-0129 退役删除）；protocol v5 严格校验共享文件 / 终端 / 搜索预算与独立动作预算，把工作工具事实归一化为 execution lifecycle；动作建议只在 debug、Pi、`pet-chat` / `pet-quick-input` owner 与显式参数同时满足时开放 |
| `src-tauri/src/commands/ai/chat_diagnostics.rs`、`ops/read-chat-diagnostics.mjs` | 每次原生流式请求的关联摘要、debug 默认详细日志与只读查询；正文独立于低敏 SQLite 和普通诊断导出 |
| `src-tauri/src/commands/assistant/` | 自有空间、任务记录、审批、权限和文本工具，独立于 provider 凭据与 Pet Runtime；`history` 在真实路径解析前分流 `zpet-history:/`，只为 `pet-chat` 的受支持纯文本 Pi 任务提供当前 suite 的有界只读视图，查询由 `chat_database/history_view` 拥有 |
| `src/assistant/assistant-client.ts`、`src/chat/pet-chat-assistant-controller.ts` | 当前 suite 快照、审批、权限、成果入口；套组切换取消并过滤过期响应 |
| `src/chat/pet-chat-presence-feedback-router.ts`、`pet-chat-action-runtime-adapter.ts` | 按 round identity 和 active execution ID 归约 `working > thinking > expression > idle`；通过 trigger binding 明确 play / stop，不使用 toggle |
| `src/chat/pet-chat-feedback-presentation.ts` | 串行安排 working 与工具后 thinking 的翻面 + 700 ms 稳定画面预算，再派发表情；不阻塞文本或工具事实；取消、失败、换轮、套组切换和关闭立即释放等待并清理已展示 presence |
| `src/chat/pet-chat-reply-controller.ts` | 把事件转为 UI、持久化、presence 和标题任务效果；AbortController 守住取消与迟到事件 |
| `src/chat/companion-turn-coordinator.ts` | headless 轮次协调器（ZP-2026-0076）：套组感知活动会话解析、用户消息写入、回复启动、workRequestId 关联、标题任务与终态事件，复用 reply controller / persistence / presence router / observability 模块；普通聊天保留 UI 专属装配，快捷入口使用 headless coordinator；单活动任务冲突（本地轮、提交在途、原生工作任务探测）不排队不合并；无终态流防御性兜底 settle；`entryPoint: quick-input` 只进 `turn-submitted` 低敏 trace，不进消息 schema |
| `src/chat/pet-quick-turn-events.ts`、`src/chat/pet-desktop-reply-bubble.ts` | 快捷轮终态低敏投影（120 字摘要上限）经既有 transport 发主窗口；桌面气泡控制器按 `sessionId+messageId` 去重、Markdown 摘要清洗、45 秒过期、内存态不跨重启，只消费已落盘终态，不建第二份消息记录 |
| `src/bootstrap/quick-input-view.ts`、`src/pet-app/desktop-reply-bubble-surface.ts` | 快捷输入浮层在发送边界刷新 suite/persona/knowledge 快照，使用 Enter/Esc/按钮交互；主窗口气泡宿主接线到透明层命中测试，点击经 `openPetChatWindow({ focusTarget })` 定位到会话与消息；聊天窗口支持 `focusSessionId`/`focusMessageId` 与 `locate-message` 事件 |
| `src/chat/conversation-store.ts` | 会话、可见消息、分支、附件、标题和脱敏动作建议摘要的 typed 存储边界 |

## 最小 Contract

- `CompanionAgentTurn`：`turnId`、`conversationId`、`messageId`、`suiteId`。
- `CompanionAgentRequest`：turn、完整 `AiChatStreamMessage[]`、可选 AbortSignal 与现有 trace hook。它是进程内对象，包含函数和临时图片数据，不是可直接序列化的 IPC 协议。
- `CompanionAgentEvent`：`{ turnId, event: AiChatEvent }`。复用现有事件正文，后端私有事件只在 adapter 内转换。
- `CompanionAgentAdapter`：`backendId` 与 `streamTurn(request)`；当前 backend 为 `z-pet-gateway`。

`turnId` 表示本次调用；当前 `messageId` 仍与原 UI lifecycle 相同，通常为触发本轮的用户消息 ID。UI 另外分配 assistant 消息 ID。trace ID 保持原有用途；每次原生请求另分配随机 requestId，作为持久工作任务 ID，重试不会复用历史授权。

聊天 UI 新建会话、消息和附件分别使用 `session-<UUID>`、`message-<UUID>`、`attachment-<UUID>`，不从已加载历史推算下一个编号。历史按摘要和活动会话惰性加载，未加载消息以及其他窗口也占用数据库的全局 ID；旧记录 ID 和 parent/current-message 引用保持兼容。原生 requestId 使用符合助理校验的 `chat-<UUID>`，不复用包含冒号的 trace ID。

流式调用额外传入可选 `diagnosticContext: { traceId, conversationId, messageId }`，仅用于关联诊断，不赋予工具授权。`runner-dispatch` 在实际发出流式请求时记录 requestId；native 失败摘要带回相同编号与受限 causeCode，Gateway / bridge 重建事件时继续保留。debug 的独立 JSONL 使用该编号连接启动、校验、后端、模型调用、工作生命周期和终态，跨应用重启可由 CLI 查询。

## 事件处理规则

1. 请求标识不能为空，消费开始时固定 turn 身份；后端收到的是单独的身份对象。
2. envelope 的 turn ID、事件的 conversation ID 和有值的 message ID 必须匹配当前请求；start 的 suite ID、动作 intent 的 schema / conversation / suite 也必须匹配。
3. 丢弃空 delta 和重复 start；同样内容的两个 delta 可能是合法文本，不能按内容去重。
4. execution started / ended 必须使用固定的 conversation / message identity 和合法 execution ID；重叠工作由 active ID 集合归约，未知、重复和迟到 end 不翻转 Runtime 状态。
5. 首个 completed / failed / cancelled 是终态，此后停止读取并释放 iterator；不继续消费晚到动作。合法结构化动作优先于 emoji fallback，每轮只在 presence 释放后派发一次。
6. adapter 未分类同步抛错、异步抛错或无终态结束，统一为一次脱敏 `unknown`，保留已收到的文本。它不触发成功标题任务；有结构化 HTTP / provider 错误时继续保留具体错误类别。
7. 已完成后 iterator 清理异常不会再次产生失败。取消会发出独立 `chat-cancelled` 终态，并由 native registry 中止请求；消费者主动停止读取也会触发 AbortSignal。
8. 只重建 contract 中的事件字段，保留低敏 `diagnosticSummary`，包括 requestId、causeCode、HTTP status 与 failureStage。未知 native kind 归一为 UI 的 `unknown`，仍保留受限内部原因码和合法阶段；本地校验、worker 或 Channel 故障归属 native runner。动作建议仍须通过 dispatcher、suite trigger binding 和 runtime 裁决。

这是同进程代码之间的 typed 边界。字段挑选不等于不可信 JSON 的 schema 校验或完整脱敏；未来外部 adapter 必须自行校验 wire schema、枚举、长度、预算和授权，不可通过 TypeScript 类型断言绕过。

## 流式热路径约束

- 文本 delta 是高频瞬时投影，不是每段都必须同步持久化的独立业务事实。UI 应合并同一轮的连续 delta，只局部更新当前 assistant 消息；composer、已稳定历史和桌宠舞台不得随每个 delta 重建。
- 输入框节点、草稿、selection 和焦点必须跨流式更新保持稳定。流式回复期间无法继续输入属于正确性缺陷，不按普通动画或渲染优化处理。
- 会话持久化、诊断 trace 和工作记录与屏幕投影解耦。可以按有界批次、检查点或终态提交，但不得在每个文本 delta 上同步读取、序列化并重写完整 localStorage 事件环或完整会话快照。
- 工具 start / update / end、审批、取消和终态按语义事件保留；token 级文本更新不应放大成同频率的磁盘事务、全量 DOM 渲染或侧栏 / 导航刷新。
- 性能回归至少覆盖大量小 delta、长回复和混合工具事件，验证 composer 节点身份 / 焦点 / 草稿不变、UI 更新次数受控、持久化可恢复且磁盘写入不会随 delta 数量线性放大完整快照。

当前实现由 `pet-chat-reply-controller.ts` 将文本 delta 从全量 render 路径分离，`pet-chat-app.ts` 首段立即插入 assistant 消息、后续按 32 ms 合并并只替换该消息正文。`pet-chat-persistence-controller.ts` 按会话和消息保留最新内容，以 300 ms 为写入检查点；终态、取消、异常、无终态结束和页面退出都会触发 flush。低敏 trace 在内存环中即时可查、默认每 250 ms 合并写入 localStorage；同一轮 token 级 lifecycle 只保留首条，仍保留首次 speaking 状态切换及语义终态。

## 状态与数据所有权

- **ConversationStore**：用户可见的会话和消息事实，不保存 provider raw body、secret 或任意工具 payload。
- **Suite persona**：可分享的人格事实；后端只消费当前请求的投影。当前会话已在创建、恢复和持久化路径携带可选 suiteId；套组切换会取消活动轮次并隔离非当前套组历史。每轮投影已有消息数和字符上限；responder 创建时已固定 persona 快照，request assembly trace 记录上下文字符数；套组可选的角色知识 Skill 与 Agent Skill 同样在发送边界固定快照并按轮装配（[Character Knowledge Skill](./character-knowledge-skill.done.md)）；统一预算覆盖 system、历史、附件和临时摘要，超限历史使用不落盘的有界摘要。作者手写 `memorySummary` 保留，自动长期记忆不做。
- **Budget feedback**：[ZP-2026-0118.5](../../tasks/done/ZP-2026-0118.5-context-budget-user-feedback.md) 保持上述预算、摘要和请求内容。`assembleAiContextFromSession` / `assembleAiContextMessages` 返回 `full | summarized | trimmed`，以实际保留内容与临时摘要的身份判断，不靠 prompt 文本推断。reply controller 合并历史投影和 responder 最终装配结果，通过本地 `onContextBudget` 回调记录在用户消息 metadata；quick input 同样记录，回调受轮次 token / AbortSignal 约束。该字段不进入 provider request、lifecycle / presence 或模型消息。聊天 UI 读取最新有效用户消息的已存结果，只在受限时显示一次可展开 / 忽略提示，不按 delta 插入，也不在重开时按新 persona 重新计算。
- **当前 bridge**：只约束一次被消费的事件流；run controller 和 native registry 分别负责 WebView 取消与窗口请求资源。
- **未来 Chat Runtime**：应拥有取消、重试、suite 切换失效、运行中状态和恢复策略。
- **Gateway / Credential Boundary**：provider 协议和凭据访问；bridge 请求不新增明文 API key 字段。
- **Assistant Tool Broker**：原生空间、任务内权限与操作记录，不归 Pet Runtime 管理；私人数据不进入可分享套组。
- **跨会话历史检索**：`zpet-guide` 的 `references/chat-history.md` 指导按需加载与定位，先用 `skills_load` 读取入口，再用 `skills_read_reference` 读取历史 reference；`$chat-history` 仅作兼容回退 token，SQLite 仍是唯一事实源。每轮初始请求仍只投影当前会话；其他会话只有原生有界 `ls/read/grep` 结果进入本轮，不自动注入全部历史、不导出全文、不写 persona `memorySummary`。历史视图绑定当前 suite、任务本地日期与 revision，变更后旧定位过期；仅完整 `pet-chat` 的受支持纯文本 Pi 路线开放，quick-input、图片、普通路线、browser-only 与演示不宣称支持。逻辑路径、字符 / 次数预算、取消和只读存储细节见 [助理工作空间架构](./companion-assistant-workspace.done.md#跨会话只读历史视图-zp-2026-0115) 与 [持久化边界](./chat-persistence-boundary.done.md#只读历史查询)。
- **开发环境聊天日志**：debug 默认记录受限并脱敏的请求 / 回复 / worker 证据；`ZPET_CHAT_DIAGNOSTICS=off`、`0`、`false` 可关闭，release 无法开启正文。日志独立保存在 app local data 的 `diagnostics/chat`，通过 `npm run ops:chat-diagnostics -- --latest` 查询，按 requestId 加 `--details` 读取正文；各后端覆盖范围、保留期与缺失证据解释见 [本机诊断架构](../local-diagnostics.done.md)。浏览器 fallback 和非流式请求不在本次日志范围内。

## 当前仍需补强的能力

`rust-genai` 迁移由 [ZP-2026-0019](../../tasks/done/ZP-2026-0019-rust-genai-chat-transport.md) 跟踪并于 2026-09-26 归档。genai 支持未被 Pi 接管的四条 native 聊天格式：显式根地址的 Chat Completions（含无密钥服务，Go 使用上游 Go adapter）与 Responses、Anthropic Messages、Gemini GenerateContent，含图片输入及既有取消 / 超时 / 错误分类 / 解析内容预算。09-28 补齐 compatible Gemini 的 Rust resolver、非流式 fallback 与连接测试分派。旧 HTTP adapter 按 [ZP-2026-0080](../../tasks/done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 裁决作为迁移期兼容层暂留，保留默认关闭的非流式桌宠动作工具与 SDK 模型改写缺口；具体后缀、namespace 与 Go MiniMax 矩阵以 [Provider Integration](./ai-provider-integration.done.md#rust-genai-native-transport) 为准。隐式默认 endpoint 已于 09-26 删除（缺失根地址显式报错），legacy 静默网络等待已支持取消。请求前选择原因进入低敏诊断与 CLI 汇总。连接测试和模型发现仍是独立最小请求；后续按 Pi / SDK 能力验收逐项删除兼容切片。

1. native genai 桌面验收仍待补齐：真实 provider 首字延迟、聊天窗内停止、窗口关闭、套组切换和停止后无迟到持久化 / 表演。OpenCode Zen 四协议真网回归只证明 genai transport 的协议层流式 / 非流式可用；Pi 的真实桌面和进程取消证据见 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md) / [ZP-2026-0024](../../tasks/done/ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md)，不能相互替代。
2. execution lifecycle 只驱动表现；文件 / 笔记助理 v1 的任务状态、审批、取消和成果记录由 [companion assistant workspace](./companion-assistant-workspace.done.md) 及 [ZP-2026-0030](../../tasks/done/ZP-2026-0030-companion-assistant-v1.md) 承接。持续托付、后台调度和定时任务需要明确委托与独立任务，不在本框架待办中自动展开。
3. 动作目录、trigger binding 和 Pi debug `suggest_pet_action` 由 [ai-pet-action-intents](./ai-pet-action-intents.done.md) 与 ZP-2026-0109.x 等专项维护；通用 provider-native tool policy 继续默认关闭。本任务不把动态动作目录或 MCP / OpenClaw adapter 作为剩余实现。

## 验证边界

自动验证覆盖进程内边界、默认 responder、native registry / parser、execution reducer、working / thinking trigger、active surface 仲裁、结构化动作与取消 UI。Go 的 genai / Pi 网络切片已有独立真实调用验证；Pi 另外已通过 macOS 真实桌宠窗口的发送、流式回复、多轮历史、等待首段时停止和执行进程故障恢复验收。显式启用的受限文件实验也已验证真实 tool call、创建 / 写入、拒绝覆盖 / 越界和停止前未写入，见 [ZP-2026-0021](../../tasks/done/ZP-2026-0021-pi-file-tool-experiment.md)。0022 补齐了 Pi 真实进程的窗口 / 宿主取消、套组切换无迟到持久化、macOS 安装资源及 Node 22 / 24 自检。0024 的 D01-D18 确定性证据、真实 Pi transport 回归与真实 Tauri 成功 / 失败轮的完整 `thinking -> working -> thinking -> expression -> idle` 视觉链路均已验收归档；取消场景以确定性 D09 为事实源。上述 Pi / 助理证据不能替代 native genai transport 在真实桌面窗口中的关闭、套组切换和网络停止验收，后者仍是本任务的剩余实机范围。macOS 正式工具权限 UX 与隔离验收见 [ZP-2026-0030](../../tasks/done/ZP-2026-0030-companion-assistant-v1.md)，Windows 助理工具链已启用并经真实 WebView 验收，见 [ZP-2026-0061](../../tasks/done/ZP-2026-0061-windows-pi-assistant.md)；公开发行前的许可审阅已于 2026-09-26 通过（[ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)），这些证据不代表模型回复质量已验收。

快捷输入入口（quick input / 桌面回复气泡）已于 2026-09-26 由用户在真实 Tauri 运行态完成场景验收：快捷键唤起、提交后桌宠桌面 presence 工作、气泡展示与点击定位详情确认可用；Windows WebView2 透明表现与输入法环境留待该平台日常使用确认。任务证据与遗留边界见 [ZP-2026-0076](../../tasks/done/ZP-2026-0076-quick-companion-input-mvp.md)。
