# Pet Chat App Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-06
> 状态：active
> 关联 issue：`docs/issue/2026-06-02-large-source-file-decomposition.md`
> 长期事实源：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-app.test.ts`

## 背景

`src/chat/pet-chat-app.ts` 当前约 3260 行，是前端最大的生产 TypeScript 文件。文件内已经有部分渲染 helper 下沉到 `src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-message-rendering.ts` 和 `src/chat/pet-chat-composer-rendering.ts`，但 `mountPetChatApp` 仍然是一个 2500 行以上的巨型闭包。

当前闭包同时承接：

- 会话列表、active session、分支消息与标题状态；
- `ConversationStore` 持久化队列、hydrate、搜索和 active session 写回；
- 图片附件 draft、附件保存和 AI message parts 组装；
- AI responder streaming、失败消息、trace 和 presence feedback；
- companion stage mount、runtime bridge、presence command listener 和右键菜单；
- DOM 重绘、事件绑定、对话框、composer 和消息操作。

这会让聊天 UI 的小改动需要阅读大量无关上下文，也会让测试继续堆到 `src/chat/pet-chat-app.test.ts` 中。当前任务恢复原 deferred Track C，但拆分目标更明确：优先抽离状态 controller 和 lifecycle helper，而不是只继续拆模板字符串。

## 目标

- 保持 `mountPetChatApp(root, options)` public surface 不变。
- 把 `pet-chat-app.ts` 收窄为聊天 surface 的组合入口，保留装配顺序、顶层 render 调用和少量 glue code。
- 将稳定的 session state、persistence queue、attachment draft flow、AI reply flow 和 companion stage lifecycle 拆成可命名、可测试的模块。
- 让新增聊天主流程、session 行为或 companion stage 生命周期改动时，不再必须修改同一个巨型闭包。
- 保持 DOM contract、CSS class、data attribute、可见文案和现有交互语义不变。

## 非目标

- 不修改聊天产品能力、UI 文案、布局视觉或 CSS selector。
- 不改变 AI Gateway、provider、凭据、模型路由或 tool-call 策略。
- 不改变 `ConversationStore` 接口、SQLite schema、附件 storage ref 或搜索语义。
- 不新增消息 blocks、RAG、文件附件、记忆摘要或诊断 UI。
- 不把聊天 UI 重写为框架组件，也不引入新的状态库。
- 不把测试拆分和行为改动混在同一波次里。

## 拆分原则

- 先移动已有纯 helper 和闭包内稳定逻辑；只有为打破闭包依赖时才新增小型 adapter 类型。
- 新模块名按职责命名，不按原文件行号或函数顺序命名。
- 拆出的模块应只依赖聊天 contract、AI event contract 或 conversation store contract，避免反向 import `pet-chat-app.ts`。
- 如果某段逻辑仍强依赖 `root`、`render()` 和许多局部变量，先通过小 controller 收口输入输出，再移动。
- 每波次都应该能单独通过 `src/chat/pet-chat-app.test.ts`。

## 建议波次

### Wave 0：边界盘点与导出整理

状态：已完成（2026-06-07）

已完成：

- 盘点 `mountPetChatApp` 中 session state、persistence queue、session search、attachment、AI reply 和 companion stage lifecycle 的闭包依赖。
- 确认 `pet-chat-layout.ts`、`pet-chat-message-rendering.ts`、`pet-chat-composer-rendering.ts` 仍作为既有渲染 helper 保持外置。
- 新增 `src/chat/pet-chat-session-state.ts`，导出聊天 session / message model、历史加载 / 搜索状态类型、顺序 id、hydrate、标题、预览、搜索文本和可见分支 helper。

目标：

- 记录当前 `pet-chat-app.ts` 中闭包状态、render 输入和事件绑定依赖。
- 确认已经拆出的 `pet-chat-layout.ts`、`pet-chat-message-rendering.ts`、`pet-chat-composer-rendering.ts` 不需要回流。
- 给后续拆分补齐必要的 local type export，例如 session/message render model、runtime status 或 controller callback。

验收：

- 不改变行为。
- `npx vitest run src/chat/pet-chat-app.test.ts`

### Wave 1：Session State 与 Persistence Queue

状态：已完成第一轮实现（2026-06-07）

已完成：

- `src/chat/pet-chat-session-state.ts` 承接 session / message 类型、session hydrate / summary hydrate、session title / preview / search text、当前分支可见链路、顺序 id 与 message append 标记 helper。
- `src/chat/pet-chat-persistence-controller.ts` 承接 `ConversationStore` 持久化队列、active session、session create / rename / delete、message append / content update、current message、fallback title、AI title 和 title generation failure persistence。
- `src/chat/pet-chat-session-search.ts` 承接 session search query/open/status/request id/results 状态机、store message search、过期 request 丢弃、搜索结果过滤、预览和 summary 文案。
- `mountPetChatApp` 继续保留 DOM 事件绑定、render 输入组织、hydrate on demand 接线、session 切换和会话管理对话框 glue code。

保留到后续：

- session hydrate / replace / active session 当前仍在 `mountPetChatApp` 内，因其与 attachment source resolve、render 和 active draft reset 强耦合；后续可在 Wave 2 attachment source 边界稳定后继续收口。
- action event persistence 仍由 app 内 `persistActionEvent` 负责组装低敏事件，仅复用 persistence controller 的 queue 与 ensure-session helper；完整迁移留给 Wave 3 reply/runtime flow。

优先拆出：

- session id / message id / attachment id 顺序生成；
- session hydrate / replace / active session / visible branch helper；
- `ConversationStore` queuePersist、session create / rename / delete、message append / update、current branch 和 title generation persistence；
- session search request id、search status 和 search result filtering。

建议落点：

- `src/chat/pet-chat-session-state.ts`
- `src/chat/pet-chat-persistence-controller.ts`
- `src/chat/pet-chat-session-search.ts`

边界：

- 不改变 `ConversationStore` public contract。
- 不改变会话排序、标题来源、分支 current message、搜索 fallback 和加载失败语义。

### Wave 2：Attachment Draft 与 AI Request Assembly

优先拆出：

- attachment draft -> persisted message attachments；
- attachment save failure handling 所需的纯流程 helper；
- message attachments -> AI image parts；
- request assembly trace summary；
- `toAiMessages()` 和 visible current branch 的 AI history 投影。

建议落点：

- `src/chat/pet-chat-attachment-flow.ts`
- `src/chat/pet-chat-ai-message-projection.ts`

边界：

- 不改变视觉能力 gating、图片附件上限、data URL 使用、storage ref fallback 或 AI parts 结构。
- 不改变没有文本时的默认消息文案。

### Wave 3：AI Reply Flow 与 Runtime Status

优先拆出：

- simulated reply flow；
- AI event streaming reducer；
- failed event -> assistant error message metadata；
- runtime status 推导；
- emotion / action suggestion persistence 与 dispatch callback adapter。

建议落点：

- `src/chat/pet-chat-reply-controller.ts`
- `src/chat/pet-chat-runtime-status.ts`

边界：

- 不改变 `chat-started` 本地 thinking event、presence feedback routing、trace step、失败消息和 title task 触发条件。
- 不改变 `onPetEmotionSuggested`、`onPetActionSuggested` 和 companion runtime fallback 顺序。

### Wave 4：Companion Stage Lifecycle

优先拆出：

- companion stage host preserve / remount helper；
- `waitForCompanionStageMount()`、`syncCompanionStage()`；
- companion stage request listener；
- presence command listener；
- companion right-click menu dispatch 和 touch feedback bridge。

建议落点：

- `src/chat/pet-chat-companion-stage-lifecycle.ts`
- `src/chat/pet-chat-companion-menu.ts`

边界：

- 不改变 `chatDocked` presence 语义。
- 不改变 `hidden-by-user` 与 chat handoff visibility reason 写入。
- 不改变 stage folded / inert / aria-hidden DOM contract。

### Wave 5：测试跟随职责拆分

目标：

- 在生产拆分稳定后，把 `src/chat/pet-chat-app.test.ts` 中纯 session、persistence、attachment、AI projection、companion lifecycle 测试迁移到对应共置测试。
- `pet-chat-app.test.ts` 保留 mount 集成、DOM contract 和关键用户流。

边界：

- 测试拆分不改变断言语义。
- 不为了降低行数删除覆盖。

## 验证

每个波次至少运行：

```text
npx vitest run src/chat/pet-chat-app.test.ts
npm run build
```

若拆分触及 attachment、AI responder、companion stage 或 shell handoff，额外运行：

```text
npx vitest run src/chat/pet-chat-action-runtime-adapter.test.ts src/chat/pet-chat-companion-stage-runtime-bridge.test.ts src/shell/pet-chat-handoff.test.ts
```

完成整条路线后运行：

```text
npm test
npm run build
```

## 完成标准

- `src/chat/pet-chat-app.ts` 不再承载 session persistence、attachment projection、AI reply reducer 和 companion stage lifecycle 的完整实现。
- `mountPetChatApp` 可以用一段话说明为“创建聊天 app controller、渲染 layout、绑定 DOM 事件并串联外部 adapters”。
- 后续新增聊天 UI 主流程时，有明确模块落点。
- 长期事实变化稳定后，回填 `docs/architecture/codebase-organization.done.md` 和必要的聊天产品 / 架构文档。
