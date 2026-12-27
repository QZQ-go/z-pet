# AI Pet Action Intents

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-27（快捷回复按自然段保持说话姿态）
> 更新触发：AI tool-call 可建议的表情 action token、emoji 情绪路由、聊天 lifecycle presence 与 suite-scoped trigger binding 映射变化

## 职责

`AI Pet Action Intents` 定义 AI 聊天如何长期、受控地驱动桌宠表情和动作组。本文只约束动作建议进入桌宠 Runtime 的路径，不定义桌宠助理的文件、命令、生成或安装权限；后者见[桌宠助理产品说明](../../product/桌宠助理产品说明.md)与 [ADR 0004](../../KB/decisions/0004-companion-assistant-workspace-and-permissions.md)。

它的核心结论是：**内部以 provider-neutral 的应用级动作意图作为主干；AI Gateway 可以在内部使用模型原生 tool/function calling、结构化 JSON 或 assistant emoji 情绪标记，但 Pet Runtime 不消费 provider 原始工具调用或聊天文本；MCP 只作为未来外部 agent 的适配边界，不作为第一阶段内部运行时协议。**

本文回答：

- LLM 如何表达“我想让桌宠做一个动作”；
- 这类表达如何进入 `AI Gateway`、`Pet Action Dispatcher`、`Scheduler`、`Orchestrator` 和 `Runtime`；
- MCP、OpenClaw 或其他外部 agent gateway 应放在哪一层；
- 哪些能力可以让模型建议，哪些能力必须留给本地规则裁决。

## Product Source

产品层事实来源是 `docs/product/AI桌宠聊天产品说明.md`。

第一阶段产品路线是 `LLM chat + 受控桌宠情绪 / 动作能力`。AI 聊天应服务于“这只桌宠有生命感”，而不是把 `z-pet` 默认改造成通用 agent 平台。

因此，第一阶段不默认绑定 OpenClaw、MCP server 或完整外部 agent gateway。外部 agent 集成可以作为后续高级模式，但不能阻塞基础聊天和受控动作表现成立。OpenClaw 的 `SOUL.md` / persona 注入经验可作为 `ai-pet-persona.done.md` 的参考，但不改变本文的动作意图链路。

## Route Decision

长期路线固定为下面这条链路：

```text
LLM / Provider
  -> AI Gateway
  -> AiChatEvent / PetActionIntent
  -> Pet Action Dispatcher
  -> Pet Scheduler / Pet Orchestrator
  -> Pet Runtime
```

其中：

1. `AI Gateway` 是唯一理解 provider tool/function calling、structured output、provider stream 或外部 agent payload 的模块。
2. `PetActionIntent` 是 provider-neutral 的内部动作意图，只表达“建议桌宠表达什么”，不表达 provider 原始 payload。
3. `Pet Action Dispatcher` 负责把动作意图转成 runtime-facing 请求，并做 allowlist、降级、冷却、优先级和可执行性预检查。
4. `Pet Scheduler` 继续负责时机、持续时间、抢占和切换资格。
5. `Pet Orchestrator` 继续负责语义到动作组、过渡计划和回退上下文。
6. `Pet Runtime` 继续只执行已经受控、已裁决的 runtime command / transition plan，不解析 AI provider 或 MCP 协议。

一句话规则：**AI 可以建议动作，应用决定是否执行；外部协议可以适配进来，但不能变成运行时内部总线。**

## Why MCP Is Not the Internal Protocol

MCP 适合连接外部 AI 应用、agent host 与本地能力。它有工具列表、schema、生命周期、能力协商和跨 host 生态，适合作为 `z-pet` 面向外部 agent 的高级集成边界。

但桌宠聊天中的表情 / 动作组触发是高频、本地、低延迟、强 UI 状态相关的运行时能力。如果第一阶段把内部动作调度 MCP 化，会带来不必要的复杂度：

- 内部每次表情动作都要经过 client/server/transport 心智；
- 工具发现、外部连接配置、协议版本和连接生命周期会进入基础聊天路径；
- 本地 server 的安全面扩大，后续还需要处理命令执行、网络暴露或 sandbox 策略；
- Pet Runtime 容易被迫理解外部 agent 协议，破坏现有边界。

因此，MCP 的长期位置是：

```text
External Agent / MCP Host
  -> z-pet MCP Adapter
  -> PetActionIntent
  -> Pet Action Dispatcher
  -> Scheduler / Orchestrator / Runtime
```

MCP adapter 只能把外部 tool call 转换为同一套 `PetActionIntent`，不能绕过 dispatcher、scheduler 或 orchestrator 直接操作 runtime、DOM、素材路径、套组数据或 Tauri 窗口能力。

## Provider Tool Calling Strategy

模型原生 tool/function calling 适合放在 `AI Gateway` 内部，用来让模型产生结构化动作建议。通用 provider-native action policy 仍默认关闭；Pi 执行层只在 macOS debug、`pet-chat` owner、显式 Pi 和 `--pi-pet-feedback` 同时满足时注册同名语义工具。该窄门控不改变其他 provider 的默认行为。

不同 provider 的形式可以不同：

- OpenAI / OpenAI-compatible：function / tool call；
- Anthropic：`tool_use` / `tool_result`；
- Gemini：function declaration / function response；
- 不支持工具调用的 provider：structured JSON side-channel 或后置 intent classifier。

但下游看到的必须一致：

```text
provider-specific tool payload
  -> AI Gateway adapter / transform
  -> PetActionIntent or AiChatEvent
```

禁止让 `Pet Runtime`、`Control Surface`、`Action Editor` 或桌宠套组直接依赖 provider 私有字段、tool call id、raw arguments、SDK chunk 或 Authorization 信息。

当前 native adapter 已把 OpenAI Responses、OpenAI-compatible chat-completions、Anthropic Messages API 和 Gemini GenerateContent 的工具结构分别转换为同一个内部动作建议。Anthropic 路线只在 `src-tauri/src/commands/ai.rs` 内部处理 `tools[].input_schema`、`tool_use.input` 和 stream 中的 `input_json_delta`；Gemini 路线只在同一 native command 内部处理 `tools[].functionDeclarations` 与 `functionCall.args`。这些 provider tool id 或原始 payload 都不会传给 TypeScript runtime。

## Current Tool-call Action Tokens

当前 `suggest_pet_action` tool-call 只开放已经在 dispatcher、runtime 和动作编辑 trigger binding 中落地的低风险动作 token：

- `feedback-head-pat`
- `feedback-shy`
- `free-activity`
- `expression`
- `expression-singing`
- `expression-crying`
- `expression-angry`
- `expression-happy`
- `expression-sleepy`
- `expression-smug`
- `expression-confused`

这些 token 是应用级语义，不是 provider tool id、素材路径、CSS 动画名或 Tauri command 名。四个旧 `rest-*` token 已退役，不做 runtime alias；旧字符串仅可继续作为套组内不透明的组 ID。native / Pi allowlist 与当前 capability registry 对齐；provider 外层 schema 不改变内部动作能力。

`free-activity` 从当前套组的 `scheduler.free-activity` route 解析 single / pool 成员，不接受模型指定任意 group ID。AI 与自动调度共用 runtime 的 shuffle bag；只有 idle 且无菜单、拖拽或缩放编辑阻塞时才消耗一次候选。禁用或空池不进入可用能力目录，过期请求重新核对套组和组有效性。sleepy 不再回退到某个自由活动，历史聊天正文不重放执行。

明确的 `actionToken` 会先进入 dispatcher allowlist，再由主桌宠窗口的 runtime adapter 查询对应 `ai.action.*` suite-scoped trigger binding。`ai.action.expression`、`ai.action.expression-singing`、`ai.action.expression-crying`、`ai.action.expression-angry`、`ai.action.expression-happy`、`ai.action.expression-sleepy`、`ai.action.expression-smug` 和 `ai.action.expression-confused` 都可以被动作编辑重定向或设为 `null` 禁用；禁用后不会绕过 trigger binding 继续播放同名动作组。

emotion-only fallback 和 explicit `actionToken` 是两条不同入口。当前 suite-scoped emotion trigger 只稳定开放 `ai.expression.happy` 与 `ai.expression.shy`；`sleepy`、`confused`、`sad`、`neutral` 暂不新增长期 emotion trigger，仍走 dispatcher / adapter 的受控本地 fallback。`expression-smug` 暂不新增 `smug` emotion，只能通过 explicit `actionToken` 或用户绑定到其他触发入口来触达。

聊天 lifecycle presence 是另一条本地反馈入口，不属于 provider tool-call action token。当前开放 `ai.presence.thinking` 与 `ai.presence.working`，分别默认绑定 `feedback-thinking` 与 `working`。thinking 由本地等待回复触发；working 只由 provider-neutral 工作 execution lifecycle 触发。两者都可以重绑或设为 `null`，禁用后 adapter 记录受控 rejected，聊天和工具继续；working 只使用明确 play / stop，不使用 toggle。

Pi 的 `suggest_pet_action` 与文件工具预算独立，一轮最多调用一次。worker 只接受固定 action token 与受界限的 emotion、intensity、duration、interrupt policy、fallback emotion、confidence；未知字段、未知 token 和越界值在 worker / native 协议边界 fail closed。模型不能填写 conversation、message、suite 或 source，宿主统一补齐；工具结果只有固定 accepted / rejected，不包含 Runtime 状态或原始 payload。

`ai-sdk-adapter-fallback` 当前按 route 保留结构化动作能力矩阵。OpenAI 官方 provider 与 OpenRouter fallback 的 route capability 为 `toolCalls: true`，但只有 product runtime policy 显式开启时才会向 AI SDK `streamText` 注入 `suggest_pet_action` tool，并只从 `fullStream` 中 `toolName === "suggest_pet_action"` 的 `tool-call.input` 复制应用级字段，输出同形 `pet-action-suggested`；`toolCallId`、`providerMetadata`、tool result、provider raw payload、credentials 和本机命令名都不能穿透到 `PetActionIntent`。Anthropic / Gemini 显式 SDK fallback 仍保持纯文本兼容，不解析 SDK tool events。

## Structured JSON and Classifier Fallbacks

`PetActionIntent` 不要求每个 provider 都支持原生 tool calling。

assistant emoji 情绪路由仍是无结构化建议时的 fallback。它和关键词 classifier 不同：emoji router 只把 assistant 可见回复中自然出现的少量 emoji 当作模型自愿给出的轻量情绪标记，例如 `😊`、`😢`、`😡`、`🤔`、`😴`，并把它们映射成低风险情绪或表情动作建议。

emoji route 必须遵守：

- 只消费 assistant 回复，不默认消费用户消息；
- 跳过代码块、inline code、引用和 emoji 列表说明；
- 整轮最多派发一次动作建议。完整窗按轮处理，桌面快捷台词另按自然段在本地选择表情。
- 只输出 emotion 或受控 action token，不输出素材路径、DOM selector、CSS animation 或 Tauri command；
- 用户通过 suite-scoped trigger binding 禁用或重定向 AI 表情入口时，emoji route 不能绕过。

快捷回复在桌面播放时，主窗按口述自然段调用同一受控 emoji 路由，每段最多取一个信号。段尾标记从首泡生效。代码、引用、表格、示例列表、链接目标和截断掉的内容不参与选择。整轮的 emoji 建议不叠加。无段号的合法结构化建议仅在最后一个口述段优先尝试一次。若不可用，再尝试该段的 emoji、普通说话姿态和本宠待机。

表情经当前套组的动作入口解析，尊重禁用与重定向。成功播放的 emoji 在不同回复间冷却 3 秒。同一条快捷回复可在相邻自然段切换表情，连续命中同一目标时保持。该过程不增加模型工具或请求。详见[桌面播放](./conversation-execution-lifecycle.done.md#快捷回复的桌面播放)。

低风险情绪和轻量动作可以通过结构化 JSON side-channel 表达，例如在一轮回复旁边附带情绪、强度和动作建议。这类输出适合：

- `happy`、`shy`、`confused`、`sleepy` 等情绪；
- 眨眼、轻晃、短暂注意到用户等低风险表现；
- provider 不支持工具调用时的兼容路径。

本地 intent classifier 只作为后续可选研究方向，当前不作为已落地兜底。若未来重新引入，不能用普通聊天文本关键词直接猜情绪或动作；必须能处理否定、反讽、引用和上下文歧义，并且默认低于 provider-native tool calling 或 structured side-channel。

- 可以从明确的本地运行时状态、错误类别或用户显式控制输入中生成低风险表现；
- 不应从 assistant 普通回复文本中扫 “开心 / 害羞 / 摸头” 之类关键词来补情绪或动作；emoji 情绪标记是单独的受控轻量通道；
- 必须降噪，避免模型或本地规则过于频繁触发表现。

这些 fallback 仍必须输出同一套内部意图或应用级事件，不应绕过 dispatcher。

本地 lifecycle presence 不从 assistant 文本或 emoji 推断情绪。round reducer 消费 chat 与 execution 应用事件，按 `working > thinking > expression > idle` 协调 active execution 集合、presence lease 与唯一最终表情。结构化建议优先于 emoji；完成前只排队，成功终态先结束 presence 再派发，失败或取消直接丢弃。它不依赖 provider-specific reasoning / thinking chunk，也不受 assistant emoji 冷却影响。

## Intent Shape

`PetActionIntent` 是架构概念，当前已经落地最小 TypeScript contract。长期上它应继续只携带语义字段，例如：

```ts
type PetActionIntent = {
  schemaVersion: 1
  conversationId: string
  suiteId: string
  source: "llm-tool-call" | "assistant-emoji" | "structured-output" | "classifier" | "mcp" | "local-rule"
  reason: "user-message" | "assistant-reply" | "provider-error" | "external-agent" | "local-context"
  actionToken?: string
  emotion?: "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
  intensity?: "low" | "medium" | "high"
  durationHintMs?: number
  interruptPolicy?: "never" | "if-idle" | "if-lower-priority"
  fallbackEmotion?: "happy" | "sad" | "shy" | "confused" | "sleepy" | "neutral"
  confidence?: number
}
```

字段含义：

- `actionToken` 指向受控动作语义或动作组候选，不是素材路径、CSS class 或 DOM selector；
- `emotion` 是可降级的情绪语义，缺少动作素材时优先回退到它；
- `durationHintMs` 只是建议，最终持续时间仍由 scheduler / runtime 控制；
- `interruptPolicy` 只是意图侧偏好，真正能否打断由 scheduler 裁决；
- `source` 用于日志和调试，不代表来源拥有更高执行权；助理工具的执行范围由 ADR 0004 定义，不从动作意图来源推导。

禁止字段：

- provider 原始 JSON；
- API key、token、header 或请求体；
- 本机文件路径；
- 图片 URL 或 asset store 私有路径；
- DOM selector、CSS animation 名、Tauri command 名；
- 可直接写入套组、偏好设置或动作组配置的 patch。

## Dispatcher Boundary

`Pet Action Dispatcher` 是 AI / 外部 agent 动作意图进入桌宠运行时前的受控门。

它应负责：

- 校验 `PetActionIntent` schema 版本；
- 校验 `actionToken` 是否在当前套组或系统 allowlist 中；
- 把不可用动作降级为 `fallbackEmotion`；
- 应用冷却时间、频率限制和禁用开关；
- 根据 allowlist、冷却、禁用绑定和当前 runtime 状态决定是否接受或降级动作建议；
- 把可执行意图转成 `PetOrchestratorIntent`、runtime command 或等价 runtime-facing signal；
- 记录可审计的调用日志，例如来源、原因、动作、是否执行、是否降级。

它不应负责：

- 解析 provider stream；
- 管理 API key；
- 直接操作 DOM；
- 直接改写动作组配置；
- 直接决定最终素材；
- 绕过 scheduler 的抢占资格裁决。

从现有代码边界看，dispatcher 应位于 `AI Gateway / Control input` 与 `pet-orchestrator.ts` 之间，而不是放进 `pet-runtime-renderer.ts`、`pet-image-manager.ts` 或 `pet-appearance.ts`。

## Runtime Mapping

动作意图进入运行时前必须经过下面的裁决链：

| 层 | 负责什么 | 不负责什么 |
| --- | --- | --- |
| `AI Gateway` | provider 输出规范化、tool calling / structured JSON / assistant emoji signal / 外部 adapter 适配 | 执行动作、改 DOM、改套组、扫描普通文本关键词猜表现 |
| `Pet Action Dispatcher` | allowlist、降级、冷却、风险分层、转 runtime-facing intent | provider 协议、素材解析、最终抢占裁决 |
| `Pet Scheduler` | 时机、持续时间、是否允许打断 | 选择具体素材或 provider 解析 |
| `Pet Orchestrator` | 选择动作组、组织过渡和回退上下文 | 定时器生命周期、图片路径解析 |
| `Pet Runtime` | 执行已裁决的状态与动作表现 | AI 协议、外部 agent 协议、凭据 |

运行时必须允许拒绝、延迟或降级动作建议。`pet-action-suggested` 不能被理解成“立即执行命令”。

## Risk and Permission Model

本节的动作范围只适用于 `PetActionIntent` / `suggest_pet_action`。它不是助理工具的权限策略，也不把文件、命令或安装概括为聊天中的默认禁用能力。动作建议按其对桌宠 Runtime 的影响受限：

| 风险级别 | 示例 | 默认策略 |
| --- | --- | --- |
| 低风险 | 表情、眨眼、轻晃、短促开心 / 害羞反馈 | 可由明确结构化建议触发，但需冷却和 fallback |
| 中风险 | 长动作、打断当前动作、明显吸引注意的表现、较长音效 | 需要更严格 allowlist、频率限制或用户开关 |
| 不由动作意图表达 | 文件读写、安装素材包、运行本机命令、修改套组配置 | 不进入 `PetActionIntent`；助理工具按 ADR 0004 的用户请求范围与原生执行边界处理 |

动作意图只接受已经登记的动作 token 和情绪，并继续受调度时机、冷却、禁用绑定与 fallback 规则约束。它不会启动其他桌宠助理工具。

## Schema and Versioning

内部动作意图应拥有自己的业务 schema 版本，不应依赖 provider tool schema 或 MCP 协议版本来表达业务兼容性。

长期规则：

- `PetActionIntent.schemaVersion` 表达 z-pet 内部动作意图版本；
- provider adapter 可以有各自 tool schema，但只能在 AI Gateway 内部存在；
- MCP adapter 可以有 MCP tool schema，但必须转换成当前内部 schema；
- 动作组 id、情绪 token、风险等级和 fallback 规则应由应用内 registry / contract 管理；
- 数据结构演进遵守 [ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md)：旧套组先备份再离线升级，旧动作 token 明确拒绝，不由 provider adapter 暗藏转换。

## Current Scope

当前稳定目标：

- 聊天过程中表现 thinking、emotion 和少量短动作；
- 通过 `AiChatEvent` / `PetActionIntent` 输出受控建议；
- 缺少动作素材时回退到相近 emotion；
- 不让 LLM 直接新增、删除、重命名或改写动作组；
- 不把 MCP / OpenClaw 作为普通用户默认前置依赖。

当前代码已落地的最小切片：

- `src/ai/ai-chat-events.ts` 定义最小 `PetActionIntent` 与 `pet-action-suggested` 事件；
- `src/ai/ai-gateway.ts` 可以消费 assistant emoji 情绪标记和 provider-native 动作建议；当前不通过扫描 assistant 普通文本关键词生成情绪或动作建议兜底，emoji route 作为独立受控 signal 接入；
- `src/ai/pet-action-dispatcher.ts` 对动作意图做 allowlist、fallback 和 reject 裁决，并在回调前净化为 canonical intent；
- `src/chat/pet-chat-presence-feedback-router.ts` 把 chat 与 execution lifecycle 整理成 round-scoped thinking / working signal 和唯一 queued expression；
- `src/chat/pet-chat-app.ts` / `src/chat/pet-chat-bootstrap.ts` 只透传动作建议和 presence feedback 回调，不直接执行动作；聊天 UI 会把真实 `pet-emotion-suggested` / `pet-action-suggested` 保存为脱敏 action event 摘要，但不保存完整 `PetActionIntent` 或 provider raw payload；
- `src/chat/pet-chat-action-events.ts` 把聊天与快捷输入窗口的 `pet-action-suggested` 和 presence feedback 通过签名事件定向传到桌宠主窗口；
- `src/chat/pet-chat-action-runtime-adapter.ts` 把 accepted action token 转成 `play-action-group`；thinking / working 查询各自 presence trigger，start 捕获精确 action group / token，end 对同一目标发 `stop-action-group`；
- `src/runtime/pet-runtime.ts` 通过 `play-action-group` command 播放受控动作组或表情动作组，并在短暂表现后回到主线状态。

当前已经落地 OpenAI-compatible Responses / chat-completions、Anthropic Messages API 与 Gemini GenerateContent 的 provider-native parsing 切片，以及 Pi debug `suggest_pet_action` 闭环和最小脱敏建议事件摘要；通用 provider-native action tool-call 运行时仍默认 disabled。这个限制只约束桌宠动作建议，不影响按 ADR 0004 提供的桌宠助理工具。尚未落地：structured JSON side-channel、MCP / OpenClaw adapter 与更完整的执行结果审计日志。

## Future Extensions

后续可以在同一主干上扩展：

- 更完整的 provider-native tool calling adapter；
- suite-scoped persona / prompt 对动作偏好的影响；
- AI 常用情绪到动作组的套组级映射；
- 可选 MCP server，把 `list_pet_capabilities`、`trigger_pet_action_group`、`set_pet_expression` 暴露给外部 agent；
- OpenClaw adapter，把外部 gateway 请求转换成 `PetActionIntent`；
- 更清楚的动作建议调用日志。

这些扩展都必须复用同一套受控意图和 dispatcher，不应另起一套能绕过 runtime 规则的外部控制通道。

## Non-goals

本文档不定义：

- 具体聊天窗口 UI；
- 具体动作素材、图片文件或 CSS keyframes；
- MCP server 的完整实现细节；
- OpenClaw adapter 的具体协议；
- 长期记忆、persona prompt 或模型设置 UI；
- 让 LLM 自动编辑、创建或删除套组数据；
- 任意本机命令、浏览器自动化、文件系统工具或系统级 agent 权限。

## Invariants

长期维护时必须守住以下规则：

- AI Gateway 是唯一 AI / provider / tool calling 解析边界；
- Pet Runtime 不消费 provider 原始 stream、tool payload 或 MCP request；
- AI 只能建议动作，不能直接执行动作；
- 所有动作建议必须经过 dispatcher、scheduler 和 orchestrator 的受控链路；
- 本地 lifecycle presence 可以绕过 provider tool-call policy，但不能绕过 suite-scoped trigger binding、可执行 action-group 集合或 runtime duration；
- MCP 是未来外部集成 adapter，不是内部 runtime bus；
- 缺少素材或动作不可用时优先降级，不阻塞基础聊天；
- LLM 不得改写动作组配置、套组数据、应用设置或行为主线。

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/runtime/pet-orchestrator-design.done.md`
- `docs/architecture/runtime/pet-scheduler-design.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
