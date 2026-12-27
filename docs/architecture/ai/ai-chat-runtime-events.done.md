# AI Chat Runtime Events

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-27（快捷回复按自然段保持说话姿态）
> 更新触发：聊天流式事件结构变化、桌宠情绪 / 动作映射变化、emoji 情绪路由、AI Gateway、Chat History Persistence 与 Pet Runtime / Control Surface 的契约变化

## 职责

`AI Chat Runtime Events` 定义 AI Gateway 如何把 provider 聊天结果转成 `z-pet` 内部可消费的应用级事件。

它的核心结论是：**LLM 可以建议文本、情绪和动作，但运行时只消费受控事件，不消费 provider 原始 stream，也不允许模型无限制改写桌宠行为主线。**

## Product Source

产品层事实来源是 `docs/product/AI桌宠聊天产品说明.md`。每只桌宠的人格来源与 prompt assembly 边界由 `docs/architecture/ai/ai-pet-persona.done.md` 定义，本文只定义人格影响模型回复后如何转成应用级事件。

第一阶段目标是 LLM chat + 受控桌宠情绪 / 动作能力。聊天体验必须服务于“这只桌宠有生命感”，而不是把产品变成普通 LLM 客户端。

第一阶段仍以 text streaming chat 作为基础能力，并已支持受控图片输入 MVP；不要求 audio / PDF 输入，也不把 reasoning 作为 UI 依赖。普通聊天的基础生命感反馈来自本地聊天生命周期：用户消息进入本地回复流程时立即触发 thinking presence，并让 AI Gateway `chat-started` 复用同一组 conversation / message id 去重。受控工作工具在 native 边界转换为 provider-neutral execution lifecycle，驱动 working presence；Runtime 不理解 Pi 或 provider 私有 tool event。通用 provider-native action policy 仍默认关闭；Pi debug 实验中只有 native 标记为 `pi-pet-feedback` 的结构化建议可以进入同形 `pet-action-suggested`，emoji 只在本轮没有结构化建议时作为 fallback。

模型原生 tool/function calling、后续 structured JSON side-channel、MCP 或 OpenClaw adapter 的 provider / 外部协议边界由 `docs/architecture/ai/ai-pet-action-intents.done.md` 定义。本文只定义下游能消费的聊天生命周期事件和桌宠表现事件，不把 provider 工具协议或 MCP request 作为 runtime contract。

## Event Boundary

AI Gateway 对下游只输出应用级事件。

下游包括：

- 聊天 UI：展示用户消息、流式回复、错误和连接状态
- Control Surface：打开聊天入口、展示设置状态、承接用户意图
- Pet Runtime：表现思考、情绪、短动作和回到 idle

下游不应看到：

- provider 原始 SSE chunk
- provider 私有 JSON 字段
- Authorization header 或 API key
- tool call 原始 payload
- 未脱敏错误详情

## Core Event Types

第一阶段已经把 AI Gateway 输出整理成下面的事件类别，当前 TypeScript contract 位于 `src/ai/ai-chat-events.ts`。

### Chat Session Events

用于描述一次用户消息到模型回复的生命周期：

- `chat-started`：用户消息已进入 gateway，桌宠可以进入 thinking
- `chat-execution-started`：受控外部工作开始，携带轮内 execution ID 与 `category: "work"`
- `chat-execution-ended`：同一工作结束，携带 `succeeded | failed | cancelled`
- `chat-text-delta`：模型回复文本增量
- `chat-cancelled`：本轮被用户、窗口、会话或宿主取消
- `chat-failed`：请求失败，携带脱敏错误类别
- `chat-completed`：本轮聊天结束，桌宠可以回到 idle 或进入短暂情绪表现

`chat-text-delta` 保留文本流中的空格和换行，包括单独成块的空白和工具轮次间分隔；不得逐块 `trim()` 后丢弃，以免破坏文件路径、代码缩进和 Markdown。首个非空白文本到来前暂存前导空白，随后原样释放；整轮只有空白时仍按空回复失败处理，不向 UI 输出空白占位。

### Pet Expression Events

用于描述桌宠表现建议：

- thinking presence：由本地聊天生命周期整理出的思考反馈 signal，不依赖 provider reasoning 字段，也不是 assistant 文本情绪推断
- `pet-emotion-suggested`：建议短暂情绪，例如 happy、sad、shy、confused、sleepy
- `pet-action-suggested`：建议触发一次受控动作组或相近表现
- `pet-return-to-idle-suggested`：建议回到 idle / rest / sleep 等日常状态

当前代码保留 `pet-emotion-suggested` 与最小 `pet-action-suggested` 事件契约，但 AI Gateway 不通过扫描 assistant 普通文本关键词生成动作建议。emoji 是受控例外；Pi debug 的 `suggest_pet_action` 是结构化来源。provider 原始 tool payload 只在 transport 边界解析，未知字段、未知 token 或越界参数 fail closed。

presence reducer 位于 `src/chat/pet-chat-presence-feedback-router.ts`，以 `conversationId + messageId` 持有当前 round、active execution ID 集合、当前 thinking / working lease 和最多一个 queued expression。第一个 execution 先结束 thinking 再开始 working；工作表现覆盖这一轮后续工具调用、工具间推敲与流式回应，直到聊天终态。execution ended 只更新执行 ID 集合，不结束 working，也不补播工具间的 thinking / idle；active execution 集合为空仍可处于 working。完成、失败、取消和 supersede 都清理当前 lease；失败或取消丢弃排队表情。结构化动作覆盖 emoji，整轮只在成功终态后派发至多一个最终 expression。

已保存的快捷回复只向桌面投递一次。主窗以套组、会话和用户消息标识整次播放，按[动作意图规则](./ai-pet-action-intents.done.md#structured-json-and-classifier-fallbacks)在本地为各自然段选择表情。分泡不会新增聊天事件、模型建议或历史记录。并行工作开始、续期和结束仍更新各自状态，主窗只在段界或收起时切换工作姿态。完整窗及其收窗后的单泡提醒沿用整轮规则。

`src/chat/pet-chat-feedback-presentation.ts` 在 reducer 与 surface dispatch 之间串行安排视觉效果。成功结束时，working 从 start dispatch 返回起至少保留标准翻面 680 ms + 稳定画面 700 ms（合计 1380 ms），只等待当前展示尚未满足的部分，再派发表情；这份预算不会随工具数量累计。翻面预算复用 Runtime 的 `PET_FLIP_TRANSITION_MS`。等待只影响表现队列，文本、工具事实和聊天终态继续实时处理。失败、取消、新轮次、套组切换与 dispose 会立即释放等待、跳过旧队列，并清理实际已派发的 presence；即使 reducer 已收到成功终态，也必须能清理仍在收尾展示的 working。需要用户决定时，普通回复完成该轮并释放对应表现。跨窗口 fallback 等待发送回执，再推进下一项效果。

聊天内 companion stage ready 时由 `src/chat/pet-chat-companion-stage-runtime-bridge.ts` 消费全部 feedback，包括受控 rejected，不再把同一信号重放给 main；stage 不可用时才通过 transport fallback 到 main runtime bridge。presence start 租赁当时的 action group / token，end 使用同一目标停止，避免套组或绑定切换后误停新动作。两条路径都必须经过 trigger binding、runtime command、duration 和 fallback 规则。

聊天渲染必须保持舞台及其祖先连续挂载：仅保留 runtime 实例或 DOM 引用、再移除/插回节点仍会重启 CSS 动画。`src/chat/pet-chat-layout-dom.ts` 在同一挂载身份下更新祖先属性和周围节点，保留 stage 内部 DOM、fit 样式和诊断数据；布局结构或挂载身份改变时才重新挂载。保留节点上的触摸、右键和 shell 菜单监听器由每次 render 的 AbortController 清理后重绑，dispose 时一起解除。验证同时覆盖 DOM 断连和真实浏览器 animationstart，不能只检查 presence / projection 或节点引用不变。working 一次性入场的完成接管由 [Pet Runtime](../runtime/pet-runtime.done.md) 负责，聊天刷新不重播入场。

presence 租赁生命周期与普通动作组 duration 分开：adapter 用 conversation / message / slot 构造 `presenceLeaseId`，start 不再被动作组默认 5 秒时长截断。表现层仅在实际已派发的 presence 活动时每 15 秒发送 `presence-renewed`；这不是 provider chunk，也不改变 reducer 的聊天事实或最短可见时长。两条 runtime bridge 都向原租赁目标派发 `renew-action-group-presence`，runtime 匹配身份后只刷新 120 秒 watchdog，避免重新翻面或选素材。end、失败、取消、supersede 与 dispose 停止续租；若窗口异常销毁或桥接失联导致 end 丢失，则由 watchdog 回 idle。迟到 stop / renew 不得误停新轮次、续租手动播放或复活过期动作。被 runtime 拒绝的 start 不建立租赁，也不进入最短可见等待。

### Connection State Events

用于描述 provider 连接状态：

- `missing-credential`
- `invalid-credential`
- `provider-unavailable`
- `rate-limited`
- `model-unavailable`
- `request-timeout`
- `unsupported-capability`

这些事件携带 provider id、model id、脱敏错误类别及可选诊断摘要，不携带明文 key 或 provider 原始响应。摘要可包含本次尝试的 requestId、受限 causeCode、HTTP status 和 failureStage。未知内部错误保留可追查原因，用户可见类别归为 `unknown`。

## Event Payload Shape

具体 TypeScript 类型已经在 `src/ai/ai-chat-events.ts` 落地。架构上事件 payload 应继续遵守下面的稳定形状；新增或减少可建议的动作 token 只改变 `PetActionIntent.actionToken` 的允许值，不改变 `pet-action-suggested` 事件 shape：

```ts
type AiChatEvent =
  | {
      type: "chat-started"
      conversationId: string
      messageId: string
      suiteId: string
      providerId: string
      modelId: string
    }
  | {
      type: "chat-text-delta"
      conversationId: string
      messageId: string
      delta: string
    }
  | {
      type: "chat-execution-started"
      conversationId: string
      messageId: string
      executionId: string
      category: "work"
    }
  | {
      type: "chat-execution-ended"
      conversationId: string
      messageId: string
      executionId: string
      category: "work"
      outcome: "succeeded" | "failed" | "cancelled"
    }
  | {
      type: "pet-emotion-suggested"
      conversationId: string
      emotion: "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
      intensity: "low" | "medium" | "high"
      reason: "user-message" | "assistant-reply" | "provider-error"
    }
  | {
      type: "pet-action-suggested"
      conversationId: string
      messageId?: string
      intent: PetActionIntent
    }
  | {
      type: "chat-failed"
      conversationId: string
      messageId?: string
      error: AiChatErrorKind
      recoverable: boolean
      providerId?: string
      modelId?: string
      apiFormat?: string
      diagnosticSummary?: AiChatFailureDiagnosticSummary
    }

type AiChatErrorKind =
  | "missing-credential"
  | "invalid-credential"
  | "provider-unavailable"
  | "model-unavailable"
  | "rate-limited"
  | "request-timeout"
  | "unsupported-capability"
  | "unknown"
```

这个形状表达的是应用边界。当前实现包含 started、execution started/ended、text delta、failed、cancelled、completed、emotion 和 action 事件。conversation/message identity 由宿主固定，execution ID 仅用于轮内配对；provider 原始响应不能穿透到运行时。

`chat-failed` 的 `messageId`、`providerId`、`modelId` 和 `apiFormat` 是低敏诊断字段。AI Gateway 生成真实 provider 失败事件时应尽量填入 route 后的 provider/model/apiFormat；旧 responder 或本地 fallback 仍允许只发送 `conversationId/error/recoverable`。聊天 UI 持久化失败提示时会把这些字段转换为 `ConversationMessageMetadata` 的 `{ errorCode, providerId, modelId, apiFormat }`，供 `ConversationStore.getAiFailureDiagnostics()` 做聚合。不得把 API key、Authorization header、provider raw body、完整请求 payload 或本机路径放入该事件。

`AiChatFailureDiagnosticSummary` 由 `src/ai/ai-chat-events.ts` 定义；native runner、Gateway 和 companion bridge 透传可选 requestId 与 causeCode。failureStage 除 credential、request-build、chat-request、stream-parse 外，还接收 worker-start、worker-protocol、worker-execution、channel、persistence；阶段可表示已知边界，不代表每个阶段已接入详细正文采集。未分类异常或没有终态的 adapter 流归为 `unknown`，有明确 HTTP 状态或结构化错误时保留原类别。低敏 trace 中的 requestId 可关联独立开发日志，详细正文通过 CLI 显式读取；开发日志默认值、保留期和范围见 [本机诊断架构](../local-diagnostics.done.md)。

## Runtime Mapping

Pet Runtime 只接收整理后的 runtime-facing signal。

建议映射如下：

| AI Event | Runtime 表现 |
|---|---|
| `chat-started` | presence router 产生 thinking start signal，经 `ai.presence.thinking` trigger binding 进入轻量思考表现 |
| `chat-execution-started` | 本轮首次 execution 结束 thinking，按 `ai.presence.working` 明确 play working；后续 execution 不重播动作 |
| `chat-execution-ended` | 只更新执行事实，保留 working，直到本轮聊天终态 |
| `chat-text-delta` | 首个 delta 结束本地 thinking 状态；默认不直接驱动动作，仅在 emoji 路由启用时，assistant 可见文本中的 emoji 情绪标记可生成受控表现建议 |
| `pet-emotion-suggested` | 选择可用情绪表现；缺失时回退到相近表现 |
| `pet-action-suggested` | 触发受控短动作；不允许创建任意新动作 |
| `chat-failed` / `chat-cancelled` | 结束当前 thinking 或 working，丢弃未派发表情 |
| `chat-completed` | 结束当前 presence，再派发本轮唯一最终 expression，短动作结束后回 idle |

运行时不应解析 assistant 文本来猜 provider、情绪或动作，也不应从文本中执行任意命令。整轮的 emoji 情绪标记由聊天侧转换为应用级事件。桌面快捷台词的逐段标记由主窗在播放前解析，两者都经套组受控映射，Runtime 只接收动作命令。thinking presence 只能消费确定的本地生命周期事件，不能依赖 provider-specific reasoning / thinking chunk。

当前聊天 UI 消费这些事件的位置是 `src/chat/pet-chat-app.ts`，AI Gateway 输出事件的位置是 `src/ai/ai-gateway.ts`，round reducer 位于 `src/chat/pet-chat-presence-feedback-router.ts`。聊天内 companion stage ready 时，stage bridge 复用 runtime adapter 直接驱动 embedded runtime；stage 不可用时，跨窗口 app event 才进入 main bridge。主窗口 bridge 在 shell handoff 状态为 `chatDocked` 时忽略新 feedback，但仍负责停止自己已经租赁的旧 presence。聊天态用户 touch 继续进入同一个 runtime adapter / bridge。

## Emotion and Action Control

AI 可以建议情绪或动作，但最终是否执行由应用内规则决定。

执行前必须满足：

- 当前桌宠套组存在对应动作组，或存在可接受的 fallback emotion
- 动作不会打断更高优先级的运行时状态
- 动作持续时间受 runtime / scheduler 控制
- LLM 输出不能直接写入动作组配置
- LLM 输出不能新增、删除或重命名套组数据

如果没有合适素材，应用应回退到相近表现，而不是让聊天失败。

## Streaming UX

2026-09-14 代码复核：native runner 已通过 Tauri Channel 实时传递文本、execution 与结构化动作 chunk；默认 responder 再经 `CompanionAgentBridge` 校验本轮 identity 和唯一终态。Channel 会先排空已入队事件，再处理 completed / cancelled / command error，防止取消路径吞掉已经产生的 execution end。

流式回复应同时服务聊天文本和桌宠生命感：

1. 用户发送消息后立即进入本地 thinking 生命周期，presence router 产生 thinking start signal；真实 AI Gateway `chat-started` 到达后用同一轮 id 去重。
2. 收到文本 delta 后，聊天 UI 逐步展示回复。
3. 首次工作 execution 开始时 thinking 立即停止并明确 play working；后续 execution start / end 只更新事实，不重播动作或抽取素材。工具间推敲、工具失败后继续处理与流式文字都维持当前 working，最终由聊天成功、失败或取消收尾。重复、乱序和迟到事件按 execution ID 与 round identity 幂等处理，不调用 `toggle-working`。
4. 首个文本 delta 只结束当前 thinking，普通聊天沿用约 700 ms 最短可见时长；已经进入 working 后，首段或后续文本均不退出工作。成功终态只补足当前 working 的 1380 ms 总预算，不再增加工具后 thinking。thinking 转入工作、失败、取消和 supersede 必须立即清理，不能等待视觉计时。
5. 如果 assistant 回复中出现可信 emoji 情绪标记，或 Pi debug 动作工具给出结构化建议，Gateway 将其规范化为应用级事件；普通文本关键词不参与推断。结构化建议优先，一轮最多派发一个动作建议。
6. `chat-completed` 先结束当前 presence，再按串行队列派发表情；失败或取消不派发排队表情。

错误时也应走同一套事件：`chat-failed` + confused / sad 表现 + 可恢复提示，而不是只显示冰冷错误。

## Chat History Persistence

聊天历史持久化属于聊天 surface 的本地应用状态，不属于 provider stream、凭据边界或长期记忆系统。

当前聊天历史持久化已进入 `ConversationStore` typed API 路线：`src/chat/conversation-store.ts` 定义 Promise 型领域接口，聊天 UI 只通过会话、会话模型选择、消息、附件、尾部替换、显式会话分支、active session 和消息搜索等领域操作读写历史，不直接访问 SQL。Tauri 环境默认使用 `src/chat/conversation-tauri-sqlite-store.ts` 经 native command 访问本机 SQLite；数据库文件位于 app local data 的 `chat/chat.sqlite`，schema / CRUD / search / active session marker 由 `src-tauri/src/commands/chat_database.rs` 负责。图片附件 metadata 存在 `chat_attachments`，文件保存在 app local data 的 `chat/attachments/<session-id>/...`，数据库只保存相对 `storage_ref` 和低敏 metadata，不保存用户原始绝对路径或 provider raw payload。聊天窗口的会话搜索会调用 `ConversationStore.searchMessages()` 查询本机消息内容命中，但搜索结果只用于会话列表定位和预览，不会把 provider raw payload、SQL 或数据库路径暴露给 UI。

会话模型选择使用 `modelSelection: { configurationId, modelId }`，独立于 app-scoped 的 `modelPoolOrder`、`lastUsedModel` 和连接测试模型。SQLite schema v6 通过增量迁移给 `chat_sessions` 增加可空的 `selected_configuration_id` 与 `selected_model_id` 两列，保留已有会话、消息和分支；TS 迁移声明与 Rust native schema 必须一致。`ConversationStore.setSessionModel()` 经 `chat_set_session_model` 写入选择，内存 store、历史兼容 adapter、SQLite driver 和会话读取共同遵守该契约。会话只保存非敏感引用，请求时再从 AI settings 解析连接地址、凭据引用和模型 metadata，不把 API key 或完整连接快照复制进历史。

干净的空会话预览模型池中第一个就绪模型，设置变动后同步。草稿保留当前模型身份，手选立即保存到会话。桌面宿主受理首轮时记录实际选择，并投影到聊天会话索引。提交时携带模型与连接身份，忙碌拒绝保留草稿。分支继承原选择。既有空记录保留历史引用，主动新建只复用干净无绑定的候选。引用失效时保留草稿、附件和原选择，用户可在 composer 中换模，再发起发送。

显式连接入口（[ZP-2026-0114](../../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md)）使用 `{ intentId, configurationId, modelId? }`，不传凭据或配置快照。模型总览行通过 `openPetChatWindow({ configurationId, modelId })` 指定目标模型；冷启动 URL 的 `connectionIntentId` / `configurationId` / 可选 `modelId` 与已有窗口事件使用同一身份，并沿用非空、有界标识符校验。view 在异步 bootstrap 前注册 listener 并缓存最新完整意图，读取 URL 后清除一次性参数，收到事件后确认 delivery；bootstrap 的稳定 controller 在 demo 转真实、存储恢复重挂载时保留意图及终态，重复身份不重复建会话，忙碌 / 不可用终态不自动重放。

聊天域等待历史 hydration、刷新配置并重验输入与目标。显式 `modelId` 必须属于目标连接且仍启用，合法时直接选定 `{ configurationId, modelId }`，无需再次打开选择器；失效时返回 `unavailable` 并暂停发送，提供重试与返回原对话，不降级到同连接其他模型或旧会话。未指定模型的连接入口继续保持唯一模型直接进入、多个模型限定选择的行为；选模期间锁住旧 composer，取消不写入会话。重试使用新的 `intentId` 并保留原 `configurationId` 与可选 `modelId`。会话选择持久化成功后才应用并更新最近使用，写入失败回到显式阻断与重试；迟到回调由意图 revision 与实例 generation 丢弃。沿用现有 ConversationStore / SQLite 字段，无 schema migration。

2026-09-19 起，schema v7 使用 `linear_history`、`history_revision` 和消息 `sequence` 表达单会话顺序历史；`parent_id` / `current_message_id` 仅保留兼容及邻接引用，不承担新版本分叉。顺序会话仅允许在当前尾部追加，摘要、计数、搜索和模型上下文均来自同一有效消息列表。

窗口路径曾用 `ConversationStore.replaceTail()` 经 `chat_replace_tail` 在 SQLite IMMEDIATE transaction 内校验预期 revision 与完整消息 ID 列表后替换消息后缀，编辑、重生成和重试共用这条边界。ZP-2026-0195.7 起该命令随 WebView 写历史的 IPC 一并删除：桌面编辑与重试经 `chat_turn_submit` 由宿主从原尝试边界分支，内存 store 的同名方法只服务浏览器演示与测试。顺序历史的 revision 校验仍用于追加与流式更新。前端等待已有写入和用户消息持久化成功才更新当前历史并发起请求，失败保留草稿。标题回调校验生成时的消息身份 / revision，数据库标题更新同时条件检查 revision、更新时间和标题来源，避免迟到更新覆盖新的路线。

窗口路径的 `forkSession()` / `chat_fork_session` 曾复制截至指定消息的前缀并准备独立附件文件，ZP-2026-0195.7 起连同其原生实现删除；桌面的分支由 `fork_hosted_chat_session` 在 Pi 会话上创建，见[宿主会话创建分支](chat-persistence-boundary.done.md#宿主会话创建分支)。旧版本留下的 `pending-history-files` 标记仍在数据库打开时回收，清理失败保留重试标记。删除会话附件目录前核对活跃引用。同会话编辑可复用原附件文件；被移除尾部的孤立文件暂留至会话删除，不因一次编辑误删其他引用。

2026-09-19 维护者决定在开发期放弃旧会话兼容，schema v8 一次性删除此前全部 session、message、attachment metadata、chat action event 和 active marker。删除事务提交后写入 `chat_history_v8_cleanup_pending`；所有 native 数据库打开和附件写入口先在写锁内清理 `chat/attachments`、`chat/history-backups`、`chat/pending-history-files`，成功后才移除标记。文件清理失败阻止后续命令并保留标记以便重试，不会在新会话保存后再清理其附件。目录链接只解除链接，不跟随目标。独立 native 工作审计、工作区产物、桌宠素材、AI 设置及凭据不在删除范围内。v8 后的新会话再次启动正常保留。

旧树转换、归档恢复、备份和 localStorage 导入 API 已删除。`ops/prune-old-chat-sessions.mjs` 提供同边界运维清理：默认只预览，`--apply` 删除 pre-v8 历史和固定旧文件目录；v8 仅处理未完成清理，不删除新会话。脚本不自行跳过 schema 迁移，数据库 schema 仍交由 native 升级。执行前关闭旧版桌面应用；不生成备份，本次开发期重置不可撤销。

内存 store 与历史 adapter 服从同一线性契约；adapter 按底层 store 串行提交完整快照，保存失败不返回成功。浏览器历史使用 `z-pet.chat-history.v2` / schema 2，构建存储前明确删除旧 v1 key，读取只接受 schema 2，不保留 `legacyBackups` 或归档字段。内存 seed 是当前格式的测试注入，不是旧数据导入路径。

新回复 metadata 的低敏 `workRequestId` 精确指向执行尝试；没有 dispatch 的重生成明确排除旧工作记录。分支复制的工作按 `origin` 只读呈现，不能停止或重新执行来源任务；删除聊天尾部不会删除独立的 native 工作审计。

会话自动标题也属于聊天历史持久化，不属于 runtime event stream。`chat_sessions` 保存 `title_source`、`title_generated_at`、`title_generation_model_id` 和 `title_generation_error_code` 这类 session-level 低敏 metadata；UI、fallback 标题和后台 title task 都只能通过 `ConversationStore.updateSessionTitle()` 条件写回，避免覆盖 `user-renamed` 标题。title task 可以在用户显式配置标题优化模型后读取当前可见链路的少量用户可见文本和图片数量摘要，但不会新增聊天消息、不会派发 `pet-emotion-suggested` / `pet-action-suggested`、不会触发 thinking presence，也不会保存 provider raw payload、完整请求 / 响应、trace raw payload、Authorization、API key、附件 data URL、`storage_ref` 或本机绝对路径。

聊天历史诊断通过窄 typed API 读取低敏聚合摘要。`ConversationStore.getAiFailureDiagnostics()` 和 native `chat_get_ai_failure_diagnostics` 只按脱敏 `errorCode`、`providerId`、`modelId`、`apiFormat` 汇总失败次数与最近发生时间；它不返回消息正文、会话标题、SQL、provider raw payload、Authorization、API key 或本机路径。用于展示错误状态且标记为 `includeInAiHistory: false` 的 assistant 错误消息仍可参与诊断统计，但不会重新进入模型上下文。聊天动作诊断导出可以把该聚合摘要放入独立 `chatFailures` 分组，与 action / presence trace 分组并列展示，避免把 provider 请求失败和桌宠动作链路失败混在同一 trace step 里。

受控 pet suggestion event 只能保存摘要。`chat_action_events` schema 与 `ConversationStore.appendActionEvent()` / `listActionEvents()` 记录 event kind、关联 session/message、action token、emotion、status、脱敏 error code 和时间字段。当前聊天 UI 在真实聊天生命周期接收 `pet-emotion-suggested` / `pet-action-suggested` 时会写入脱敏建议事件摘要；有 assistant 消息时关联 message，没有 assistant 消息时保存 session-level event。该表不承接通用 tool-call / tool-result 事件记录；后续若要补动作执行结果，也应只记录 accepted / fallback / rejected / failed 这类受控摘要。该表不得保存完整 `PetActionIntent`、provider 原始 tool payload、raw stream chunk、完整请求 / 响应 payload、Authorization、API key 或本机敏感路径。

`src/chat/pet-chat-history-store.ts` 提供 schema 2 的 browser-only 持久化与内存快照。桌面正常聊天只使用 SQLite；native 初始化失败时显式阻断发送并允许重试，不创建 history adapter 或回退内存，不读写 browser history key。异步写失败按会话提示未保存，重新加载仅恢复已保存记录。旧 localStorage key 永远不导入 SQLite；存储所有权、诊断和恢复细节见 [Chat Persistence Boundary](./chat-persistence-boundary.done.md)。

该 store 只允许保存用户可见消息、聊天附件 metadata 和低敏元数据，例如 provider id、model id 或脱敏错误 code。下面内容不得进入聊天历史：API key、Authorization header、provider 原始响应、raw stream chunk、请求/响应完整 payload、本机绝对路径、本机凭据文件/keychain 内容、用户选择文件的原始路径或可分享套组不应携带的私密数据。缺少凭据、连接错误等可恢复状态只能保存为脱敏后的用户可见提示，并通过 `includeInAiHistory: false` 避免再次喂给模型。

## Non-goals

本文档不定义：

- 具体聊天窗口 UI
- 具体动画 CSS 或素材文件
- 长期记忆 schema
- 任意工具调用、MCP server 或 OpenClaw adapter
- `PetActionIntent`、provider tool/function calling 到内部动作意图的适配细节；这些由 `ai-pet-action-intents.done.md` 定义
- 让模型直接编辑桌宠套组
- 让模型直接执行本机命令、浏览器自动化或系统工具

## Invariants

长期维护时必须守住以下规则：

- Provider stream 只能由 AI Gateway 解析
- Runtime 只消费应用级事件和受控动作建议
- Provider tool call、structured output、assistant emoji signal、MCP request 和 OpenClaw payload 不能直接进入 Runtime；它们必须先被规范化为应用级事件或 `PetActionIntent`
- 本地 thinking presence 只能来自聊天生命周期，不得被 provider 私有 reasoning 字段或普通文本关键词替代
- 已被 runtime adapter 接受的 thinking presence 应有最短可见时长；缺少 thinking 绑定或素材时不得为了满足最短时长而强行切入空动作态
- LLM 不能无限制改写动作配置、套组数据或应用设置
- 缺少动作素材时优先 fallback，不阻塞基础聊天
- 错误事件必须脱敏，并能转成桌宠可感知的困惑或委屈表现
- 文本回复、情绪建议和动作建议属于同一轮聊天生命周期
- 自动标题属于本机会话 metadata 后台增强，不进入聊天 runtime event stream，也不能触发桌宠动作或错误气泡

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/runtime/pet-orchestrator-design.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
