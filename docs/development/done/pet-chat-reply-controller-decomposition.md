# Pet Chat Reply Controller Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-07
> 状态：done / archived
> 关联文档：`docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`
> 长期事实源：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-reply-controller.ts`、`src/chat/pet-chat-reply-controller.test.ts`

## 背景

`src/chat/pet-chat-app.ts` 已在上一轮拆分中从约 3360 行收窄到 1995 行，并进入 1500-2000 行目标区间。当前文件继续作为聊天窗口组合根，保留 `mountPetChatApp` public surface、顶层 render 输入组织、DOM 事件绑定、session 切换接线、composer / message action 接线、AI reply 接线和 companion stage 页面级接线。

剩余 AI reply flow 主要集中在 `queueSimulatedReply()`、`startReplyForSession()` 与 `queueAiReply()` 一带。它的行数不算最大，但耦合密度较高：同一段流程同时连接 responder factory、AI request assembly、trace、presence feedback、streaming delta 写入、失败消息、低敏诊断 metadata、emotion / action suggestion persistence、runtime status、companion runtime fallback 和 title task。

上一轮文档已经把完整 `pet-chat-reply-controller.ts` 标记为未来优化，而不是当前完成门槛。本路线用于在后续需要继续演进 AI reply 行为时，提供一个窄范围、低行为漂移的拆分计划。

## 目标

- 保持 `mountPetChatApp(root, options)` public surface 不变。
- 新增 `src/chat/pet-chat-reply-controller.ts`，承接 AI reply lifecycle orchestration。
- 让 `pet-chat-app.ts` 只保留 reply 启动入口、DOM 事件接线和跨模块 callback glue。
- 为 streaming reducer、simulated reply flow、失败收口、emotion / action suggestion dispatch 和 title task trigger 提供共置测试。
- 保持现有聊天行为、DOM contract、用户可见文案、trace shape、presence feedback、persistence 和 runtime fallback 语义不变。
- 为后续 cancellation、message blocks、streaming reducer 扩展、动作执行结果摘要或回复恢复策略留出稳定落点。

## 非目标

- 不改变 AI Gateway、provider、凭据、模型路由、tool-call policy 或 provider stream contract。
- 不改变 `ConversationStore` 接口、SQLite schema、action event schema 或附件 storage 语义。
- 不改变聊天 UI 布局、CSS selector、data attribute 或用户可见文案。
- 不新增 message blocks、RAG、文件附件、长期记忆、诊断 UI 或新的 AI 能力。
- 不把 `pet-chat-reply-controller.ts` 做成第二个聊天组合根；它不直接读写 DOM。
- 不为了降低 `pet-chat-app.test.ts` 行数删除集成覆盖。

## 拆分原则

- 先抽事件处理 reducer，再抽 orchestration controller。
- controller 通过 callbacks 请求外部动作：render、状态写入、message id 创建、message persistence、action event persistence、trace、presence feedback、pet action dispatch 和 title task。
- controller 不 import `pet-chat-app.ts`，也不直接访问 `root`、DOM query、composer draft、session dialog state 或 companion menu state。
- 失败消息 metadata 继续只保存低敏字段，不保存 provider raw payload、Authorization、API key、raw stream chunk 或完整请求 / 响应。
- 每一波都必须能单独通过 `src/chat/pet-chat-app.test.ts`，避免在拆分期间产生中间行为漂移。

## 建议波次

### Wave 0：边界确认

状态：已完成（2026-06-07）。

目标：

- 重新盘点 `pet-chat-app.ts` 中 reply flow 的闭包依赖。
- 明确 controller 输入输出和 callback surface。
- 确认已经拆出的 helper 继续保留：`pet-chat-reply-message.ts`、`pet-chat-runtime-status.ts`、`pet-chat-lifecycle-events.ts`、`pet-chat-title-task.ts`、`pet-chat-action-event-persistence.ts`、`pet-chat-ai-message-projection.ts`。

验收：

- 不改生产行为。
- 文档或实现计划明确哪些逻辑留在 app，哪些逻辑下沉到 controller。

结果：

- 已重新盘点 `queueSimulatedReply()`、`startReplyForSession()`、`queueAiReply()` 的闭包依赖。
- 当前边界为：`pet-chat-app.ts` 继续保留 DOM / render / session glue、presence bridge、pet action runtime bridge、title task 实际持久化接线；`pet-chat-reply-controller.ts` 承接 AI stream event 的状态转移、assistant message mutation、失败消息收口和 side-effect request。
- 保持 helper 模块继续保留：`pet-chat-reply-message.ts`、`pet-chat-runtime-status.ts`、`pet-chat-lifecycle-events.ts`、`pet-chat-title-task.ts`、`pet-chat-action-event-persistence.ts`、`pet-chat-ai-message-projection.ts`。

### Wave 1：Streaming Event Reducer

状态：已完成（2026-06-07）。

目标：

- 新增 `src/chat/pet-chat-reply-controller.ts` 和 `src/chat/pet-chat-reply-controller.test.ts`。
- 把 AI event -> reply state / side effect request 的逻辑先做成 reducer 或小型 handler。
- 覆盖以下事件：
  - `chat-started`：进入模型开始处理状态。
  - `chat-text-delta`：首次 delta append assistant message，后续 delta update content。
  - `chat-failed`：结束 thinking，追加低敏错误消息。
  - `pet-emotion-suggested`：更新 runtime status，请求保存 action event，并请求 emotion callback。
  - `pet-action-suggested`：更新 runtime status，请求保存 action event，并请求 action dispatch。
  - `chat-completed`：结束 thinking，按条件触发 title task，并按 runtime status 决定是否 reset。

边界：

- 不改变 assistant message 父子链、message id 顺序或 include-in-AI-history 规则。
- 不改变 first delta append once / later delta update content 的持久化语义。
- 不改变 `chat-failed` 的 recoverable copy 不进入后续 AI history 的规则。

验收：

```text
npx vitest run src/chat/pet-chat-reply-controller.test.ts src/chat/pet-chat-reply-message.test.ts src/chat/pet-chat-runtime-status.test.ts
```

结果：

- 新增 `src/chat/pet-chat-reply-controller.ts` 与 `src/chat/pet-chat-reply-controller.test.ts`。
- `handlePetChatReplyEvent()` 覆盖 `chat-started`、`chat-text-delta`、`chat-failed`、`pet-emotion-suggested`、`pet-action-suggested` 和 `chat-completed`。
- controller 只返回 persistence、callback、action dispatch 和 title task 等 side-effect request，不直接访问 DOM。
- 验证已通过：

```text
npx vitest run src/chat/pet-chat-reply-controller.test.ts src/chat/pet-chat-reply-message.test.ts src/chat/pet-chat-runtime-status.test.ts
npx vitest run src/chat/pet-chat-app.test.ts
```

### Wave 2：Reply Controller Orchestration

状态：已完成（2026-06-07）。

目标：

- 把 `queueAiReply()` 的 responder factory、request assembly、stream iteration、catch fallback 和 render trigger 下沉到 controller。
- 把 `queueSimulatedReply()` 的本地模拟回复下沉到 controller。
- `pet-chat-app.ts` 保留 `startReplyForSession(session)`，只负责设置当前 session thinking、调用 controller、触发 render 和维护 app 级状态。

边界：

- 不改变本地 thinking event 的发出时机：用户消息进入本地回复流程后立即发出。
- 不改变 request assembly trace、chat lifecycle trace、presence routed trace 和 ignored / failed trace 的低敏 shape。
- 不改变 companion stage runtime bridge 优先、主窗口 callback fallback 的顺序。
- 不改变 responder creation failure 被收口为 `provider-unavailable` recoverable failure 的行为。

验收：

```text
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-reply-controller.test.ts src/chat/pet-chat-ai-responder.test.ts
```

结果：

- `createPetChatReplyController()` 已承接真实 AI 回复的 responder selection、request assembly trace、stream iteration、event reducer 调用、render request 和 provider-unavailable catch fallback。
- 本地模拟回复延迟、`chat-completed` lifecycle trace / presence routing、fallback assistant copy 也已下沉到 controller。
- `pet-chat-app.ts` 保留 `startReplyForSession(session)` 作为 app 级入口，继续负责 submitted-thinking UI、local thinking lifecycle event、真实 / 模拟 controller 调用和外部 callback glue。
- 验证已通过：

```text
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-reply-controller.test.ts src/chat/pet-chat-ai-responder.test.ts
npm run build
git diff --check
```

### Wave 3：测试职责收敛

状态：已完成（2026-06-07）。

目标：

- 将 `src/chat/pet-chat-app.test.ts` 中纯 reply reducer / controller 级断言迁移到 `pet-chat-reply-controller.test.ts`。
- `pet-chat-app.test.ts` 保留 mount 集成、DOM contract、composer submit、presence callback、companion runtime fallback 和持久化集成 smoke。

边界：

- 不删除关键覆盖；只移动更适合 controller 层的断言。
- 不把 DOM contract 断言迁到 controller 测试。

验收：

```text
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-reply-controller.test.ts
```

结果：

- `pet-chat-reply-controller.test.ts` 已覆盖纯 reducer 行为、真实 AI orchestration、request assembly trace、responder creation fallback 和 simulated reply flow。
- `pet-chat-app.test.ts` 保留 mount 集成、DOM contract、composer submit、presence callback、companion runtime fallback、persistence smoke、title task 集成和用户可见行为断言；没有为了降低行数删除关键覆盖。
- 当前 `src/chat/pet-chat-app.ts` 约 1884 行，继续处于 1500-2000 行组合根目标区间。
- 验证已通过：

```text
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-reply-controller.test.ts
```

## 完成结果

- `src/chat/pet-chat-reply-controller.ts` 已承接 AI reply lifecycle 的主要 orchestration。
- `src/chat/pet-chat-app.ts` 不再直接包含完整 AI stream loop 和 simulated reply flow。
- `mountPetChatApp` 继续保留为聊天窗口组合根，负责创建聊天 app controller、渲染 layout、绑定 DOM 事件并串联外部 adapters。
- 现有 reply 行为、presence feedback、trace、persistence、title task 和 pet action fallback 语义保持不变。
- controller 共置测试覆盖核心 event reducer 和 orchestration。
- 已回填 `docs/architecture/codebase-organization.done.md`，本文档归档到 `docs/development/done/`。

## 完成标准

- `src/chat/pet-chat-reply-controller.ts` 承接 AI reply lifecycle 的主要 orchestration。
- `src/chat/pet-chat-app.ts` 不再直接包含完整 AI stream loop 和 simulated reply flow。
- `mountPetChatApp` 仍可概括为“创建聊天 app controller、渲染 layout、绑定 DOM 事件并串联外部 adapters”。
- 现有 reply 行为、presence feedback、trace、persistence、title task 和 pet action fallback 语义保持不变。
- 新增 controller 共置测试覆盖核心 event reducer 和 orchestration。
- 实现稳定后回填 `docs/architecture/codebase-organization.done.md`，并将本开发文档移入 `docs/development/done/`。

## 验证

基础验证：

```text
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-reply-controller.test.ts
npm run build
git diff --check
```

若拆分触及 companion runtime fallback、presence feedback 或 action suggestion dispatch，额外运行：

```text
npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/chat/pet-chat-companion-stage-runtime-bridge.test.ts src/chat/pet-chat-presence-feedback-router.test.ts
```

若拆分触及 responder factory 或 AI request assembly，额外运行：

```text
npx vitest run src/chat/pet-chat-ai-responder.test.ts src/chat/pet-chat-ai-message-projection.test.ts
```
