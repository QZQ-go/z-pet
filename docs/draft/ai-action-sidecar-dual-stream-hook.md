# AI 动作 Sidecar 双流 Hook 草案

> 类型：draft
> 创建日期：2026-05-15
> 状态：讨论中
> 背景：当前 AI 表情 / 动作建议主要随回答流通过 provider tool/function calling 产生，用户担心它影响回答及时性和自然度。

## 问题

当前聊天链路中，回答模型可以在同一轮流式回复里产生文本 delta 和 `suggest_pet_action` tool-call。AI Gateway 会把 provider 原始 tool-call 规范化为 `PetActionIntent`，再交给 dispatcher、trigger binding 和 runtime 裁决执行。

这条路径的安全边界清晰，但可能带来体验风险：

- 模型需要同时决定“怎么回答”和“是否触发表情”，可能增加首字延迟；
- 不同 provider 对 tool-call streaming 的支持不一致，有些会等参数完整后才发出工具事件；
- tool schema 会占用模型注意力，少数模型可能为了工具调用影响回答自然度；
- 表情是高时机敏感能力，晚于文本明显出现时会削弱桌宠的生命感。

## 目标

- 让桌宠表情 / 低风险动作更快出现；
- 保持回答模型专注自然语言回复；
- 保留“AI 只能建议，应用负责裁决和执行”的现有安全边界；
- 不让任何并行链路绕过 `PetActionIntent`、dispatcher、scheduler、orchestrator 或 runtime adapter；
- 允许通过开关或实验配置评估成本、延迟和误触发率。

## 非目标

- 不废弃当前 provider tool/function calling 路线；
- 不让 sidecar 直接操作 DOM、素材路径、Tauri command、窗口或套组配置；
- 不把普通 assistant 文本关键词扫描作为表情判断主路径；
- 不要求所有 provider / route 都立即支持双流；
- 不把高风险能力纳入自动 sidecar 触发范围。

## 推荐方向

引入一个低延迟动作 sidecar。用户消息到来时，同时启动两个模型请求：

```text
User message + conversation context
  -> Answer Stream LLM
      -> text delta / final assistant reply

User message + compact action context
  -> Action Sidecar LLM
      -> PetActionIntent | null
      -> Pet Action Dispatcher
      -> Scheduler / Orchestrator / Runtime
```

回答流只负责对用户说话。sidecar 只负责判断本轮是否应触发一个低风险表情或短动作，并输出 provider-neutral 的应用级动作意图。

sidecar 输出示例：

```json
{
  "schemaVersion": 1,
  "source": "structured-output",
  "reason": "user-message",
  "actionToken": "expression-happy",
  "emotion": "happy",
  "interruptPolicy": "if-idle",
  "confidence": 0.78
}
```

应用仍然必须补齐当前 `conversationId`、`suiteId` 等运行时上下文，并把结果交给 dispatcher 校验。sidecar 的输出不能被视为 runtime command。

## 为什么不直接替换当前 Tool-call

当前 tool-call 路线仍有价值：

- 它与 assistant 最终回复同源，更适合表达“我正在做这个动作”的语义一致性；
- provider-native tool calling 能给出较稳定的结构化参数；
- 现有 `PetActionIntent`、dispatcher、trigger binding 和 runtime adapter 已经围绕这条边界落地；
- 对只支持单请求的 provider、低成本配置或兼容模式，当前路线仍是最简单的实现。

因此推荐把 sidecar 作为增强来源，而不是替代来源。长期动作来源可以并存：

```text
llm-tool-call      -> PetActionIntent
structured-output  -> PetActionIntent
action-sidecar     -> PetActionIntent
local-rule         -> PetActionIntent
mcp / external     -> PetActionIntent
```

如果未来要在类型上显式区分 sidecar，可以给 `PetActionIntentSource` 新增 `"action-sidecar"`；如果不想扩大来源枚举，也可以先归入 `"structured-output"`，并通过日志 metadata 标记 route。

## Token 和成本判断

双流并不应被理解成“有缓存所以 token 消耗不变”。

更准确的判断是：

- 历史对话、persona 等共享前缀可能命中 prompt cache，但通常只是折扣，不是免费；
- sidecar 的 system prompt、输出约束和可用动作目录可能与回答流不同，缓存共享范围有限；
- 请求数、rate limit、最小计费、网络连接、失败重试和少量输出 token 都会增加真实成本；
- 即使金额接近不变，工程复杂度、时序协调和观测需求也会增加。

为了降低成本，sidecar 不应默认携带完整长上下文。更合适的输入是：

- 桌宠 persona 的压缩行为摘要；
- 当前用户消息；
- 最近少量对话轮次；
- 当前 active suite 可触发的低风险 action token / action catalog；
- 当前 runtime 状态摘要，例如是否空闲、最近触发过什么、是否处于冷却。

## 运行策略

建议初版采用保守策略：

1. 用户发送消息后立即并行启动回答流和 sidecar；
2. sidecar 使用更小、更快或更便宜的模型；
3. sidecar 超时阈值控制在约 500-800ms，超时即放弃本轮动作；
4. sidecar 只能输出一个动作建议或 `null`；
5. dispatcher 继续执行 allowlist、禁用开关、fallback、冷却和可用性判断；
6. 如果回答流稍后也产生 tool-call，应用按最近触发记录去重或降级；
7. 不因为 sidecar 失败、超时或被拒绝而阻塞用户回答。

## 冲突与去重

双流会引入新的时序问题，需要明确裁决规则：

- sidecar 先触发表情后，回答流又产生同类 tool-call：应忽略后者或延长冷却；
- sidecar 触发的动作与回答内容相反：应依赖高置信度阈值、保守 prompt 和低风险动作范围降低概率；
- 用户明确要求某个动作，而 sidecar 判断 `null`：回答流 tool-call 或本地显式命令仍可触发；
- runtime 当前不允许打断：dispatcher / scheduler 应拒绝、延迟或降级，而不是强制执行；
- 连续多轮短消息：需要最近触发记忆和 per-token 冷却，避免频繁跳动。

## 可观测指标

是否默认启用 sidecar 应基于数据判断，至少记录：

- 回答首字延迟；
- sidecar 首个有效意图延迟；
- 动作实际开始播放延迟；
- sidecar 超时率；
- dispatcher accepted / fallback / rejected 比例；
- 与回答流 tool-call 的重复率；
- 用户手动关闭或禁用 AI 表情的比例；
- 单轮平均额外成本和失败重试次数。

## 需要后续决策

- sidecar 是否使用独立模型配置，还是复用当前聊天模型；
- sidecar prompt 是否暴露完整 action catalog，还是只暴露低风险静态 token；
- `PetActionIntentSource` 是否新增 `"action-sidecar"`；
- native provider route 如何并发两个请求并共享 credential boundary；
- Tauri command / TypeScript fallback / AI SDK fallback 是否共用同一套 sidecar runner；
- sidecar 结果是否写入聊天事件流，还是只进入动作事件日志；
- sidecar 与动态 AI 可触发动作目录草案如何合并。

## 提升路径

如果该方向确认，应拆分提升到：

- `docs/product/AI桌宠聊天产品说明.md`：补充“低延迟表情 sidecar”作为可选体验策略；
- `docs/architecture/ai/ai-pet-action-intents.done.md`：补充 sidecar 来源、超时、去重和 dispatcher 入口边界；
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：明确 sidecar 事件是否进入聊天事件流；
- `docs/development/`：形成实验开关、实现波次、测试矩阵和观测指标。
