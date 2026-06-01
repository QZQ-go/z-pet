# AI Chat Presence Feedback Routing Roadmap

> 类型：development task plan
> 创建日期：2026-06-01
> 状态：done
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/runtime/pet-runtime.done.md`

## 背景

`AI Chat Emoji Emotion Routing` 已经让 assistant 回复中自然出现的 emoji 可以触发桌宠表情。这个方向解决的是“模型明确表达情绪时，桌宠如何跟随表达”的问题。

但普通聊天里，很多回复本身并不会携带明确情绪。此时如果桌宠完全没有可见反馈，用户会感到聊天窗口和桌宠运行时仍然是两套东西：文字在动，但桌宠没有参与感。

因此需要补一条更基础的生命感反馈路线：**让桌宠在聊天生命周期中至少有反馈**。这条路线不负责猜测文本情绪，而是消费确定的本地聊天状态，例如开始请求、模型 thinking、开始流式输出、完成和失败。

第一版优先落地“大模型 thinking 时的思考动作反馈”；其他生命周期行为先建立受控反馈槽和代码边界，具体产品表现后续再定。

## 产品判断

聊天中的生命感应分成两层：

- 情绪反馈层：来自 assistant emoji、结构化动作建议、未来 tool-call / structured output 等明确情绪或动作信号；
- 生命感反馈层：来自本地聊天生命周期，表达“桌宠正在参与这轮对话”，即使本轮没有明确情绪。

这意味着：

- 不要求模型每句话都带 emoji；
- 不扫描普通文本关键词来猜情绪；
- 不把 thinking、streaming、completed 误当成情绪；
- 桌宠可以在无情绪回复中保持轻量参与感，例如思考、注意到用户、短暂确认；
- 所有反馈仍必须经过 dispatcher / trigger binding / runtime command 或等价受控边界，不能由聊天 UI 直接操作 DOM 或素材。

## 当前决策

MVP 前新增 `AI chat presence feedback` 路线：

- 第一版只承诺 thinking 可见反馈；
- 为其他聊天生命周期预留反馈槽，但不急着定义最终表现；
- thinking 反馈来源是本地 `chat-started` 到首个 assistant 输出 / completed / failed 之间的状态，而不是 provider-specific reasoning / thinking 字段；
- thinking 反馈不应依赖 assistant 回复里是否有 emoji；
- thinking 反馈不应被 tool-call runtime policy 禁用开关拦截；
- 如果当前套组缺少对应动作或用户禁用对应触发入口，聊天应继续完成且桌宠安全无响应。

## 目标

- 用户发出消息后，桌宠能进入可见的思考反馈；
- thinking 反馈与 emoji 情绪反馈互补，而不是互相替代；
- 思考动作复用现有 runtime 动作组 / trigger binding / duration / fallback 边界；
- 后续可扩展 streaming / completed / failed 等反馈槽，但第一版不把这些槽的产品形态写死；
- 保持 AI Gateway、Chat UI、Pet Runtime 的边界清晰。

## 非目标

- 不解析 assistant 普通文本关键词；
- 不根据 provider 私有 reasoning / thinking chunk 直接驱动桌宠；
- 不要求模型为了触发表现额外输出隐藏 token、特殊标记或 emoji；
- 不在第一版新增复杂状态机、长时待机主线或多段连续表演；
- 不让聊天 UI 绕过 runtime 直接改图片、CSS class、DOM selector 或素材路径；
- 不在第一版为所有生命周期槽设计完整视觉产品形态。

## 推荐链路

```text
Chat lifecycle event
  -> Presence Feedback Router
  -> local PetActionIntent or runtime trigger request
  -> Pet Action Dispatcher / runtime adapter
  -> suite-scoped trigger binding / fallback action group
  -> Pet Runtime
```

第一版的关键链路是：

```text
chat-started
  -> thinking presence signal
  -> ai.presence.thinking trigger binding
  -> play-action-group
  -> Pet Runtime temporary action
```

如果实际实现选择不新增 `PetActionIntent`，而是在 chat runtime adapter 内把 `chat-started` 转换成 runtime command，也必须保留同等约束：

- 只能触发受控 action token / action group；
- 必须尊重 trigger binding 的 `null` 禁用；
- 必须尊重 available action modes；
- 不得绕过 runtime duration、return-to-idle 和 scheduler interrupt 规则。

## Presence 反馈槽

第一版建议定义小而稳定的槽位语义，但只产品化 thinking：

| Slot | Source lifecycle | MVP status | Suggested fallback |
| --- | --- | --- | --- |
| `thinking` | `chat-started` 后等待 assistant 输出 | implement | `expression-confused` 或可配置 thinking action group |
| `replying` | 首个 `chat-text-delta` 后 | placeholder | 待定 |
| `acknowledge` | `chat-completed` 且本轮没有情绪 / 动作 | placeholder | 待定 |
| `failed` | `chat-failed` | placeholder / align existing error emotion | `expression-confused` 或 `expression-crying` |

说明：

- `thinking` 是聊天等待状态，不等于 provider reasoning 能力；
- `replying` 可以后续承接“正在说话 / 正在回应”的轻量表现；
- `acknowledge` 用于无情绪回复后的中性确认，但第一版只预留槽，不定义动作；
- `failed` 已在产品和架构文档中有困惑 / 委屈方向，后续可以在本路线或错误体验路线中衔接。

## Trigger binding 建议

为避免把 thinking 硬编码到某个现有动作，建议新增 suite-scoped trigger token：

```text
ai.presence.thinking
```

默认绑定建议先保守：

- 第一版默认绑定到稳定可播放的短动作组 `expression-confused`；
- 如果后续动作编辑中存在更明确的 thinking action group，可切换默认绑定；
- 如果用户把 `ai.presence.thinking` 设为 `null`，聊天不应绕过禁用继续播放 thinking；
- 如果目标动作组缺失，允许降级为无响应，不阻断聊天。

暂不建议第一版新增 `ai.presence.replying`、`ai.presence.acknowledge` 等 trigger binding。它们可以先作为内部 slot enum / router result 保留，等产品形态稳定后再暴露给动作编辑。

## Thinking 行为规则

第一版 thinking 反馈建议遵守：

- 触发时机：用户消息进入 responder 并产生 `chat-started` 后；
- 结束时机：收到首个 `chat-text-delta`、`chat-completed` 或 `chat-failed` 后；
- 最短可见性：如果模型很快返回，可以允许 thinking 短暂出现，或直接由 runtime duration 自然结束；具体取舍在实现时用测试固定；
- 最长持续：不应无限停留；如果模型长时间无输出，runtime action duration 到期后可回 idle，后续是否续播 thinking 留到后续波次；
- 抢占：明确情绪 / 动作建议到来时，可以打断 thinking；
- 冷却：thinking 不应和 assistant emoji 共用冷却；如果同一轮重复收到 `chat-started`，应按会话轮次去重；
- 失败：`chat-failed` 应结束 thinking，并允许后续错误反馈槽处理。

## 分波次实现

### 波次 0：文档与路线收口

状态：done。

目标：

- 新增本 development roadmap；
- 明确 emotion routing 与 presence feedback 的分工；
- 明确第一版只承诺 thinking 可见反馈，其他反馈槽只预留代码边界。

验收：

- `docs/development/README.md` 将本路线列入 Done；
- 本文能解释为什么不靠 prompt 强迫 emoji，也不扫普通文本关键词。

### 波次 1：Presence router 与 contract

状态：done。

目标：

- 新增轻量 presence feedback contract，例如 `AiChatPresenceSlot = "thinking" | "replying" | "acknowledge" | "failed"`；
- 提供纯函数或小型状态机，把 `AiChatEvent` 序列转换成受控 presence signal；
- 第一版只让 `thinking` 产生可执行信号，其余 slot 返回 placeholder / ignored；
- 通过测试固定同一轮 thinking 只触发一次、首个输出 / completed / failed 会结束 thinking 状态。

验收：

- 覆盖 `chat-started -> thinking`；
- 覆盖 `chat-started -> chat-text-delta` 结束 thinking；
- 覆盖 `chat-started -> chat-failed` 结束 thinking；
- 覆盖无重复触发和跨轮重新触发；
- 不依赖 DOM、provider runner 或 runtime。

落地：

- 新增 `src/chat/pet-chat-presence-feedback-router.ts`，用小型 state machine 将 `chat-started`、首个 `chat-text-delta`、`chat-completed`、`chat-failed` 转为 thinking presence start / end signal；
- 第一版只让 `thinking` 产生可执行 start signal；`replying`、`acknowledge`、`failed` 仍作为 slot 语义保留，不直接产品化；
- 同一轮按 `conversationId + messageId` 去重，跨轮可以重新触发。

建议测试：

- `npx vitest run src/chat/pet-chat-presence-feedback-router.test.ts`

### 波次 2：Trigger binding 与 runtime adapter 接入

状态：done。

目标：

- 新增 `ai.presence.thinking` trigger token；
- 在 preferences / runtime projection / runtime contract 中投影为 runtime 可消费 binding；
- 默认绑定到保守可用的 thinking fallback；
- 新增 chat presence runtime adapter，或扩展现有 `pet-chat-action-runtime-adapter`，把 thinking presence signal 转成 `play-action-group`；
- 尊重 trigger binding `null` 禁用、available action modes 和动作组缺失降级。

验收：

- 默认配置下 `chat-started` 能触发 thinking runtime command；
- 用户禁用 `ai.presence.thinking` 后不触发 runtime command；
- 目标 action group 缺失时聊天继续，不抛错；
- thinking 不受 assistant emoji 冷却影响；
- 明确 emoji emotion action 可以打断 / 覆盖 thinking。

建议测试：

- `npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/state/pet-trigger-bindings.test.ts src/pet-app/runtime-projection.test.ts`

落地说明：

- 已新增 `ai.presence.thinking` trigger token；
- 默认绑定当前落到 `expression-confused`，因为它已经在 action editor / runtime 的短动作 contract 中稳定存在，比直接复用长期 `working` 状态更安全；
- runtime adapter 只从 `ai.presence.thinking` binding 解析 runtime command，尊重 `null` 禁用和 action availability，不走 assistant emoji 冷却。

### 波次 3：聊天 UI 生命周期接入

状态：done。

目标：

- 在真实聊天生命周期中消费 `chat-started` 并下发 thinking presence；
- 收到首个 `chat-text-delta`、`chat-completed` 或 `chat-failed` 时结束本轮 thinking 状态；
- 保持聊天 UI 只转发受控事件，不直接执行 DOM 动画；
- 如果本轮后续出现 emoji / action suggestion，继续走既有 emotion/action route。

验收：

- 用户发送消息后，即使 assistant 最终回复没有 emoji，桌宠也至少有 thinking 反馈；
- thinking 不会在同一轮中重复刷屏；
- `chat-failed` 不会让 thinking 残留；
- 现有 emoji 路由测试继续通过。

建议测试：

- `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts`

落地说明：

- `mountPetChatApp` 已在真实 responder event loop 中消费 presence router，并通过 `onPresenceFeedback` 向宿主转发 signal；
- `mountChatView` 会把 presence signal 作为 Tauri app event 转给主桌宠窗口；
- 主桌宠窗口的 chat runtime bridge 监听 presence event，并通过 `dispatchPetChatPresenceFeedbackToRuntime` 转成 `play-action-group` runtime command。

### 波次 4：长期文档回填

状态：done。

目标：

- 更新 `docs/product/AI桌宠聊天产品说明.md`，把“生命感反馈层”补入长期产品定义；
- 更新 `docs/architecture/ai/ai-chat-runtime-events.done.md`，明确 `chat-started` / thinking presence 与 emoji emotion routing 的边界；
- 如新增 trigger binding / runtime command，更新 `docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/runtime/pet-orchestrator-design.done.md` 和必要的 action authoring 文档。

验收：

- 长期文档不再只把无 tool-call 路线的反馈描述为 emoji；
- thinking presence 被表达为本地生命周期反馈，而不是文本情绪推断；
- development 文档状态按实现结果更新。

落地说明：

- `docs/product/AI桌宠聊天产品说明.md` 已补入本地生命周期生命感反馈和 `ai.presence.thinking` 套组入口；
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已补入 presence router、start / end 生命周期、runtime mapping 和 invariant；
- `docs/architecture/ai/ai-pet-action-intents.done.md` 已明确 `ai.presence.thinking` 不属于 provider tool-call action token，而是本地 lifecycle feedback；
- `docs/architecture/runtime/pet-runtime.done.md` 与 `docs/architecture/runtime/pet-orchestrator-design.done.md` 已补入 presence trigger binding 与 `play-action-group` 边界。

## 验收测试建议

- `npx vitest run src/chat/pet-chat-presence-feedback-router.test.ts`
- `npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts`
- `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-bootstrap.test.ts`
- `npx vitest run src/state/pet-trigger-bindings.test.ts src/pet-app/runtime-projection.test.ts`
- `npm run build`

如果某一波次只修改文档，至少检查相关文档 diff，不需要运行完整测试。

## 风险

- thinking 动作过重，会让每轮聊天都显得吵；
- 如果 thinking 与 emoji / explicit action 抢占关系不清，可能出现动作互相打架；
- 如果直接复用 `working`，可能和用户手动切换工作态的心智混淆；
- 如果新增太多 presence 槽并过早暴露给动作编辑，产品形态会膨胀；
- 如果把 provider-specific reasoning 当成第一版依赖，会破坏多 provider 的基础一致性。

## 后续扩展

- 为 `replying` 增加轻量“正在说话”表现；
- 为无情绪回复后的 `acknowledge` 增加短促中性确认；
- 允许套组级配置 presence slot -> action group；
- 将 provider reasoning / thinking metadata 作为诊断或高级体验增强，但不作为基础触发依赖；
- 把错误反馈槽与 product trust / recovery 体验路线合并设计。
