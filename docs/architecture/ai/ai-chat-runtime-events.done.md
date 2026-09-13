# AI Chat Runtime Events

> 状态：done
> 维护人：qzq
> 最后更新：2026-06-04
> 更新触发：聊天流式事件结构变化、桌宠情绪 / 动作映射变化、emoji 情绪路由、AI Gateway、Chat History Persistence 与 Pet Runtime / Control Surface 的契约变化

## 职责

`AI Chat Runtime Events` 定义 AI Gateway 如何把 provider 聊天结果转成 `z-pet` 内部可消费的应用级事件。

它的核心结论是：**LLM 可以建议文本、情绪和动作，但运行时只消费受控事件，不消费 provider 原始 stream，也不允许模型无限制改写桌宠行为主线。**

## Product Source

产品层事实来源是 `docs/product/AI桌宠聊天产品说明.md`。每只桌宠的人格来源与 prompt assembly 边界由 `docs/architecture/ai/ai-pet-persona.done.md` 定义，本文只定义人格影响模型回复后如何转成应用级事件。

第一阶段目标是 LLM chat + 受控桌宠情绪 / 动作能力。聊天体验必须服务于“这只桌宠有生命感”，而不是把产品变成普通 LLM 客户端。

第一阶段仍以 text streaming chat 作为基础能力，并已支持受控图片输入 MVP；不要求 audio / PDF 输入，也不把 reasoning 作为 UI 依赖。图片附件是用户输入上下文，进入 Gateway 前会转成 provider-neutral image part；它不改变 `chat-started` / `chat-text-delta` / `chat-failed` / `chat-completed` 等下游事件 shape。当前 native `apiFormat` 保留受控 `suggest_pet_action` tool-call 切片，但 MVP 前 product runtime policy 默认关闭 provider tool-call 注入与消费。普通聊天的基础生命感反馈来自本地聊天生命周期：用户消息进入本地回复流程时立即触发 thinking presence，并让后续 AI Gateway `chat-started` 复用同一组 conversation / message id 去重；基础情绪反馈优先通过 assistant 回复中的 emoji 情绪标记触发。下游仍只消费 AI Gateway 规范化后的应用级事件或本地生命周期整理后的 runtime-facing signal。`ai-sdk-adapter-fallback` 在 route-level `toolCalls` 开启且 runtime policy 显式允许时也可以从 AI SDK `tool-call` part 生成同形动作事件，未开启或当前 policy disabled 的 route 继续保持文本聊天，并可通过 lifecycle presence 与 emoji 路由保留基础反馈。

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
- `chat-text-delta`：模型回复文本增量
- `chat-failed`：请求失败，携带脱敏错误类别
- `chat-completed`：本轮聊天结束，桌宠可以回到 idle 或进入短暂情绪表现

### Pet Expression Events

用于描述桌宠表现建议：

- thinking presence：由本地聊天生命周期整理出的思考反馈 signal，不依赖 provider reasoning 字段，也不是 assistant 文本情绪推断
- `pet-emotion-suggested`：建议短暂情绪，例如 happy、sad、shy、confused、sleepy
- `pet-action-suggested`：建议触发一次受控动作组或相近表现
- `pet-return-to-idle-suggested`：建议回到 idle / rest / sleep 等日常状态

当前代码保留 `pet-emotion-suggested` 与最小 `pet-action-suggested` 事件契约，但 AI Gateway 不应通过扫描 assistant 普通文本关键词生成情绪或动作建议；类似“开心 / 难过 / 生气”的自然语言很容易受否定、引用和反讽影响。MVP 前允许新增一个受控例外：扫描 assistant 可见回复中自然出现的 emoji 情绪标记，并把它们转换成应用级情绪或动作建议。除此之外，情绪 / 动作表现仍必须来自 provider-native tool calling、structured side-channel、外部 adapter 或本地运行时 / 错误事件这类明确来源。已落地的 provider-native tool calling 覆盖 OpenAI Responses、OpenAI-compatible chat-completions、Anthropic Messages API 和 Gemini GenerateContent，但默认 product runtime policy 会丢弃 runner 产出的 `pet-action-suggestion` chunk；不同格式的原始 tool payload 只在 gateway / native command 内部解析为统一动作建议 chunk，且只有未来显式启用 policy 后才会继续派发为 `pet-action-suggested`。thinking presence 已在聊天 UI 边界通过 `src/chat/pet-chat-presence-feedback-router.ts` 落地，本地回复生命周期产生 start signal，首个 `chat-text-delta`、`chat-completed` 或 `chat-failed` 结束本地 thinking 状态。`pet-action-suggested`、presence signal 和聊天态用户 touch 都不由聊天 UI 以 ad hoc DOM 方式直接执行，也不通过 companion stage 局部菜单触发，而是先进入 active presence target：聊天内 companion stage ready 时通过 `src/chat/pet-chat-companion-stage-runtime-bridge.ts` 驱动 `pet-chat` embedded runtime；stage 不可用时 AI feedback 才通过 `src/chat/pet-chat-action-events.ts` / transport fallback 到 `main` runtime bridge。两条路径都必须经过 trigger binding、runtime command、duration 和 fallback 规则；被拒绝或不可用的动作不会绕过受控边界。

### Connection State Events

用于描述 provider 连接状态：

- `missing-credential`
- `invalid-credential`
- `provider-unavailable`
- `rate-limited`
- `model-unavailable`
- `request-timeout`
- `unsupported-capability`

这些事件只携带 provider id、model id 和脱敏错误类别，不携带明文 key 或 provider 原始响应。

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
      type: "pet-emotion-suggested"
      conversationId: string
      emotion: "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
      intensity: "low" | "medium" | "high"
      reason: "user-message" | "assistant-reply" | "provider-error"
    }
  | {
      type: "pet-action-suggested"
      conversationId: string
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

这个形状表达的是架构约束，不要求第一版一次实现所有字段。当前第一版已实现 `chat-started`、`chat-text-delta`、`chat-failed`、`chat-completed`，并已新增最小 `pet-emotion-suggested`、`pet-action-suggested` / `PetActionIntent` TypeScript contract；其中 AI Gateway 可以从 assistant emoji 情绪标记或结构化 provider-native 动作建议产生动作事件，但不从普通 assistant 文本关键词推断情绪或动作。thinking presence 由聊天 UI 对这些生命周期事件做本地整理，不要求扩展 provider event shape。provider 原始响应不能穿透到运行时。

`chat-failed` 的 `messageId`、`providerId`、`modelId` 和 `apiFormat` 是低敏诊断字段。AI Gateway 生成真实 provider 失败事件时应尽量填入 route 后的 provider/model/apiFormat；旧 responder 或本地 fallback 仍允许只发送 `conversationId/error/recoverable`。聊天 UI 持久化失败提示时会把这些字段转换为 `ConversationMessageMetadata` 的 `{ errorCode, providerId, modelId, apiFormat }`，供 `ConversationStore.getAiFailureDiagnostics()` 做聚合。不得把 API key、Authorization header、provider raw body、完整请求 payload 或本机路径放入该事件。

## Runtime Mapping

Pet Runtime 只接收整理后的 runtime-facing signal。

建议映射如下：

| AI Event | Runtime 表现 |
|---|---|
| `chat-started` | presence router 产生 thinking start signal，经 `ai.presence.thinking` trigger binding 进入轻量思考表现 |
| `chat-text-delta` | 首个 delta 结束本地 thinking 状态；默认不直接驱动动作，仅在 emoji 路由启用时，assistant 可见文本中的 emoji 情绪标记可生成受控表现建议 |
| `pet-emotion-suggested` | 选择可用情绪表现；缺失时回退到相近表现 |
| `pet-action-suggested` | 触发受控短动作；不允许创建任意新动作 |
| `chat-failed` | 结束本地 thinking 状态；后续错误表现可以按 confused / sad 方向扩展 |
| `chat-completed` | 结束本地 thinking 状态，按当前上下文回到 idle / rest / sleep |

运行时不应解析 assistant 文本来猜 provider、情绪或动作，也不应从文本中执行任意命令。emoji 情绪标记只能在 AI Gateway / chat responder 侧被转换为应用级事件，再经过 pet action dispatcher、scheduler 或 orchestrator 的受控映射。thinking presence 只能消费确定的本地生命周期事件，不能依赖 provider-specific reasoning / thinking chunk。

当前聊天 UI 消费这些事件的位置是 `src/chat/pet-chat-app.ts`，AI Gateway 输出事件的位置是 `src/ai/ai-gateway.ts`。thinking presence 的 lifecycle router 位于 `src/chat/pet-chat-presence-feedback-router.ts`。聊天内 companion stage ready 时，`src/chat/pet-chat-companion-stage-runtime-bridge.ts` 复用 `src/chat/pet-chat-action-runtime-adapter.ts` 直接驱动 embedded runtime，并在 trace 中记录 `targetWindow: "pet-chat"`；stage 不可用时，跨窗口 app event 与 main runtime adapter 复用 `src/chat/pet-chat-action-events.ts` 和 `src/chat/pet-chat-action-runtime-adapter.ts`。主窗口 bridge 在 shell handoff 状态为 `chatDocked` 时会记录 ignored trace，避免同一批 feedback 被两个 runtime 同时执行。聊天态用户 touch 由 companion stage host 按桌宠主体命中区域解析为 `pet-click.head` / `pet-click.body`，以 `user-touch` signal 进入同一个 runtime adapter / bridge，并在 trace 中记录 source window、target presence、trigger token、action token 与 runtime command result。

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

2026-09-12 代码复核：下列流程是应用级事件消费约定。SDK fallback 可以增量返回，但当前 native runner 先等待 `ai_complete_text_chat` 返回完整结果，再发出文本 delta；native 内部解析 SSE 不等于已向 WebView 实时推送。默认 responder 现已经过自有 `CompanionAgentBridge` 校验本轮身份和终态；native 实时增量、取消、跨请求失效仍由 [ZP-2026-0018](../../tasks/doing/ZP-2026-0018-companion-chat-foundation.md) 跟踪。

流式回复应同时服务聊天文本和桌宠生命感：

1. 用户发送消息后立即进入本地 thinking 生命周期，presence router 产生 thinking start signal；真实 AI Gateway `chat-started` 到达后用同一轮 id 去重。
2. 收到文本 delta 后，聊天 UI 逐步展示回复。
3. 首个文本 delta、`chat-completed` 或 `chat-failed` 结束本地 thinking 状态；presence adapter 会把 `presence-ended/thinking` 转成 scoped runtime stop，只在当前仍播放同一 `ai.presence.thinking` 绑定动作组时取消 thinking 并回到主线状态，避免 AI 已经吐字后桌宠继续思考。为了避免快响应模型让 thinking 姿态一闪而过，聊天 companion stage 与 main-window fallback 都会在 thinking start 被 runtime adapter 接受后保证约 700ms 最短可见时长；若 `ai.presence.thinking` 被禁用、绑定动作不可用或套组缺少 thinking 素材，则不进入延迟 stop，保持拒绝 / 静息回落语义。
4. 如果 assistant 回复中出现可信 emoji 情绪标记，或 provider 通过明确结构化通道给出情绪或动作建议，Gateway 将其规范化为应用级事件；普通文本关键词不参与推断。
5. 如果建议动作可用，runtime 触发短动作；不可用时回退到结构化 intent 中携带的 fallback emotion。
6. 结束后发送 `chat-completed`，桌宠回到 idle 或日常状态。

错误时也应走同一套事件：`chat-failed` + confused / sad 表现 + 可恢复提示，而不是只显示冰冷错误。

## Chat History Persistence

聊天历史持久化属于聊天 surface 的本地应用状态，不属于 provider stream、凭据边界或长期记忆系统。

当前聊天历史持久化已进入 `ConversationStore` typed API 路线：`src/chat/conversation-store.ts` 定义 Promise 型领域接口，聊天 UI 只通过会话、消息、附件、当前分支、active session 和消息搜索等领域操作读写历史，不直接访问 SQL。Tauri 环境默认使用 `src/chat/conversation-tauri-sqlite-store.ts` 经 native command 访问本机 SQLite；数据库文件位于 app local data 的 `chat/chat.sqlite`，schema / CRUD / search / active session marker 由 `src-tauri/src/commands/chat_database.rs` 负责。图片附件 metadata 存在 `chat_attachments`，文件保存在 app local data 的 `chat/attachments/<session-id>/...`，数据库只保存相对 `storage_ref` 和低敏 metadata，不保存用户原始绝对路径或 provider raw payload。聊天窗口的会话搜索会调用 `ConversationStore.searchMessages()` 查询本机消息内容命中，但搜索结果只用于会话列表定位和预览，不会把 provider raw payload、SQL 或数据库路径暴露给 UI。

会话自动标题也属于聊天历史持久化，不属于 runtime event stream。`chat_sessions` 保存 `title_source`、`title_generated_at`、`title_generation_model_id` 和 `title_generation_error_code` 这类 session-level 低敏 metadata；UI、fallback 标题和后台 title task 都只能通过 `ConversationStore.updateSessionTitle()` 条件写回，避免覆盖 `user-renamed` 标题。title task 可以在用户显式配置标题优化模型后读取当前可见链路的少量用户可见文本和图片数量摘要，但不会新增聊天消息、不会派发 `pet-emotion-suggested` / `pet-action-suggested`、不会触发 thinking presence，也不会保存 provider raw payload、完整请求 / 响应、trace raw payload、Authorization、API key、附件 data URL、`storage_ref` 或本机绝对路径。

开发者诊断只能通过窄 typed API 读取低敏聚合摘要。`ConversationStore.getAiFailureDiagnostics()` 和 native `chat_get_ai_failure_diagnostics` 只按脱敏 `errorCode`、`providerId`、`modelId`、`apiFormat` 汇总失败次数与最近发生时间；它不返回消息正文、会话标题、SQL、provider raw payload、Authorization、API key 或本机路径。用于展示错误状态且标记为 `includeInAiHistory: false` 的 assistant 错误消息仍可参与诊断统计，但不会重新进入模型上下文。聊天动作诊断导出可以把该聚合摘要放入独立 `chatFailures` 分组，与 action / presence trace 分组并列展示，避免把 provider 请求失败和桌宠动作链路失败混在同一 trace step 里。

受控 pet suggestion event 只能保存摘要。`chat_action_events` schema 与 `ConversationStore.appendActionEvent()` / `listActionEvents()` 记录 event kind、关联 session/message、action token、emotion、status、脱敏 error code 和时间字段。当前聊天 UI 在真实聊天生命周期接收 `pet-emotion-suggested` / `pet-action-suggested` 时会写入脱敏建议事件摘要；有 assistant 消息时关联 message，没有 assistant 消息时保存 session-level event。该表不承接通用 tool-call / tool-result 事件记录；后续若要补动作执行结果，也应只记录 accepted / fallback / rejected / failed 这类受控摘要。该表不得保存完整 `PetActionIntent`、provider 原始 tool payload、raw stream chunk、完整请求 / 响应 payload、Authorization、API key 或本机敏感路径。

旧 `src/chat/pet-chat-history-store.ts` 仍保留为 `z-pet.chat-history.v1` 兼容来源和 fallback adapter。启动默认聊天窗口时，`src/chat/conversation-local-storage-v1-migration.ts` 会 best-effort 读取并 sanitize 旧 localStorage snapshot，将 session、message、有效 `parentId`、有效 `currentMessageId`、active session 和低敏 metadata 导入 SQLite，并在 `chat_meta.chat_history_v1_imported_at` 写入导入 marker。导入失败不会阻断聊天窗口挂载；旧 localStorage key 暂不删除，以便回退和后续稳定期验证。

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
