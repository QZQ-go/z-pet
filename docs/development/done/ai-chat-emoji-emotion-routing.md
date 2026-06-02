# AI Chat Emoji Emotion Routing Roadmap

> 类型：development task plan
> 创建日期：2026-05-27
> 状态：done
> 前置文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`

## 背景

项目已经接入了 provider-native `suggest_pet_action` tool-call 路线，并把它规范化为 `PetActionIntent` 后交给 dispatcher 和 runtime 执行。但产品侧观察到一个更重要的问题：普通聊天场景里，LLM 大多数时候没有必要再主动调用一次工具来表达情绪。

对模型来说，聊天时自然写出少量 emoji 比选择工具、组织 tool arguments、等待 tool-call 事件更符合语言生成习惯。对产品来说，`z-pet` 的上线重点是“这只桌宠可爱、有反应、有陪伴感”，而不是在第一版完整证明多 provider tool-call agent 能力。

因此，MVP 前的推荐路线是：**暂缓继续扩展 tool-call 表情动作主路径，优先实现 assistant 回复中的 emoji -> emotion -> pet expression 路由。**

这条路线不是关键词猜测。它只把模型自愿输出的 emoji 当作轻量情绪标记，并继续经过应用内受控规则、冷却、fallback 和套组动作绑定裁决。

## 产品判断

emoji 路由更贴近当前产品目标：

- 模型不需要知道 provider tool schema，也不需要额外发起 tool call；
- 多 provider / 多请求格式下都能成立，只要能产生文本回复；
- system prompt 只需要轻量鼓励“情绪明显时自然使用少量 emoji”；
- 用户感知到的是桌宠自然地随语气变化，而不是模型在执行一套工具协议；
- 工程复杂度从 provider 方言转移到本地可控的 emoji registry、扫描策略和动作调度。

tool-call 能力可以保留为后续高级控制入口，例如明确动作、外部 agent、MCP adapter 或开发者模式。但普通聊天中的基础情绪表现不应继续依赖模型主动调用工具。

## 当前决策

MVP 前：

- 不再继续扩大 provider-native / SDK fallback tool-call 的动作能力范围；
- 不把 tool-call 作为普通聊天情绪表现的必要条件；
- 不新增新的 provider tool-call 方言适配，除非它修复已有聊天可用性问题；
- 优先实现 emoji 情绪路由，并让 AI 设置中的“动作能力”文案逐步从 tool-call 技术状态转向用户可理解的“表情反馈”状态；
- 既有 `PetActionIntent`、dispatcher、trigger binding 和 runtime command 链路继续保留，作为 emoji 路由和未来 tool-call / external agent 的共同执行边界。

## 是否删除 tool-call 代码

当前建议：**不要直接删除已经落地且通过测试的 tool-call 代码，也不要单独拆一个 runtime 依赖目录冷冻。**

原因：

- 既有代码已经是可运行的内部结构化输出通道，强删会引入回归风险和文档/测试大幅震荡；
- 单独拆目录容易形成“半废弃但仍被引用”的影子系统，后续更难判断事实来源；
- git 历史可以恢复被删代码，但恢复后的 provider / SDK / route 依赖通常已经漂移，反而不能直接使用；
- 当前最稳妥的做法是把它标记为 `post-MVP / advanced`，保留公共边界和测试，只停止继续产品化扩展。

代码层建议：

- 保留 `PetActionIntent`、`pet-action-suggested`、dispatcher 和 runtime adapter；
- 保留已通过测试的 provider parser / schema adapter，除非它们阻塞 emoji 路由或显著增加维护负担；
- 隐藏或弱化用户界面里的 tool-call 术语；
- 未来如果确实要大幅简化代码，应先在单独路线中做“禁用入口 + 测试收缩 + 删除死代码”，而不是为了当前产品取舍立即清空。

## 目标

- 让 AI 回复中自然出现的 emoji 能触发短促桌宠表情；
- 保持聊天文本本身为第一输出，不要求模型产生工具调用；
- 避免关键词误判、引用误触发、代码块误触发和高频刷屏；
- 让 emoji 路由复用现有 dispatcher / trigger binding / runtime fallback，而不是绕过运行时边界；
- 为不同桌宠套组保留未来自定义 emoji -> expression 映射的空间。

## 非目标

- 不扫描普通中文 / 英文情绪关键词来猜动作；
- 不根据用户消息直接触发表情，默认只消费 assistant 回复；
- 不让 emoji 直接映射到素材路径、CSS class、DOM selector 或 Tauri command；
- 不在 MVP 前继续完善多 provider tool-call 方言；
- 不把 emoji 使用变成 prompt 中的硬性要求，避免回复过度表演。

## 推荐链路

```text
Assistant text delta / final text
  -> Emoji Emotion Router
  -> PetActionIntent or pet-emotion-suggested
  -> Pet Action Dispatcher
  -> suite-scoped trigger binding / fallback expression
  -> Pet Runtime
```

`Emoji Emotion Router` 只负责把可信的 emoji 命中转换成内部情绪语义。它不执行动作，也不读取 provider 信息。

## Emoji 情绪 registry

第一版建议维护一个小而稳定的 registry：

| Emotion | Emoji examples | Preferred action fallback |
| --- | --- | --- |
| `happy` | `😊`、`😄`、`😆`、`🥰`、`😂` | `expression-happy` -> `expression` |
| `sad` | `😢`、`😭`、`🥺` | `expression-crying` |
| `angry` | `😡`、`😠`、`💢` | `expression-angry` |
| `confused` | `🤔`、`🧐`、`😕`、`❓` | `expression-confused` |
| `surprised` | `😮`、`😲`、`🤯`、`😳` | `expression` 或 `expression-confused` |
| `sleepy` | `😴`、`🥱`、`💤` | `expression-sleepy` |
| `shy` | `😳`、`🙈` | `feedback-shy` |
| `smug` | `😎`、`😏` | `expression-smug` |

说明：

- registry 应以代码常量维护，并由测试固定；
- 同一个 emoji 可能有语境歧义，例如 `😳` 可偏 surprised 或 shy，第一版可以按更可爱的表现优先；
- 文本中多个 emoji 命中时，第一版可选择最后一个强情绪 emoji，或按“显式强度 + 出现顺序”裁决；
- 未识别 emoji 不触发表情。

## Prompt 侧调整

system prompt / persona assembly 应只做轻量引导：

- 在情绪明显、语气自然时，可以使用少量 emoji；
- 不要每句都使用 emoji；
- 不要为了触发表情硬塞 emoji；
- emoji 应服务于角色语气，而不是替代文字表达。

这段 prompt 应属于聊天人格或聊天行为约束，不应把内部 action token、dispatcher、tool-call 或 runtime 字段暴露给模型。

## 流式与扫描策略

第一版可以选择 final-text 扫描，降低复杂度；如果桌宠反馈延迟明显，再升级到 streaming incremental 扫描。

推荐规则：

- 只扫描 assistant 可见回复文本；
- 跳过 fenced code block、inline code、markdown quote 和明显的 emoji 列表说明；
- 对同一轮 assistant 回复最多触发一次表情；
- 为跨轮触发设置全局冷却，例如 2-4 秒；
- 当当前 runtime 正在播放更高优先级动作时，允许 dispatcher 拒绝或延后；
- 表情结束后回到 idle / 当前主线状态。

如果采用流式扫描：

- 需要处理 emoji surrogate pair / variation selector / ZWJ sequence 的 chunk 边界；
- 需要维护短 buffer，避免半个 emoji 被误判；
- 一旦本轮触发成功，应停止继续扫描本轮剩余文本。

## 分波次实现

### 波次 0：文档与路线收口

状态：done。

已完成：

- `docs/development/README.md` 已加入本路线，并在实现稳定后归入 Done；
- `docs/development/done/ai-pet-action-tool-call-capability-expansion.md` 已标注 provider tool-call 后续扩展进入 MVP 后 advanced 状态；
- `docs/product/AI桌宠聊天产品说明.md` 已说明 emoji 触发表情与“不扫描普通关键词”的产品边界；
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 与 `docs/architecture/ai/ai-pet-action-intents.done.md` 已同步 emoji signal、dispatcher、trigger binding 与 provider tool-call advanced 边界。

目标：

- 明确 tool-call 动作能力进入 post-MVP / advanced 状态；
- 新增 emoji 情绪路由开发路线；
- 更新产品和架构文档，避免继续把 provider tool-call 描述为普通聊天情绪表现的唯一主路径。

验收：

- `docs/development/README.md` 中出现本路线；
- 旧 tool-call development 文档标注 post-MVP 暂缓；
- 产品文档能解释“emoji 触发表情”和“不扫普通关键词”之间的区别。

### 波次 1：Registry 与纯函数测试

状态：done。

已完成：

- 新增 `src/ai/emoji-emotion-router.ts`；
- 定义第一版 emoji registry、emotion 类型、action fallback 映射；
- 提供 `extractEmojiEmotionSignal(text, options)` 与 `createEmojiEmotionPetActionIntent(...)` 纯函数；
- 扩展 `PetActionIntentSource` 与 dispatcher 来源白名单，允许 `assistant-emoji` 作为内部受控来源；
- 覆盖 happy / sad / angry / confused / sleepy / shy / smug / unknown；
- 覆盖代码块、inline code、引用、emoji 列表和多 emoji 裁决。

验收：

- `npx vitest run src/ai/emoji-emotion-router.test.ts src/ai/pet-action-dispatcher.test.ts src/ai/ai-chat-events.test.ts` 通过；
- `npm run build` 通过；
- 纯函数测试已固定 registry 和降噪策略；
- 不依赖 DOM、provider runner 或 runtime。

### 波次 2：接入聊天事件

状态：done。

已完成：

- 在 AI Gateway 的 assistant final text 路径调用 emoji router；
- 输出最小 `PetActionIntent`，并通过 `pet-action-suggested` 事件继续下发；
- source 使用 `assistant-emoji`；
- 继续通过 dispatcher / runtime adapter 执行，不让聊天 UI 直接播放动作。

验收：

- assistant 回复包含 `😊` 等 emoji 时能产生应用级动作建议；
- provider tool-call 默认不可用时，emoji 路由仍能生成 `assistant-emoji` 建议；
- 同一轮多 emoji 只触发一次；
- fenced code block 内 emoji 不触发；
- `npx vitest run src/ai/emoji-emotion-router.test.ts src/ai/ai-gateway.test.ts src/ai/pet-action-dispatcher.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts` 通过；
- `npm run build` 通过。

### 波次 3：冷却、优先级与 trigger binding

状态：done。

已完成：

- emoji-derived intent 在主桌宠窗口 runtime adapter 中进入 3 秒冷却，冷却只作用于 `assistant-emoji` 来源，不阻塞未来显式 `llm-tool-call` 动作建议；
- 明确 action token 优先走 `ai.action.*` suite-scoped trigger binding，emotion-only fallback 继续支持 `ai.expression.happy` / `ai.expression.shy`，其余情绪走受控本地 fallback token；
- 用户把某个 AI 表情入口绑定为 `null` 时，emoji route 不会绕过该禁用；
- 当前套组缺失目标素材时，adapter 会按受控 fallback action token 降级，缺失 fallback 时聊天仍完成且不发送 runtime command。

验收：

- 高频 emoji 不刷屏；
- 用户在动作编辑中禁用/重定向对应入口后生效；
- 缺失素材时聊天仍完成，桌宠表现可降级。
- `npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts` 通过。

### 波次 4：Prompt 与 UI 文案

状态：done。

已完成：

- 在 persona / system prompt assembly 中加入轻量 emoji 使用指引；
- AI 设置页把技术性 tool-call 状态弱化为用户可理解的“表情反馈能力”；
- 保留 route 诊断中的技术状态，但不把它作为普通用户理解桌宠可爱反馈的主要入口。

验收：

- 默认模型回复更容易自然出现少量 emoji；
- 设置页不再让用户误以为“没有 tool-call 就没有桌宠表情”；
- 文案不鼓励每句都加 emoji。
- `npx vitest run src/ai/pet-ai-persona.test.ts src/console/ai-settings-panel.test.ts` 通过（2026-05-29）。

## 验收测试建议

- `npx vitest run src/ai/emoji-emotion-router.test.ts`
- `npx vitest run src/ai/ai-gateway.test.ts src/chat/pet-chat-app.test.ts`
- `npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/ai/pet-action-dispatcher.test.ts`
- `npm run build`

如果波次只修改文档，至少检查相关文档 diff，不需要运行完整测试。

## 风险

- prompt 过度鼓励 emoji，导致回复显得油或破坏角色语气；
- emoji 语义有文化和上下文差异，需保持 registry 小而可调；
- 流式扫描处理不当可能重复触发或漏触发；
- 如果绕过 dispatcher，用户禁用和动作冷却会失效；
- 旧 UI 若继续强调 tool-call 支持状态，可能和 emoji 路由的产品心智冲突。

## 后续扩展

- 支持套组级 emoji -> expression 偏好；
- 支持用户在动作编辑中配置更多 `ai.expression.*` 入口；
- 当用户启用高级 agent 模式时，再恢复 tool-call / MCP adapter 作为明确动作控制入口；
- 在聊天历史中记录脱敏的 expression signal，便于调试但不把 provider raw payload 或完整扫描上下文持久化。
