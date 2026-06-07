# Pet Chat App Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-06
> 状态：done for current scope
> 关联 issue：`docs/issue/closed/2026-06-02-large-source-file-decomposition.md`
> 长期事实源：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-app.test.ts`

## 完成摘要

当前 scope 已完成，`src/chat/pet-chat-app.ts` 已从拆分前约 3360 行收窄到 1995 行，进入 1500-2000 行目标区间。

`mountPetChatApp` 现在保留聊天窗口组合入口职责：创建顶层 controller、组织 render 输入、绑定 DOM 事件，并串联 session / persistence / search / attachment / AI / companion stage adapters。稳定的 session state、persistence queue、session search、companion stage lifecycle、AI request projection、attachment conversion、session actions、session dialog state、runtime status、reply message mutation、标题生成 task、lifecycle trace input、AI routing state 和 action event persistence 已拆入 `src/chat/` 共置模块并补充测试。

完整 `pet-chat-reply-controller.ts` 仍可作为未来优化，在 AI responder loop 继续膨胀或需要更细粒度 reducer 测试时再启动；它不再是当前 scope 完成的门槛。

## 背景

`src/chat/pet-chat-app.ts` 拆分前约 3360 行，是前端最大的生产 TypeScript 文件。第一轮已把 session state、persistence queue 和 session search 下沉到独立模块，文件降到约 2760 行。文件内已经有部分渲染 helper 下沉到 `src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-message-rendering.ts` 和 `src/chat/pet-chat-composer-rendering.ts`，但 `mountPetChatApp` 仍然是一个 2200 行以上的巨型闭包。

当前闭包同时承接：

- 会话列表、active session、分支消息与标题状态；
- `ConversationStore` hydrate、active session 写回接线，以及持久化 / 搜索 controller 调用；
- 图片附件 draft、附件保存和 AI message parts 组装；
- AI responder streaming、失败消息、trace 和 presence feedback；
- companion stage mount、runtime bridge、presence command listener 和右键菜单；
- DOM 重绘、事件绑定、对话框、composer 和消息操作。

这会让聊天 UI 的小改动需要阅读大量无关上下文，也会让测试继续堆到 `src/chat/pet-chat-app.test.ts` 中。当前任务恢复原 deferred Track C，但拆分目标更明确：第一轮先抽离状态 controller；后续优先拆低风险 companion stage / composer / session actions，再单独处理风险更高的 AI reply reducer。

## 目标

- 保持 `mountPetChatApp(root, options)` public surface 不变。
- 把 `pet-chat-app.ts` 收窄为聊天 surface 的组合入口，保留装配顺序、顶层 render 调用和少量 glue code。
- 将稳定的 session state、persistence queue、attachment draft flow、AI reply flow 和 companion stage lifecycle 拆成可命名、可测试的模块。
- 继续把 `pet-chat-app.ts` 控制到 1500-2000 行区间；若 AI reply flow 完整下沉，长期目标可进一步接近 1200-1500 行。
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

- session hydrate / replace / active session 当前仍在 `mountPetChatApp` 内，因其与 attachment source resolve、render 和 active draft reset 强耦合；后续可在 Wave 3 attachment source 边界稳定后继续收口。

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

### Wave 2：Companion Stage Lifecycle

状态：已完成第一段实现（2026-06-07）

已完成：

- 新增 `src/chat/pet-chat-companion-stage-lifecycle.ts`，承接 companion stage mount / remount lifecycle、mount key、preserved host 查找、in-flight mount 去重、runtime bridge 创建、handoff request listener 和 presence command listener。
- 新增 `src/chat/pet-chat-companion-stage-lifecycle.test.ts`，覆盖 mounted host preserve、handoff request ready emit 和 system presence command folded callback。
- `mountPetChatApp` 继续保留 folded DOM 同步、companion context menu、touch hit testing 和页面级 render glue。

保留到后续：

- companion right-click menu dispatch 和 touch feedback bridge 仍在 `mountPetChatApp` 内；这部分同时依赖当前 session/message id、visibility reason controller 和 DOM hit testing，后续可在 session actions 或 companion menu controller 稳定后继续收口。
- `syncCompanionPresenceFoldedState()` 仍由 app 管理，因为它同时更新 layout shell、history panel、rail stage panel、header identity 和 menu 清理。

为什么先做：

- 当前审阅确认第一轮拆分未发现行为回归，剩余长度主要来自 `mountPetChatApp` 继续承接 companion stage、composer、session commands 和 AI reply orchestration。
- companion stage 代码块相对独立，主要依赖 stage snapshot、runtime bridge、folded state、visibility reason 和少量 callbacks；比 AI stream reducer 更适合作为第二轮低风险拆分。
- 预计可从 `pet-chat-app.ts` 移出约 350-500 行。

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
- 不改变 companion runtime bridge 优先、主窗口 fallback 的派发顺序。

验收：

- `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-companion-stage-runtime-bridge.test.ts src/shell/pet-chat-handoff.test.ts`
- `npm run build`

### Wave 3：Composer、Attachment Draft 与 AI Request Projection

状态：已完成第一段实现（2026-06-07）

已完成：

- 新增 `src/chat/pet-chat-ai-message-projection.ts`，承接 visible branch AI history 投影、message attachment -> AI image parts 和 request assembly trace summary。
- 新增 `src/chat/pet-chat-ai-message-projection.test.ts`，覆盖可见分支投影、只有当前用户消息携带图片 parts、图片-only user message 和低敏 request summary。
- 新增 `src/chat/pet-chat-attachment-flow.ts`，承接 attachment draft -> persisted message attachments 的异步转换、storage driver 写入、默认 display name 和 data URL fallback。
- 新增 `src/chat/pet-chat-attachment-flow.test.ts`，覆盖 storage driver 写入、无 driver fallback 和空草稿。
- `mountPetChatApp` 继续保留 attachment draft DOM flow、附件保存状态、保存失败文案和 submit 时机。

保留到后续：

- composer submit / attachment saving orchestration 仍在 `mountPetChatApp` 内，因其直接驱动 `isSavingAttachments`、草稿保留、保存失败文案和 render 时机。

为什么放在这里：

- composer / attachment / AI message projection 是用户提交入口，和 DOM input、附件保存状态、视觉能力 gating 有耦合，但算法相对清晰。
- 预计可从 `pet-chat-app.ts` 移出约 250-400 行。

优先拆出：

- attachment draft -> persisted message attachments；
- attachment save failure handling 所需的纯流程 helper；
- message attachments -> AI image parts；
- request assembly trace summary；
- `toAiMessages()` 和 visible current branch 的 AI history 投影。
- composer draft submit 前的 capability warning 与 image save state 只在接口稳定后移动，避免把 render 时机藏进纯 projection helper。

建议落点：

- `src/chat/pet-chat-attachment-flow.ts`
- `src/chat/pet-chat-ai-message-projection.ts`
- 后续如 composer 状态继续膨胀，再新增 `src/chat/pet-chat-composer-controller.ts`

边界：

- 不改变视觉能力 gating、图片附件上限、data URL 使用、storage ref fallback 或 AI parts 结构。
- 不改变没有文本时的默认消息文案。

### Wave 4：Session Command Controller

状态：已完成第二段实现（2026-06-07）

已完成：

- 新增 `src/chat/pet-chat-session-actions.ts`，承接消息级 session mutation helper：分支切换、从指定消息设 current branch、retry / regenerate 前置状态、可编辑用户消息查找。
- 扩展 `src/chat/pet-chat-session-actions.ts`，承接 session rename metadata reset、new session append、delete session 后 next active 解析和最后一段会话删除时的新会话创建。
- 新增 `src/chat/pet-chat-session-actions.test.ts`，覆盖 sibling branch 切换、向子链末端追踪、retry / regenerate 约束、editable user message 查找、rename、new session append 和 delete active resolution。
- 新增 `src/chat/pet-chat-session-dialog-state.ts`，承接 session context menu、rename dialog、delete dialog 的 transient state 与互斥规则。
- 新增 `src/chat/pet-chat-session-dialog-state.test.ts`，覆盖打开菜单清理对话框、rename / delete 互斥、只关闭菜单和关闭全部会话管理状态。
- `mountPetChatApp` 继续保留 session command 的 DOM 绑定、persistence 调用、render 调用和 reply 启动时机。

保留到后续：

- activate session / new session 的 UI command orchestration 仍在 `mountPetChatApp` 内；这部分会同时重置 draft、关闭菜单、关闭搜索弹层、触发 hydrate-on-demand 和 persistence，建议作为 Wave 4 后续继续拆。
- message edit transient state 仍在 app 内，因为它直接绑定 composer draft、附件 draft 和消息操作按钮状态。

为什么单独成波：

- 第一轮已下沉 session state / persistence / search，但 session 用户命令仍在 `mountPetChatApp` 内：new / activate / rename / delete / branch switch / retry / regenerate / edit。
- 这块不宜和 persistence controller 混在一起；它属于 UI command orchestration，既要改内存 session，也要重置 draft、关闭菜单、触发 hydrate 和 render。
- 预计可从 `pet-chat-app.ts` 移出约 300-450 行。

优先拆出：

- new session / activate session / delete session / rename session 的命令 reducer；
- branch sibling switch、retry、regenerate、start editing 的 session mutation helper；
- 会话管理 transient state：open menu、rename dialog、delete dialog、editing message id 的小型 controller；
- hydrate-on-demand 与 active session 切换之间的 callback 边界。

建议落点：

- `src/chat/pet-chat-session-actions.ts`
- `src/chat/pet-chat-session-dialog-state.ts`

边界：

- 不改变 thinking 时禁用会话管理的规则。
- 不改变删除 active session 后自动选择最近会话 / 创建空会话的规则。
- 不改变 branch current message persistence。
- 不改变搜索结果点击后关闭搜索弹层并清空 query 的规则。

验收：

- `npx vitest run src/chat/pet-chat-app.test.ts`
- 针对 session actions 新增共置测试，覆盖 rename/delete/activate/branch/retry/regenerate/edit 的 reducer 级行为。
- `npm run build`

### Wave 5：AI Reply Flow 周边模块与 Runtime Status

状态：已完成当前 scope（2026-06-07）

已完成：

- 新增 `src/chat/pet-chat-runtime-status.ts`，承接 runtime status 类型、idle / thinking / streaming / error / emotion / action 状态推导、错误文案和动作意图标签。
- 新增 `src/chat/pet-chat-runtime-status.test.ts`，覆盖 idle 状态、失败 / 情绪 / 动作事件文案和 reply 完成后的 transient status reset 判定。
- 新增 `src/chat/pet-chat-reply-message.ts`，承接 assistant message append、assistant error message append 和低敏 failure metadata 摘要。
- 新增 `src/chat/pet-chat-reply-message.test.ts`，覆盖 assistant message 父子链、错误消息不进入 AI history 和 diagnostic summary metadata 覆盖规则。
- 新增 `src/chat/pet-chat-title-task.ts`，承接首条用户消息兜底标题、标题生成触发条件和异步 title generator task。
- 新增 `src/chat/pet-chat-title-task.test.ts`，覆盖兜底标题、生成条件、成功生成、失败记录和 stale session 不覆盖。
- 新增 `src/chat/pet-chat-lifecycle-events.ts`，承接 AI lifecycle event trace summary、presence routing trace input 和本地 thinking event 构造。
- 新增 `src/chat/pet-chat-lifecycle-events.test.ts`，覆盖失败事件 trace、presence ignored / success / failure trace 和本地 thinking event。
- 新增 `src/chat/pet-chat-ai-routing-state.ts`，承接当前 AI settings、route capability、模型切换候选和视觉能力推导。
- 新增 `src/chat/pet-chat-ai-routing-state.test.ts`，覆盖 snapshot 读取、模型候选去重和 active model 视觉能力。
- 新增 `src/chat/pet-chat-action-event-persistence.ts`，承接 emotion / action suggestion 对应的 action event payload 和 persistence queue 写入。
- 新增 `src/chat/pet-chat-action-event-persistence.test.ts`，覆盖 emotion / action suggestion 持久化 payload 和无 store 时跳过写入。
- `mountPetChatApp` 继续保留 AI responder loop、streaming delta 写入、trace append / presence dispatch、action callback dispatch 和标题任务触发接线。

保留到后续：

- AI event streaming loop、simulated reply flow 和 emotion / action callback dispatch adapter 仍在 `mountPetChatApp` 内，当前作为 AI reply glue code 保留；若后续 responder 分支继续膨胀，再单独拆 `pet-chat-reply-controller.ts`。

优先拆出：

- simulated reply flow；
- AI event streaming reducer；
- emotion / action callback dispatch adapter。

建议落点：

- `src/chat/pet-chat-reply-controller.ts`
- `src/chat/pet-chat-runtime-status.ts`

边界：

- 不改变 `chat-started` 本地 thinking event、presence feedback routing、trace step、失败消息和 title task 触发条件。
- 不改变 `onPetEmotionSuggested`、`onPetActionSuggested` 和 companion runtime fallback 顺序。
- `pet-chat-reply-controller.ts` 不直接读写 DOM；通过 callbacks 请求 `render()`、持久化 message/action event、dispatch presence / action 和启动标题任务。
- 失败消息 metadata 仍只保存低敏字段，不保存 provider raw payload。

验收：

- `npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-ai-responder.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts`
- 新增 reply controller 共置测试，覆盖 streaming append/update、chat-failed、chat-completed title task、pet emotion/action suggestion persistence dispatch。
- `npm run build`

### Wave 6：测试跟随职责拆分

目标：

- 在生产拆分稳定后，把 `src/chat/pet-chat-app.test.ts` 中纯 session、persistence、attachment、AI projection、companion lifecycle 测试迁移到对应共置测试。
- `pet-chat-app.test.ts` 保留 mount 集成、DOM contract 和关键用户流。

边界：

- 测试拆分不改变断言语义。
- 不为了降低行数删除覆盖。
- `pet-chat-app.test.ts` 应逐步从“大量内部状态断言”收敛为 mount smoke、DOM contract 和关键跨模块用户流。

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

- `src/chat/pet-chat-app.ts` 不再承载 session persistence、session search、session commands、attachment projection、AI reply 周边状态 / trace / title / persistence helper 和 companion stage lifecycle 的完整实现；AI responder loop 作为组合入口 glue code 保留。
- `mountPetChatApp` 可以用一段话说明为“创建聊天 app controller、渲染 layout、绑定 DOM 事件并串联外部 adapters”。
- `src/chat/pet-chat-app.ts` 行数稳定降到 1500-2000 行区间；若未来完整下沉 reply controller，再评估是否下探到 1200-1500 行。
- 后续新增聊天 UI 主流程时，有明确模块落点。
- 长期事实变化稳定后，回填 `docs/architecture/codebase-organization.done.md` 和必要的聊天产品 / 架构文档。
