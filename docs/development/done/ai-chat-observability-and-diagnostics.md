# AI Chat Observability and Diagnostics Roadmap

> 类型：development task plan
> 创建日期：2026-06-01
> 状态：done（2026-06-02）
> 关联 issue：`docs/issue/closed/2026-06-01-ai-chat-thinking-feedback-observability-gap.md`、`docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md`
> 关联长期文档：`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/runtime/pet-orchestrator-design.done.md`、`docs/architecture/state/preferences-state.done.md`

## 背景

AI 聊天窗口、跨窗口事件、主桌宠 runtime、动作组 trigger binding 和聊天 SQLite 历史已经具备第一层功能闭环。但 2026-06-01 的 thinking feedback 实机问题暴露出一个更基础的工程缺口：链路可以失败，而且失败点可能完全不可见。

当前典型排查路径仍依赖：

- 用户截图；
- WebView DevTools 中临时 console；
- 手动读取本机 localStorage / SQLite；
- 阅读代码推断某一跳是否执行；
- 用测试覆盖局部纯函数，而不是证明多窗口链路真实可达。

这会让“聊天 UI 已经 thinking，但主桌宠没动”这类问题变成猜谜。我们需要补的不是散落的 `console.log`，而是一条本机、脱敏、可复制、可端到端验证的观测链路。

## 目标

- 建立 AI chat action / presence 链路的最小 flight recorder。
- 让 emit、listen、adapter、runtime command、mode change 和 render snapshot 都能留下脱敏结果。
- 去掉关键链路上的静默失败，至少把失败写入本机 trace。
- 让用户或开发者无需打开 DevTools，就能复制最近一次失败诊断。
- 让端到端验证能证明 chat window -> main window -> runtime command 的实际链路，而不是只证明局部函数。

## 非目标

- 不把产品改成通用日志查看器。
- 不记录 API key、Authorization header、provider 原始 response body、完整请求 / 响应 payload、raw stream chunk 或本机敏感路径。
- 不把 provider 调试信息直接展示在普通聊天气泡里。
- 不引入远程遥测或自动上传日志。
- 不在第一版重构全部 Tauri command 错误处理。
- 不把 runtime 改成理解 AI provider、MCP 或外部协议的日志中枢。

## 设计原则

### Trace 优先于普通日志

本路线优先记录“某一轮聊天动作链路每一跳发生了什么”。每条记录应至少能回答：

- 哪一轮聊天：`traceId`、`conversationId`、`messageId`；
- 哪个窗口和模块：`sourceWindow`、`step`；
- 输入摘要是什么：`payloadSummary`；
- 结果是什么：`result`、`reason`；
- 什么时候发生：`createdAt`。

普通文本日志可以存在，但不能替代可查询、可复制、可关联的 trace。

### 低敏摘要，不保存秘密

trace 只保存应用级摘要。允许保存 action token、presence slot、trigger token、mode、visual slot、asset key、provider id、model id、apiFormat、脱敏 error code 等低敏字段。

禁止保存：

- API key / token；
- Authorization header；
- provider 原始响应体；
- provider raw stream chunk；
- 完整请求 payload；
- 包含 secret 的 URL；
- 本机凭据路径或可分享套组不应携带的私密数据。

### 关键失败不能静默

下面这些位置不应继续 `.catch(() => {})` 后无痕吞掉：

- 聊天窗口发出 pet action / presence event；
- 主桌宠窗口 listener 挂载失败；
- bridge 调用 runtime adapter 失败；
- adapter 拒绝或忽略 runtime request；
- runtime 因 action unavailable / trigger missing / mode unavailable 而 no-op；
- render asset resolution 失败或落到 fallback。

第一版不要求这些错误都打断用户流程，但必须能在本机诊断里看见。

### Runtime 仍只消费受控命令

observability 不能反向打破 runtime 边界。AI / chat 侧可以记录 runtime command 的请求和结果，但 runtime 仍只执行 `play-action-group` 等受控命令，不解析 provider stream、聊天文本或外部协议。

## 建议数据模型

第一版可以先用 renderer 内存 ring buffer；如果需要跨重启排查，再落 SQLite 或 app data JSON。字段建议保持稳定，避免后续迁移成本过高。

```ts
type AiChatTraceEvent = {
  id: string;
  traceId: string;
  createdAt: string;
  sourceWindow: "chat" | "main" | "tauri" | "unknown";
  step:
    | "chat-lifecycle"
    | "presence-routed"
    | "event-emit"
    | "event-listen"
    | "adapter-dispatch"
    | "runtime-command"
    | "runtime-mode"
    | "render-snapshot"
    | "diagnostic-export";
  conversationId?: string;
  messageId?: string;
  payloadSummary?: Record<string, string | number | boolean | null>;
  result: "ok" | "ignored" | "rejected" | "failed";
  reason?: string;
};
```

长期如果进入 SQLite，应优先通过 `ConversationStore` 或独立 typed diagnostic store 暴露查询，不让 UI 直接接触 SQL。

## 波次 0：计划入轨与边界固定

状态：done（2026-06-01）。

目标：

- 将 AI chat observability 作为独立 development 路线纳入文档体系。
- 明确它和 `Product Trust and Recovery` 的关系：后者偏产品错误体验与恢复路径，本路线偏工程 trace、runtime snapshot 和多窗口验证。
- 明确短期先服务 AI thinking / pet action 链路，不扩展成全应用日志平台。

验收：

- [x] 本文档进入 `docs/development/README.md` 的 Active 列表。
- [x] `docs/issue/closed/2026-06-01-ai-chat-thinking-feedback-observability-gap.md` 后续可以按本文波次拆任务。

完成后回填：

- 暂不回填长期架构文档；等 trace store、runtime result 或 diagnostic export 落地后同步对应 architecture。

## 波次 1：最小 flight recorder

状态：done（2026-06-01）。

目标：

- 建立只覆盖 AI chat action / presence 的本机 trace store。
- 先记录聊天窗口内可确定的生命周期与路由结果，不急着跨窗口持久化。

建议改动：

- 新增 `src/chat/pet-chat-observability.ts` 或等价模块，提供小型 ring buffer 与 typed append/list/copy API。
- 在 `src/chat/pet-chat-app.ts` 的 `routePresenceFeedback()`、`startReplyForSession()`、`chat-failed`、`pet-action-suggested` 等点写入 trace。
- 给本地 thinking round 生成或派生稳定 `traceId`，贯穿 `conversationId + messageId`。
- trace payload 只保存低敏摘要，例如 event type、presence slot、action token、error kind。

代码入口：

- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-presence-feedback-router.ts`
- `src/chat/pet-chat-action-events.ts`
- `src/chat/conversation-store.ts`

验收：

- [x] 发送一条消息后，本机能列出最近一次 `chat-lifecycle -> presence-routed` trace。
- [x] `chat-failed` 会记录 error kind，但不记录 provider raw body 或 secret。
- [x] 单测覆盖 trace 写入、ring buffer 上限和敏感字段过滤。

落地记录：

- 新增 `src/chat/pet-chat-observability.ts`，提供 renderer 本机内存 ring buffer、typed append/list/clear API、稳定 round `traceId` 派生与低敏 redaction。
- `src/chat/pet-chat-app.ts` 已在本地 thinking lifecycle、AI Gateway lifecycle event、presence router 结果、`chat-failed`、`pet-action-suggested` / `pet-emotion-suggested` 摘要点写入 trace。
- 诊断写入失败不会中断聊天 UI、presence callback 或动作建议 callback。

建议验证：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/chat/pet-chat-presence-feedback-router.test.ts
npm run build
```

## 波次 2：去掉跨窗口静默失败

状态：partial（2026-06-01；chat window emit 与 main window listener / adapter dispatch 已接入 trace，transport ack / dedupe 未收口）。

目标：

- 让 chat window emit、main window listen 和 bridge dispatch 的失败或拒绝都有 trace。
- 不再让关键 `.catch(() => {})` 直接无痕吞掉。

建议改动：

- 扩展 `src/bootstrap/chat-view.ts`，emit action / presence 成功或失败都写 trace。
- 扩展 `src/pet-app/chat-action-bridge.ts`，listener 挂载失败、adapter rejected / ignored / accepted、dispatch throw 都写 trace。
- `dispatchPetChatPresenceFeedbackToRuntime()` 和 `dispatchPetChatActionSuggestedToRuntime()` 的返回结果进入 trace，而不是只用于单测。
- 如果当前跨窗口 trace store 不能共享，先在两个窗口分别保留同一 `traceId` 的本地 trace，并在导出时标明 `sourceWindow`。

代码入口：

- `src/bootstrap/chat-view.ts`
- `src/pet-app/chat-action-bridge.ts`
- `src/chat/pet-chat-action-events.ts`
- `src/chat/pet-chat-action-runtime-adapter.ts`

验收：

- [x] emit 失败能在 chat window trace 中看到 `event-emit failed`。
- [x] listener 挂载失败能在 main window trace 中看到 `event-listen failed`。
- [x] trigger disabled / action unavailable 能在 trace 中看到 rejected reason。
- [x] 用户聊天不因诊断写入失败而中断。
- [ ] 独立 transport 边界、ack、dedupe 与 fallback hardening 留到 Wave 5。

落地记录：

- `src/bootstrap/chat-view.ts` 不再对 action / presence emit 做完全无痕 `.catch(() => {})`，成功和失败都会写入 `event-emit` trace。
- `src/pet-app/chat-action-bridge.ts` 已记录 main window `event-listen`、adapter dispatch accepted / ignored / rejected / failed，以及 listener 挂载失败。
- 当前仍是各窗口本地 trace store；导出入口和跨窗口合并留到 Wave 4 / Wave 5。

建议验证：

```bash
npx vitest run src/chat/pet-chat-action-events.test.ts src/chat/pet-chat-action-runtime-adapter.test.ts src/pet-app/chat-action-bridge.test.ts
npm run build
```

## 波次 3：runtime command result 与 render snapshot

状态：done（2026-06-01）。

目标：

- 区分 adapter accepted、runtime accepted、mode changed、render completed。
- 给主桌宠窗口提供最近一次 runtime / render 快照。

建议改动：

- 让 `PetRuntime.dispatch()` 对 `play-action-group` 返回结构化结果，至少包含：

```ts
type PetRuntimeCommandResult =
  | { status: "accepted"; mode: string; actionToken: string; actionGroupId?: string }
  | { status: "ignored"; reason: "unavailable-action" | "unsupported-command" }
  | { status: "failed"; reason: string };
```

- 在 runtime mode change / render 完成时更新最近快照：

```ts
type PetRuntimeDiagnosticSnapshot = {
  mode: string;
  visualSlot: string;
  actionToken?: string;
  actionGroupId?: string;
  appliedActionId?: string;
  assetKey?: string;
  assetSrcKind?: "system" | "user" | "app-data" | "unknown";
  updatedAt: string;
};
```

- bridge 把 runtime command result 写入 trace。
- renderer 或 image manager 只暴露低敏 asset 摘要，不暴露本机敏感路径。

代码入口：

- `src/runtime/pet-runtime.ts`
- `src/runtime/pet-runtime-contract.ts`
- `src/runtime/pet-runtime-renderer.ts`
- `src/asset-store/pet-appearance.ts`
- `src/pet-app/chat-action-bridge.ts`

验收：

- [x] `play-action-group` action unavailable 时返回 `ignored`，不再静默 `Promise.resolve()`。
- [x] thinking command accepted 后，trace 能看到 runtime result 和最近 mode / visual slot。
- [x] render snapshot 能说明是否解析到 `feedback-thinking` 对应视觉，不要求暴露完整文件路径。
- [x] 现有 runtime 行为不回退。

落地记录：

- `src/runtime/pet-runtime-contract.ts` 新增 `PetRuntimeCommandResult` 与 `PetRuntimeDiagnosticSnapshot`，`PetRuntime.dispatch()` 现在返回 accepted / ignored / failed 形态的结构化结果。
- `src/runtime/pet-runtime.ts` 维护最近一次低敏 runtime / render snapshot，包含 mode、visualSlot、actionToken、actionGroupId、appliedActionId、assetKey 与 assetSrcKind，不暴露本机完整素材路径。
- `src/pet-app/chat-action-bridge.ts` 已把 runtime command result 写入 `runtime-command` trace，并把 snapshot 写入 `render-snapshot` trace；adapter result 与 runtime result 仍分层记录。
- `src/chat/pet-chat-observability.ts` 的 redaction 允许低敏 action / trigger token 进入 trace，但仍会脱敏 secret-like value、敏感 key 和本机路径。

建议验证：

```bash
npx vitest run src/runtime/pet-runtime.test.ts src/pet-app/runtime-sync.integration.test.ts src/pet-app/app.integration.test.ts
npm run build
```

完成后回填：

- [x] 更新 `docs/architecture/runtime/pet-runtime.done.md` 的 runtime command result / diagnostic snapshot 边界。

## 波次 4：诊断复制 / 导出入口

状态：done（2026-06-01）。

目标：

- 用户报告“聊天正在想但桌宠没动”时，可以复制最近一次脱敏诊断，而不是截图和猜测。
- 诊断入口服务排障，不变成普通聊天 UI 噪音。

建议改动：

- 在控制台 AI 设置页或隐藏开发诊断区域增加“复制最近聊天动作诊断”入口。
- 导出内容包括最近 N 条 trace、active trigger binding、available action tokens、last runtime snapshot、app mode。
- 诊断文本必须经过 redaction，禁止输出 secret、provider raw body、本机敏感路径。
- 如果 trace 不完整，明确显示缺少哪个窗口或哪个步骤。

代码入口：

- `src/console/ai-settings-panel.ts`
- `src/console/ai-settings.ts`
- `src/chat/pet-chat-observability.ts`
- `src/pet-app/chat-action-bridge.ts`
- `src/pet-app/runtime-projection.ts`

验收：

- [x] 用户能复制最近一次 trace 文本。
- [x] 文本能定位失败大类：chat lifecycle、transport、bridge、adapter、runtime command、mode change 或 render。
- [x] 无 trace 时显示清晰空态。
- [x] 导出内容不包含 API key、Authorization、provider raw payload 或完整本机路径。

落地记录：

- `src/chat/pet-chat-observability.ts` 现在提供 `createRedactedAiChatDiagnosticCopy()`，导出最近 trace、缺失窗口 / 步骤提示、runtime projection / snapshot 摘要，并复用低敏 redaction。
- `defaultAiChatTraceStore` 增加 best-effort localStorage 持久化；chat / main / console 窗口在同源 storage 可用时能共享最近 trace，失败时仍回退到本窗口内存 ring buffer。
- `src/console/ai-chat-action-diagnostic.ts` 从当前偏好生成 active suite 的 `ai.presence.thinking` trigger binding、available action tokens 与 `feedback-thinking` 可用性摘要。
- AI 设置页新增“聊天动作诊断”区域与“复制聊天动作诊断”按钮；复制内容为脱敏 JSON，普通 UI 只显示 trace 数量、thinking 绑定和动作可用性。
- 当前 console window 不能直接读取主桌宠 runtime 实例的 `getDiagnosticSnapshot()`，导出中以 `runtimeSnapshot.status = "not-shared-with-console-window"` 明确标注；最近 render snapshot 仍可从 trace 中读取。

建议验证：

```bash
npx vitest run src/chat/pet-chat-observability.test.ts src/console/ai-settings-panel.test.ts
npm run build
```

## 波次 5：多窗口 transport hardening 与端到端验证

状态：done（2026-06-02；transport envelope / ack / dedupe / trace 与真实 Tauri dev / production app 多窗口 smoke 均已收口）。

目标：

- 把 Tauri event、target window、ack、dedupe 和 fallback 的责任收口到独立 transport 边界。
- 用真实多窗口验证证明 chat window -> main window -> runtime command 可达。

建议改动：

- 新增 chat action transport 模块，封装 emit/listen/ack/dedupe。
- 评估是否从广播 `emit` 收口到定向 `emitTo("main", ...)`，并明确窗口 label 约束。
- 如果保留 localStorage fallback，必须验证 Tauri 多 WebView 下 `storage` event 是否可靠，并让 fallback 自身可诊断。
- 增加端到端测试或 Tauri-level smoke test，覆盖 dev 和 production build 形态的关键路径。

代码入口：

- `src/chat/pet-chat-action-events.ts`
- `src/bootstrap/chat-view.ts`
- `src/pet-app/chat-action-bridge.ts`
- `src-tauri/tauri.conf.json`
- `src-tauri/src/lib.rs`

验收：

- [x] 至少一个端到端验证证明 chat window 发出的 thinking presence 能被 main window 收到并触发 runtime command。
- [x] transport ack 超时、重复事件、listener 未挂载都有可诊断结果。
- [x] dev server 与 production build 的窗口 label / capability 行为一致或有明确差异记录。

落地记录：

- 新增 `src/chat/pet-chat-action-transport.ts`，把 action / presence 的跨窗口事件封装为带 `transportId`、`sourceWindow`、`targetWindow` 和 version 的 envelope。
- chat window emit 现在会等待 main window ack；ack 成功写入 `event-emit ok` trace，ack timeout / listen 失败继续写入 `event-emit failed` trace。
- main window listener 会对 envelope 回 ack，并对重复 `transportId` 做 dedupe；重复事件写入 `event-listen ignored` trace，但不会再次 dispatch runtime command。
- malformed / legacy payload 仍会传给 runtime adapter 拒绝，避免 transport hardening 打断既有诊断路径。
- 当前仍使用 Tauri broadcast `emit` 加 envelope target 校验；是否切到 `emitTo("main", ...)` 需要配合 capability 与实机 smoke test 单独验证。
- 代码事实显示 dev 与 production build 共用 `src-tauri/tauri.conf.json`、`src-tauri/capabilities/default.json` 与同一套窗口 label 假设；差异主要是前端来源（dev: `http://localhost:1420`，production: `../dist`）。当前仍依赖 Tauri 默认主窗口 label `main`，并由 capability 同时允许 `main` / `pet-chat` 使用 event emit / listen，因此需要实机 smoke 证明两个形态下 ack 行为一致。
- 新增 `src/bootstrap/chat-transport-smoke-view.ts` 和 `Z_PET_CHAT_TRANSPORT_SMOKE=1` 启动钩子：smoke main window 挂载真实桌宠 runtime，随后创建真实 `pet-chat` WebView 发出 `presence-started/thinking`，并用同一个 `traceId` 验证 `event-emit -> event-listen -> adapter-dispatch -> runtime-command -> render-snapshot`。
- 新增 `ops/check-chat-transport-smoke.mjs` 与 npm scripts，按 dev / production bundle id 隔离读取 WebKit localStorage trace，避免旧 trace 或不同形态互相污染。
- 2026-06-02 已验证 dev 与 production `.app`：trace 均覆盖 `chat:smoke-conversation:smoke-message` 的 5 个必需步骤，`runtime-command` 与 `render-snapshot` 均落到 `feedback-thinking` / `thinking-tilt`。

建议验证：

```bash
npx vitest run src/chat/pet-chat-action-events.test.ts src/pet-app/chat-action-bridge.test.ts
npm run build
npm run tauri:build -- --bundles app
npm run smoke:chat-transport:dev
npm run smoke:chat-transport:prod
```

smoke 命令会启动真实 Tauri 多窗口链路并在成功或超时后关闭进程。production smoke 依赖已存在的 `.app` 产物，因此应先运行 `npm run tauri:build -- --bundles app`。

## 波次 6：AI chat failure diagnostic 对齐

状态：done（2026-06-01；chat-failed metadata、失败历史聚合与诊断导出分组已完成最小对齐；native runner 更丰富 diagnostic summary 留作后续增强）。

目标：

- 将本路线的 trace 与 `Product Trust and Recovery` 中的 chat-failed metadata 路线对齐。
- 让“provider 请求失败”和“桌宠动作链路失败”都能进入同一个脱敏诊断心智。

建议改动：

- `chat-failed` event metadata、`ConversationStore.getAiFailureDiagnostics()` 和 trace export 共享 error kind / provider / model / apiFormat 的低敏字段命名。
- 如果 native chat runner 未来返回 diagnostic summary，trace 只保存 summary，不保存 provider raw body。
- 诊断入口可以同时显示最近聊天失败和最近动作链路失败，但两者保持分组。

代码入口：

- `src/ai/ai-chat-events.ts`
- `src/ai/ai-gateway.ts`
- `src/ai/ai-tauri-text-chat-runner.ts`
- `src/chat/conversation-store.ts`
- `src-tauri/src/commands/chat_database.rs`

验收：

- [x] 连接失败能回答 provider/model/apiFormat/errorKind。
- [x] thinking 动作失败能回答 presence/transport/runtime/render 哪一跳失败。
- [x] 两类诊断都遵守同一套 redaction 规则。

落地记录：

- `src/ai/ai-chat-events.ts` 的 `chat-failed` event 增加可选 `messageId`、`providerId`、`modelId`、`apiFormat` 低敏诊断字段；旧 responder 仍可发送最小失败事件。
- `src/ai/ai-gateway.ts` 生成失败事件时会写入 route 后的 provider/model/apiFormat 与 messageId，不保存 API key、Authorization、provider raw body 或完整请求 payload。
- `src/chat/pet-chat-app.ts` 持久化 assistant failure message 时写入 `{ errorCode, providerId, modelId, apiFormat }` metadata；`includeInAiHistory: false` 仍保持，失败提示不会进入下一轮模型上下文。
- `src/chat/pet-chat-observability.ts` 的诊断导出新增 `chatFailures` 分组；动作链路 trace 仍保留在 `trace` 分组，两类诊断共享 redaction。
- `src/console/ai-chat-action-diagnostic.ts` 可接收最近 AI failure summaries 并以 `errorKind/providerId/modelId/apiFormat/count/latestCreatedAt` 输出到脱敏诊断 JSON。

完成后回填：

- [x] 更新 `docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md` 与 `docs/issue/closed/2026-06-01-ai-chat-thinking-feedback-observability-gap.md` 的阶段状态。
- [x] 同步 `docs/architecture/ai/ai-chat-runtime-events.done.md` 中的诊断边界。

## 风险与注意事项

- **trace store 过早泛化。** 第一版只覆盖 AI chat action / presence，不要直接变成全应用日志平台。
- **泄露敏感信息。** 所有入口都必须有 redaction 测试，尤其是 provider 错误、URL、路径和 payload。
- **诊断影响用户体验。** trace 写入失败不能让聊天失败，也不能让桌宠动作失败。
- **跨窗口状态割裂。** 如果 trace store 先在各窗口本地保存，导出时必须标明 sourceWindow 和可能缺失的窗口数据。
- **runtime result 影响现有测试。** 改 `dispatch()` 返回值时应保持调用方兼容，避免大面积同步改造。
- **测试绿不等于实机可达。** 多窗口 transport 最终仍需要真实窗口级验证，不能只停留在 wrapper 单测。

## 当前收尾状态

Wave 1-6 已完成并完成长期文档 / issue 回填。本文已从 Active 移入 `docs/development/done/`；后续如果要扩展更完整的 Tauri e2e 框架，应另开独立 development 路线，而不是继续扩大本路线范围。
