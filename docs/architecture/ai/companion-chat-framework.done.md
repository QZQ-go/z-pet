# 自有桌宠聊天框架

> 状态：done（自有轮次、上下文与表现边界已落地；受支持桌面路线统一由 Pi 执行）
> 维护人：qzq
> 最后更新：2026-12-03（ZP-2026-0193 完成：独立会话执行 owner、活动会话删除、侧栏状态投影与桌面 Presence 聚合；ZP-2026-0194：完整聊天收起后的回复气泡）

## 方向与事实源

z-pet 拥有聊天产品框架，底层执行组件可以复用或替换。方向见 [ADR 0001](../../KB/decisions/0001-own-companion-chat-framework.md)，代码基线、调研映射和分阶段验收见 [ZP-2026-0018](../../tasks/done/ZP-2026-0018-companion-chat-foundation.md)。

Agent 产品与架构的一级开源对标为 OpenBitFun、OpenClaw、OpenCode，分工与证据规则见 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)。Cherry Studio、Open WebUI 只在聊天密度和设置 IA 等局部 UI 问题中作为二级参考，不用于推导本框架的轮次、工具、权限、持久化或恢复边界。

2026-09-15 已确认 [桌宠助理产品方向](../../product/桌宠助理产品说明.md) 与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)：自动自有空间、按任务访问外部资源，工作与陪伴共用聊天入口。完整聊天与快捷输入直接使用当前路线支持的同一组日常工具（ZP-2026-0198），付费计划及外部脚本范围不清楚时通过普通对话询问，具体边界见 [助理文件工作架构](./companion-assistant-workspace.done.md)。

本文件描述已落地的聊天框架边界。当前调用链通过 Tauri Channel 返回增量事件，native registry 拥有请求取消与资源清理；macOS Apple Silicon / Windows x64 全部受支持 AI 路线由随包 Pi worker 执行。Agent 能力复用 Pi AI / Agent Core，z-pet 拥有会话、人格、上下文、权限、取消和 Pet Runtime 表现。聊天 worker protocol v9 将受控工具事实转换为 provider-neutral execution lifecycle；debug-only 动作建议只提供受控输入，presence、动作裁决和 Runtime 表现仍由 z-pet 拥有。[ZP-2026-0193](../../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 已落地独立会话执行生命周期：`src/chat/pet-chat-execution-owner.ts` 持有会话列表、活动轮次、流式持久化、未读/终态标记、Presence router/presentation 与助理轮询，视图卸载或 bootstrap 重建通过 `dispose({ preserveExecution: true })` 仅分离视图而不取消活动轮次；活动会话删除先确认原生任务与流停止并支持失败重试；侧栏与 `rail-stage` 聊天记录 Tab 投影运行中、失败、完成未读与已中断状态且后台完成不抢焦点；桌面 `chat-action-bridge` 按 `working > thinking` 优先级聚合多会话 Presence lease；套组切换由 preferences operation 与 native gate 协作完成，详见[会话执行生命周期架构](./conversation-execution-lifecycle.done.md)与[助理工作空间架构](./companion-assistant-workspace.done.md)。Pi 资源、Node 与能力矩阵见 [Pi 执行层](./pi-execution-layer.done.md)，早期取消与表现验收见 [0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md) / [0024](../../tasks/done/ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md)，唯一执行层及跨平台补验见 [0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md)。

2026-09-19 加入独立 `web_search`，默认 Exa 匿名 MCP，复用 native 任务、取消与工作事件；不扩大 Pi 路由矩阵。事实与限制见 [助理公共网页搜索](./companion-assistant-workspace.done.md#公共网页搜索)。

## 当前调用链

```mermaid
flowchart TD
    UI[聊天 UI / Reply Controller] --> Context[分支消息投影 + Persona Prompt]
    Context --> Bridge[CompanionAgentBridge：本轮事件归属与终态]
    Bridge --> Adapter[现有 Gateway Adapter]
    Adapter --> Gateway[AI Gateway：Route / 凭据边界 / Provider 归一化]
    Gateway --> Native[Tauri native 请求]
    Native --> Pi[Pi Agent Core + Pi AI：受支持文本与图片请求]
    Native --> Unavailable[不支持的平台或路线：显式失败]
    Bridge --> Events[AiChatEvent]
    Events --> History[消息展示与 ConversationStore]
    Events --> Presence[Presence / PetActionIntent]
    Presence --> Runtime[受控 Dispatcher / Scheduler / Orchestrator / Runtime]
```

图中的 Bridge -> Events 是返回事件流，Native 路径通过 Tauri Channel 逐段返回。genai、旧 native HTTP/SSE 与 WebView AI SDK 执行器已删除；不支持的路线不会静默回退或重放到第二个后端。

## 代码职责

| 模块 | 当前职责 |
| --- | --- |
| `src/chat/pet-chat-ai-message-projection.ts` | 从可见分支提取 AI 历史，排除不进入上下文的提示；仅本轮图片进入请求；对历史应用消息 / 字符预算，超限时插入只读本轮临时摘要；必要块（人格、当前请求）整块保留，可选块（lore、Skill index）只在近期对话留有余量时整块加入，无法共存时返回显式 `over-limit` 而不是裁切正文（ZP-2026-0149.1） |
| `src/ai/pet-ai-persona.ts` | 清洗 suite persona、编译系统提示；作者提供的 persona 是描述性数据；emoji 授权白名单从 `src/ai/emoji-emotion-router.ts` 的 `EMOJI_EMOTION_REGISTRY` 派生，与扫描器同源 |
| `src/chat/pet-chat-ai-responder.ts` | 装配人格与完整消息，保持原 lifecycle / trace ID，分配每次调用的 turn ID，进入 bridge；每轮按最新用户消息对套组角色知识 Skill 做按段召回，命中片段追加到 system prompt（`suppressPersona` 不查阅，见 [Character Knowledge Skill](./character-knowledge-skill.done.md)）；Agent Skill 在发送边界捕获快照后按轮装配——可见 Skill 短描述进入路由上下文，模型按自然语言意图通过只读工具加载相关正文，记录 `skill-metadata` / `skill-load` 低敏 trace（见 [助理工作空间架构](./companion-assistant-workspace.done.md#agent-skill-注册表-zp-2026-0081)）；最终按固定顺序把 persona（含宿主规则）、lore 与 Skill index 组装成独立 system 块并限制在请求预算内；必要块与当前请求无法共存时本轮不发送并报告 `over-limit`；通用工具诚实性叙述只在 persona 侧保留一份（ZP-2026-0149.1） |
| `src/skills/pet-skill-contract.ts`、`src/skills/pet-skill-chat-assembly.ts`、`src/skills/pet-skill-registry-client.ts` | Agent Skill 的 TS 契约、IPC 边界 sanitizer、发送边界快照客户端与按需装配（统一 metadata 预算、按需正文边界声明）；原生 registry 事实源在 `src-tauri/src/commands/skills/`（ZP-2026-0081） |
| `src/ai/pet-knowledge-recall.ts`、`src/ai/pet-knowledge-skill.ts` | 角色知识 Skill 的 schema 校验与确定性按段召回（切片、关键词命中、预算截断、来源与不可执行声明、`knowledge-recall` 低敏 trace） |
| `src/ai/companion-agent-bridge.ts` | 进程内请求与事件 envelope；过滤身份不匹配、空 delta、重复 start；首个终态后停止，异常 / 无终态转失败 |
| `src/ai/companion-gateway-adapter.ts` | 当前唯一 adapter；将完整消息、suite、route、凭据引用和 trace 交给现有 Gateway，回传本轮事件 |
| `src/ai/ai-gateway-service.ts`、`src/ai/ai-gateway.ts` | 保留 provider / credential / route、图片 capability gate、provider stream 与 emoji 的归一化责任 |
| `src-tauri/src/commands/ai/pi_transport.rs`、`pi_runtime.rs`、`streaming/pi.rs`、`ops/pi/` | macOS / Windows 全部受支持 AI 路线的 Pi 执行层（rust-genai transport 与 streaming 适配已随 ZP-2026-0129 退役删除）；protocol v7 严格校验共享文件 / 终端 / 搜索预算与独立动作预算，把工作工具事实归一化为 execution lifecycle；动作建议只在 debug、Pi、`pet-chat` / `pet-quick-input` owner 与显式参数同时满足时开放 |
| `src-tauri/src/commands/ai/chat_diagnostics.rs`、`ops/read-chat-diagnostics.mjs` | 每次原生流式请求的关联摘要、debug 默认详细日志与只读查询；正文独立于低敏 SQLite 和普通诊断导出 |
| `src-tauri/src/commands/assistant/` | 自有空间、任务记录和文件工具，独立于 provider 凭据与 Pet Runtime；`history` 在真实路径解析前分流 `zpet-history:/`，为 `pet-chat` 的受支持 Pi 助理任务（包括图片附件与看图工具轮次）提供当前 suite 的有界只读视图，查询由 `chat_database/history_view` 拥有 |
| `src/assistant/assistant-client.ts`、`src/chat/pet-chat-assistant-controller.ts` | 当前 suite 快照、按 conversationId 投影活动任务与自动应用请求、目标会话精确停止、成果入口；suite handoff 由 preferences operation 与 native gate 协作 |
| `src/chat/pet-chat-presence-feedback-router.ts`、`pet-chat-action-runtime-adapter.ts` | 按 round identity 和 active execution ID 归约 `working > thinking > expression > idle`；完整聊天为每会话维护 router 与 presentation；通过 trigger binding 明确 play / stop，不使用 toggle |
| `src/chat/pet-chat-feedback-presentation.ts` | 每会话串行安排 working 与工具后 thinking 的翻面和 700 ms 稳定画面预算，再派发表情。取消、失败、换轮、切宠和页面卸载清理呈现与等待，文本和工具可独立推进 |
| `src/chat/pet-chat-execution-owner.ts`、`src/chat/pet-chat-reply-controller.ts` | 跨 view/controller 生命周期的会话执行 owner 与按 session ID 索引的活动回复控制器；视图卸载/重建时保持流式写入、持久化、未读/终态标记、Presence 与助理轮询，仅在显式停止、套组切换或真实窗口卸载/进程退出时终止执行 |
| `src/chat/companion-turn-coordinator.ts` | headless 轮次协调器（ZP-2026-0076）：套组感知活动会话解析、用户消息写入、回复启动、workRequestId 关联、标题任务与终态事件，复用 reply controller / persistence / presence router / observability 模块；普通聊天保留 UI 专属装配，快捷入口使用 headless coordinator；单活动任务冲突（本地轮、提交在途、原生工作任务探测）不排队不合并；无终态流防御性兜底 settle；`entryPoint: quick-input` 只进 `turn-submitted` 低敏 trace，不进消息 schema |
| `src/chat/pet-quick-turn-events.ts`、`src/chat/pet-desktop-reply-bubble.ts` | 轮次终态低敏投影（120 字摘要上限）经既有 transport 发主窗口：快捷轮走 `quick-turn-settled`（来源 `pet-quick-input`），完整聊天收起后成功答完的轮次走 `turn-settled`（来源 `pet-chat`，ack 丢失时重投一次），两个事件方向互不开放。桌面气泡控制器记录气泡来源，按 `sessionId+messageId` 跨来源去重、Markdown 摘要清洗，并按应用偏好 3–15 秒（默认 5 秒）过期。时长从高级设置写入并由主窗口偏好快照读取；气泡仅为内存态，不跨重启，只消费已落盘终态，不建第二份消息记录 |
| `src/bootstrap/quick-input-view.ts`、`src/pet-app/desktop-reply-bubble-surface.ts` | 两处聊天入口共享逐轮上下文装配。快捷浮层支持 Enter、Esc 和按钮交互，待处理的窗口操作可从「查看详情」进入原会话；主窗口气泡宿主接线到透明层命中测试，点击经 `openPetChatWindow({ focusTarget })` 定位到会话与消息；完整聊天气泡展示前读取原生 presence 快照（桌宠主窗可见且聊天窗未打开），桌宠主窗隐藏即收起，且不进入快捷回复表情配对（ZP-2026-0194）；聊天窗口支持 `focusSessionId`/`focusMessageId` 与 `locate-message` 事件 |
| `src/pet-app/quick-reply-expression-lifecycle.ts`、`src/pet-app/chat-action-bridge.ts` | 主窗以已验证 transport 来源区分快捷输入建议，按 suite/session/user-message identity 将动作建议与仍可见的成功气泡配对；单次或循环动作通过回复专属 `presenceLeaseId` 保持，气泡关闭、替换、到期、套组切换、下一轮开始和卸载按已播放目标释放，迟到回执按 lease 隔离。快捷回复生命周期只在主窗内存；完整聊天继续走表现队列 |
| `src/pet-app/pet-speech-anchor.ts`、`src/pet-app/reply-bubble-placement.ts` | 主窗根据可见立绘定位脸侧，按工作区空间布局气泡并临时扩展透明窗口。位置随角色动作、拖动与比例更新，回复状态继续由聊天控制器管理。见[桌宠 UI](../../design/desktop-pet-ui-design.md#9-快捷回复气泡) |
| `src/chat/conversation-store.ts` | 会话、可见消息、分支、附件、标题和脱敏动作建议摘要的 typed 存储边界 |

快捷输入与聊天窗口复用动作路由与套组绑定，但呈现生命周期不同。快捷轮成功后，协调器转发路由选出的表情建议，经签名事件送达桌面主窗口；桌面以终态气泡和动作建议共有的 suite/session/user-message identity 配对，在气泡仍显示时才按绑定播放。气泡到期、手动收起、替换、切宠、下一轮开始或主窗卸载都释放对应 lease 并开始回翻；正在进行的翻牌可以自然播完。同一动作被新轮接管时，旧 lease 的迟到 stop 不会停止新动作。文字落盘与展示不等待动作，失败或取消不播放成功表情；完整聊天窗口继续由自己的表现队列管理。

完整聊天在收起期间保留 WebView。桌面端的轮次由应用进程的宿主持有，窗口只持有视图与表现投影（见[会话执行生命周期](./conversation-execution-lifecycle.done.md#宿主轮次默认聊天路径)）；窗口内的轮次控制器只服务浏览器演示和注入 responder 的测试。有效 thinking / working presence 由聊天舞台与桌面 Runtime 随窗口可见性交接，每次只由一个舞台承接。表现 lease 绑定 suite、conversation、message 和 turn，终态与迟到停止只释放匹配的轮次。首次真实工具执行后，working 跨工具间隙保留到终态。窗口生命周期见[宿主窗口架构](../host-shell-windowing.done.md)。

## 最小 Contract

- `CompanionAgentTurn`：`turnId`、`conversationId`、`messageId`、`suiteId`。
- `CompanionAgentRequest`：turn、完整 `AiChatStreamMessage[]`、可选 AbortSignal 与现有 trace hook。它是进程内对象，包含函数和临时图片数据，不是可直接序列化的 IPC 协议。
- `CompanionAgentEvent`：`{ turnId, event: AiChatEvent }`。复用现有事件正文，后端私有事件只在 adapter 内转换。
- `CompanionAgentAdapter`：`backendId` 与 `streamTurn(request)`；当前 backend 为 `z-pet-gateway`。

`turnId` 表示本次调用；当前 `messageId` 仍与原 UI lifecycle 相同，通常为触发本轮的用户消息 ID。UI 另外分配 assistant 消息 ID。trace ID 保持原有用途；每次原生请求另分配随机 requestId，作为持久工作任务 ID，重试分配新任务。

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
- 工具 start / update / end、取消和终态按语义事件保留；token 级文本更新不应放大成同频率的磁盘事务、全量 DOM 渲染或侧栏 / 导航刷新。
- 性能回归至少覆盖大量小 delta、长回复和混合工具事件，验证 composer 节点身份 / 焦点 / 草稿不变、UI 更新次数受控、持久化可恢复且磁盘写入不会随 delta 数量线性放大完整快照。

当前实现由 `pet-chat-reply-controller.ts` 将文本 delta 从全量 render 路径分离，`pet-chat-app.ts` 首段立即插入 assistant 消息、后续按 32 ms 合并并只替换该消息正文。`pet-chat-persistence-controller.ts` 按会话和消息保留最新内容，以 300 ms 为写入检查点；终态、取消、异常、无终态结束和页面退出都会触发 flush。低敏 trace 在内存环中即时可查、默认每 250 ms 合并写入 localStorage；同一轮 token 级 lifecycle 只保留首条，仍保留首次 speaking 状态切换及语义终态。

## 状态与数据所有权

- **ConversationStore**：用户可见的会话和消息事实，不保存 provider raw body、secret 或任意工具 payload。
- **Suite persona**：可分享的人格事实；后端只消费当前请求的投影。当前会话已在创建、恢复和持久化路径携带可选 suiteId；套组切换会取消活动轮次并隔离非当前套组历史。每轮投影已有消息数和字符上限；responder 创建时已固定 persona 快照，request assembly trace 记录上下文字符数；套组可选的角色知识 Skill 与 Agent Skill 同样在发送边界固定快照并按轮装配（[Character Knowledge Skill](./character-knowledge-skill.done.md)）；统一预算覆盖 system、历史、附件和临时摘要，超限历史使用不落盘的有界摘要。旧 `memorySummary` 仅作一次性迁移输入；私人 `MEMORY.md` 由独立宿主服务拥有，正常聊天前台工具可维护，发送时完整读取为必要块。后台提炼、每日台账与全历史自动扫描不在范围，见 [persona 架构](./ai-pet-persona.done.md#私人长期记忆zp-2026-0130)。
- **Budget feedback**：[ZP-2026-0118.5](../../tasks/done/ZP-2026-0118.5-context-budget-user-feedback.md) 保持上述预算、摘要和请求内容。`assembleAiContextFromSession` / `assembleAiContextMessages` 返回 `full | summarized | trimmed`，以实际保留内容与临时摘要的身份判断，不靠 prompt 文本推断。reply controller 合并历史投影和 responder 最终装配结果，通过本地 `onContextBudget` 回调记录在用户消息 metadata；quick input 同样记录，回调受轮次 token / AbortSignal 约束。该字段不进入 provider request、lifecycle / presence 或模型消息。聊天 UI 读取最新有效用户消息的已存结果，只在受限时显示一次可展开 / 忽略提示，不按 delta 插入，也不在重开时按新 persona 重新计算。
- **当前 bridge**：只约束一次被消费的事件流；run controller 和 native registry 分别负责 WebView 取消与窗口请求资源。
- **轮次控制与恢复**：桌面端由宿主轮次服务维护（[ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md)），窗口收起、销毁和页面重载都不结束活动轮次，应用退出留下中断记录并由用户显式重试。reply controller 与 native registry 继续服务标题、连接测试和浏览器演示；[ZP-2026-0118.4](../../tasks/done/ZP-2026-0118.4-interrupted-chat-recovery.md) 的窗口路径恢复语义只对这些入口有效。
- **发送操作身份**：发送准备时固定 suiteId、sessionId 与 generation，并在每个异步边界验证仍有效。切宠、切会话或卸载后，旧 continuation 不启动回复、不改新会话草稿、错误或忙碌状态；已成功 append 的消息仍归原会话。忙碌清理由操作 token 约束，回复 controller 只接收当前活动 run 的事件。
- **Gateway / Credential Boundary**：provider 协议和凭据访问；bridge 请求不新增明文 API key 字段。
- **Assistant Tool Broker**：原生空间、任务内权限与操作记录，不归 Pet Runtime 管理；私人数据不进入可分享套组。
- **跨会话历史检索**：`zpet-guide` 的 `references/chat-history.md` 指导按需加载与定位，先用 `skills_load` 读取入口，再用 `skills_read_reference` 读取历史 reference，SQLite 仍是唯一事实源。每轮初始请求仍只投影当前会话；其他会话只有原生有界 `ls/read/grep` 结果进入本轮，不自动注入全部历史、不导出全文、不写 persona `memorySummary`。历史视图绑定当前 suite、任务本地日期与 revision，变更后旧定位过期；仅完整 `pet-chat` 的受支持纯文本 Pi 路线开放，quick-input、图片、普通路线、browser-only 与演示不宣称支持。逻辑路径、字符 / 次数预算、取消和只读存储细节见 [助理工作空间架构](./companion-assistant-workspace.done.md#跨会话只读历史视图-zp-2026-0115) 与 [持久化边界](./chat-persistence-boundary.done.md#只读历史查询)。
- **开发环境聊天日志**：debug 默认记录受限并脱敏的请求 / 回复 / worker 证据；`ZPET_CHAT_DIAGNOSTICS=off`、`0`、`false` 可关闭，release 无法开启正文。日志独立保存在 app local data 的 `diagnostics/chat`，通过 `npm run ops:chat-diagnostics -- --latest` 查询，按 requestId 加 `--details` 读取正文；各后端覆盖范围、保留期与缺失证据解释见 [本机诊断架构](../local-diagnostics.done.md)。浏览器 fallback 和非流式请求不在本次日志范围内。

## 已退役实现与范围边界

`rust-genai`、旧 native HTTP/SSE adapter 与 WebView AI SDK 曾是迁移期执行路径，均已由 [ZP-2026-0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md) 退役。原 0018 中专门针对 native genai 的桌面取消验收随实现删除而失效；这不是把旧后端的未执行验收标作通过。当前受支持路线的分派与取消证据按 Pi 执行层维护。

- 文件 / 笔记助理的任务、执行边界和成果记录由 [助理工作空间架构](./companion-assistant-workspace.done.md) 及 [0030](../../tasks/done/ZP-2026-0030-companion-assistant-v1.md) 承接。持续托付、后台调度和定时任务需独立产品范围，不是本框架的隐含完成条件。
- 动作目录、trigger binding 和 debug 动作建议由 [AI 动作意图](./ai-pet-action-intents.done.md) 与 0109.x 等专项维护；通用 provider-native 动作工具继续默认关闭。
- [0036](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md) 已于 2026-11-03 按维护者确认归档旧组合目标；存量明文凭据 IPC 退役由 [0165](../../tasks/done/ZP-2026-0165-ai-plaintext-credential-ipc-retirement.md)承接，OAuth / typed secret / refresh broker 待具体 provider 需求重新立项，系统安全存储单独评估。不把框架收尾或任务归档解释为这些能力已上线。

## 验证边界

框架自动验证覆盖进程内边界、responder、native registry、execution reducer、presence 仲裁、结构化动作、取消和上下文预算。现存 Pi 路线的证据分层如下：

- [0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md) / [0024](../../tasks/done/ZP-2026-0024-pi-pet-feedback-lifecycle-experiment.md)：真实进程的窗口 / 宿主取消、套组切换无迟到持久化、确定性生命周期及真实 Tauri 成功 / 失败表现链路；取消表现以 0024 的 D09 为对应证据。
- [0129](../../tasks/done/ZP-2026-0129-ai-upstream-runtime-convergence.md)：退役后的 macOS / Windows 安装包、私有 Node / worker、自检、WebView 链路、真实 provider 与图片覆盖；平台和账号的具体覆盖及豁免以关联报告为准，不外推为所有 provider 或模型质量均已验收。
- [0118](../../tasks/done/ZP-2026-0118-chat-reliability-roadmap.md) 与 [0149.1](../../tasks/done/ZP-2026-0149.1-context-budget-and-host-prompt-trimming.md)：回合稳定性、持久化、草稿、中断恢复及按块上下文预算的后续专项。

2026-10-25 仅复核当前 Pi-only 分派、已删除的 backend 开关和上述记录，未新增桌面或外网测试。发行签名、更新连续性与发行 E2E 的缺口仍按对应发行任务管理，不在本文宣称通过。

快捷输入入口（quick input / 桌面回复气泡）已于 2026-09-26 由用户在真实 Tauri 运行态完成场景验收：快捷键唤起、提交后桌宠桌面 presence 工作、气泡展示与点击定位详情确认可用；Windows WebView2 透明表现与输入法环境留待该平台日常使用确认。任务证据与遗留边界见 [ZP-2026-0076](../../tasks/done/ZP-2026-0076-quick-companion-input-mvp.md)。
