# AI Chat Thinking Feedback Observability Gap Issue

> 状态：closed（2026-06-12：Issue A/B/C/D、真实 dev/prod 多窗口 smoke 与 thinking UX acceptance 均已收口）
> 日期：2026-06-01
> 关联架构：`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/runtime/pet-orchestrator-design.done.md`、`docs/architecture/state/preferences-state.done.md`
> 触发场景：聊天窗口已经展示“正在想怎么回答…”，但主桌宠窗口没有切到 `feedback-thinking` 思考反馈动作

## 背景

本轮先后接入了真实 thinking 素材、旧偏好迁移、本地聊天生命周期提前触发，以及跨窗口事件定向发送 / storage fallback。测试与构建均能通过，但用户实机重启后仍观察到：

- 聊天 UI 进入 thinking 状态；
- 主桌宠仍显示 idle / 当前常规姿态；
- 截图无法判断事件是否到达主窗口、runtime 是否拒绝、或最终渲染是否被覆盖；
- 当前诊断主要依赖阅读代码、零散 console log 和用户截图。

这说明问题不只是某一个映射错误，而是“聊天生命周期反馈链路缺少可观测性与端到端验证”。

## 本轮暴露出的具体问题

### 1. 跨窗口日志不可用或不可定位

当前日志主要写到 WebView console。聊天窗口、主桌宠窗口、Tauri shell 和 Codex 终端是不同观察面：

- 用户截图看不到 WebView console；
- 主桌宠窗口是透明小窗口，用户通常不会打开它的 DevTools；
- `console.info/warn` 没有持久化，重启后丢失；
- 没有统一 trace id，无法把“一条用户消息”贯穿到 emit / listen / runtime dispatch / render。

这会导致排查仍然依赖“看代码猜哪一跳失败”。

### 2. 缺少端到端多窗口 transport 验证

现有测试覆盖了 `emit` / `listen` 包装函数、presence router 和 runtime adapter，但没有真实验证：

- `pet-chat` WebView 发出的事件能否被 `main` WebView 收到；
- Tauri `emitTo("main", ...)` 在当前窗口 label / capability / build 形态下是否可靠；
- storage fallback 在 Tauri WebView 同源 localStorage 下是否真的触发 `storage` 事件；
- dev server、生产 build、彻底重启后的行为是否一致。

因此单元测试绿并不能证明用户实机链路是通的。

### 3. Runtime dispatch 缺少结果回传

`dispatchPetChatPresenceFeedbackToRuntime` 可以返回 accepted / rejected，但进入 `runtime.dispatch({ type: "play-action-group" })` 后没有结构化结果：

- runtime 如果因为 unavailable、当前状态、计时器、模式切换或后续更新忽略命令，调用方不知道；
- bridge 只能知道 adapter 层 accepted，不能证明 runtime 已进入 `feedback-thinking`；
- `onModeChanged` 没有带上触发来源和 action group 信息。

这让“adapter accepted 但画面没变”和“adapter rejected”很难区分。

### 4. 最终渲染状态不可见

主桌宠窗口没有面向排障的当前状态快照。缺少这些可检查字段：

- 当前 runtime mode；
- 当前 applied action id；
- 当前 visual slot；
- 当前 resolved asset key / src；
- 最近一次 command 来源；
- 最近一次 trigger binding 解析结果。

即使事件到达，也无法快速确认最终是不是渲染了 `pet-xiaoz-feedback-thinking.webp`。

### 5. 旧偏好迁移缺少可审计结果

旧安装可能有这些历史状态：

- `ai.presence.thinking` 仍绑定到 `expression-confused`；
- active suite 缺少 `feedback-thinking` action group；
- 用户手动改过 trigger binding，迁移逻辑不应覆盖；
- localStorage / suiteLibrary 中 active suite 与默认模板不一致。

本轮补了迁移和测试，但实机仍失败，说明还需要能在运行时直接看到 active suite 的 trigger binding 与 available action group projection。

### 6. 聊天本地 lifecycle 与 AI Gateway lifecycle 的边界变复杂

为了让 thinking 更早触发，聊天 UI 在用户消息提交后生成本地 `chat-started`，真实 AI Gateway 后续 `chat-started` 复用同一组 id 去重。这暴露出：

- conversationId / messageId 必须严格一致；
- retry / regenerate / simulated reply / failed reply 都需要结束 thinking；
- 去重只能证明聊天 UI 不重复发 signal，不能证明跨窗口 transport 不重复送达；
- 这类生命周期事件需要专门的 tracing，而不是和 provider stream 混在一起看。

### 7. 兜底 transport 方案需要先设计再落地

本轮尝试从 Tauri event 扩展到 localStorage fallback，但这本身暴露出新问题：

- transport fallback 不应散落在业务事件文件里继续变长；
- storage event 是否适合 Tauri 多 WebView，需要独立验证；
- 需要 transport-level ack / dedupe / trace，而不是业务层临时 Set 去重；
- fallback 失败也要可诊断，否则只是多一条未知链路。

### 8. 用户可感知反馈与素材差异没有验收标准

从截图上看，用户需要看到明确的 thinking 姿态，但当前验收主要是“mode 切换 / src 命中”。还缺少：

- thinking 姿态与 idle 姿态的视觉差异验收；
- 进入 thinking 后最短可见时长；
- 被首个 delta 很快结束时是否仍应保留短暂动作；
- 被其他 action / scheduler / rest 状态打断时的优先级规则。

### 9. 缺少一键导出的本机诊断

类似 AI 连接失败诊断，本问题也需要一个本机可导出的脱敏诊断摘要，而不是让用户找 DevTools：

- 最近 N 条 chat action / presence trace；
- active trigger binding；
- available action group modes；
- last runtime command；
- last rendered mode / visual slot / asset key；
- app version / dev or build mode。

## 建议拆分

### Issue A：AI chat action flight recorder

建立统一 trace store，记录聊天动作链路每一跳，并提供复制 / 导出入口。

最小 trace 字段：

- `traceId`
- `createdAt`
- `sourceWindow`
- `step`
- `conversationId`
- `messageId`
- `payloadSummary`
- `result`
- `reason`

### Issue B：Multi-window event transport hardening

把 Tauri event、storage fallback、ack、dedupe 和 listen lifecycle 封装成独立 transport，补真实多窗口验证。

### Issue C：Runtime command result and render snapshot

让 runtime command 返回结构化结果，并暴露最近渲染快照，区分 command accepted、mode changed、asset resolved 与 render completed。

### Issue D：Preference projection diagnostics

在排障入口展示 active suite 的 `ai.presence.thinking` binding、`feedback-thinking` action group 是否存在、available action tokens 是否包含目标。

### Issue E：Thinking feedback UX acceptance

定义 thinking 动作的最短可见时长、优先级、被 delta 结束后的回落策略，以及素材差异验收。

## 验收标准

- [x] 用户报告“聊天正在想，但桌宠没动”时，可以不打开 DevTools，直接导出最近一次 trace。
- [x] trace 能明确定位失败发生在 chat lifecycle、transport、bridge、adapter、runtime command、mode change 或 asset render。
- [x] 至少有一个端到端测试覆盖 chat window -> main window -> runtime command 的真实 transport 行为。
- [x] active suite 的 trigger binding 和 action group availability 可以在诊断里直接看到。
- [x] thinking 姿态的用户可见行为有明确验收标准，不再只看代码映射。

## 2026-06-01 阶段回填

`docs/development/done/ai-chat-observability-and-diagnostics.md` 已完成 Wave 1-4 与 Wave 6：本机 trace store、跨窗口 emit/listen/adapter/runtime trace、runtime command result、render snapshot、诊断复制入口和 `chat-failed` 低敏失败 metadata 均已落地。Wave 5 的 transport envelope / ack / dedupe 也已完成代码层 hardening，但真实 Tauri dev / production 多窗口 smoke 或 e2e 仍是本 issue 的主要剩余缺口。

当前下一步应优先验证真实窗口链路，而不是继续扩展日志字段：在 dev 与 production app 中复现 thinking presence，复制聊天动作诊断，并确认同一 `traceId` 覆盖 `event-emit`、`event-listen`、`adapter-dispatch`、`runtime-command` 与 `render-snapshot`。

## 2026-06-02 阶段回填

`docs/development/done/ai-chat-observability-and-diagnostics.md` 已完成 Wave 5 收口并移入 Done。新增 `src/bootstrap/chat-transport-smoke-view.ts`、`ops/check-chat-transport-smoke.mjs` 与 `smoke:chat-transport:*` 命令，已分别验证 dev 与 production `.app` 的真实多窗口链路。

验证结果：同一 `traceId` `chat:smoke-conversation:smoke-message` 覆盖 `event-emit`、`event-listen`、`adapter-dispatch`、`runtime-command`、`render-snapshot`，并确认 runtime / render 最终落到 `feedback-thinking`、`thinking-tilt`。本 issue 现在剩余的是 Issue E：thinking 姿态的最短可见时长、优先级和视觉差异验收。

## 2026-06-03 阶段回填

聊天 thinking presence 已新增 scoped cancel 运行时语义：`presence-ended/thinking` 不再只停留在聊天本地状态，而会经 adapter 转成 `stop-action-group`，并只在当前 runtime 仍播放同一 `ai.presence.thinking` 绑定动作组时取消 thinking、回到主线状态。这样首个 `chat-text-delta` 到达后不会继续按完整 thinking action duration 播放，同时避免误打断用户点击反馈、assistant emoji 表情或其他 AI action。

## 2026-06-12 阶段回填

Issue E 已收口。新增 `src/chat/pet-chat-thinking-presence-visibility.ts` 作为聊天 thinking presence 的最短可见时长控制器，当前常量为 700ms。聊天内 companion stage bridge 与 main-window fallback bridge 都复用该控制器：只有 `presence-started/thinking` 被 runtime adapter 接受后，后续过快到达的 `presence-ended/thinking` 才会延迟到最短可见时长后再转成 scoped `stop-action-group`；如果 `ai.presence.thinking` 被禁用、绑定动作不可用或套组缺少 `feedback-thinking` 素材，则不会排延迟 stop，继续保持 rejected / idle 回落。

新增测试覆盖：

- `src/chat/pet-chat-thinking-presence-visibility.test.ts`：accepted thinking start 后的最短可见时长、start rejected 时不延迟、跨轮取消 pending stop；
- `src/chat/pet-chat-companion-stage-runtime-bridge.test.ts`：聊天内 embedded runtime 的快速 delta 延迟 stop；
- `src/pet-app/chat-action-bridge.test.ts`：main-window fallback 的快速 delta 延迟 stop，以及 thinking action unavailable 时不排延迟 stop。

验证：

```bash
npx vitest run src/chat/pet-chat-thinking-presence-visibility.test.ts src/chat/pet-chat-companion-stage-runtime-bridge.test.ts src/pet-app/chat-action-bridge.test.ts
npm run build
```
