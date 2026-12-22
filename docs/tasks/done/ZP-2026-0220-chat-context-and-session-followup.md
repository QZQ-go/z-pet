ID: ZP-2026-0220
Kind: feature
Priority: P2
Title: 补齐长会话上下文与工作结果的可见体验
Created: 2026-12-19
Updated: 2026-12-22
Depends-On: ZP-2026-0216, ZP-2026-0221, ZP-2026-0217, ZP-2026-0218
Related: ZP-2026-0118.5, ZP-2026-0194

# 补齐长会话上下文与工作结果的可见体验

## 当前交接摘要

可见性切片已落地：宿主快照报告确实提交的 compaction checkpoint，界面将一次性提示映射到对应用户消息并保存既有 `contextBudget: summarized` 值。提示说明当前消息、必要规则、较近聊天和较早摘录的范围，不展示摘要正文或 token 数。修复了初次历史装载时提前写 metadata 会导致初始会话未替换的顺序问题，并增加真实挂载、持久化和重开回归。

收起窗口后的异步执行、轮次归属、工作事件次序、失败 / 中断终态及重开恢复由 [0217](../verifying/ZP-2026-0217-chat-event-stream-and-recovery.md) 和 [0218](../doing/ZP-2026-0218-companion-chat-experience.md) 的既有实现与测试承接。本任务沿用现有气泡与工作时间线，不引入任务收件箱、会话标签页或常驻 token 面板。压缩内核和原始历史事实由 [0221](./ZP-2026-0221-hosted-session-compaction.md) 承接。三档窗口与键盘行为已视觉检查，全量前端测试、构建、文档检查和 Rust 测试均通过。

2026-12-19 维护者确认：会话列表暂不增加固定 / 收藏，长会话定位沿用现有搜索与按套组的列表；token 仪表盘、任务收件箱与会话标签页不引入。

## 目标与验收

- 让用户识别当前会话模型实际收到的上下文范围及确实发生的预算裁剪。提示紧邻产生影响的轮次，避免不断重复的常驻状态面板。
- 让运行中、已完成、失败或中断的委托任务有明确的所属会话、可见终态和可回到的消息位置。后台完成不能未经操作抢焦点。
- 长会话定位沿用现有搜索与按套组的会话列表，暂不增加固定 / 收藏。不引入通用 Agent 仪表盘、任务收件箱、会话标签页或无证据的 token / 费用保证。
- 复用宿主轮次、会话索引和 [0217](../verifying/ZP-2026-0217-chat-event-stream-and-recovery.md) 的有序事件。用户看到的结果、工作日志和实际保存记录相符。
- 覆盖长会话、上下文裁剪、异步完成、失败和重开。焦点、阅读位置、当前桌宠身份与会话选择保持清楚。

## 资源建议

低成本 Agent 适合围绕已认可的文本提示、筛选、定位、可见状态和回执实现 UI / 测试。GPT-6.3 Astra 只需评审会改变陪伴层级、引入新任务工作台或扩展产品承诺的方向。

## 依赖与边界

依赖 [0216](../done/ZP-2026-0216-chat-gap-refresh.md)、[0221](./ZP-2026-0221-hosted-session-compaction.md)（压缩与提示的事实来源）、[0217](../verifying/ZP-2026-0217-chat-event-stream-and-recovery.md) 和 [0218](../doing/ZP-2026-0218-companion-chat-experience.md)。压缩本身由 0221 承接；会话并行策略、任务排队 / 打断、Agent 自主委托和可见模型推理不在范围内。

## 本次实现与验收入口

- `src-tauri/src/commands/chat_turns/store.rs` 在活动轮次中保存 compaction boolean；冷启动解析 Pi `compaction` 条目并补记。`projection.rs` 将该事实写入用户消息的 `context_budget = summarized`，索引修复也比较和恢复该字段。
- `src/chat/pet-chat-app.ts` 在加载与快照更新时将宿主 compaction 事实写到对应用户消息。`src/chat/pet-chat-hosted-turns.ts` 负责快照投影；同一提示在窗口重开后由历史 metadata 恢复。
- `src/chat/pet-chat-hosted-turns.test.ts` 覆盖 hosted projection 和真实挂载后保存 / 重开；`src/chat/pet-chat-context-budget-feedback.test.ts` 覆盖提示位置、降噪、聚焦和阅读位置；Rust `cold_start_settles_open_attempts_from_what_pi_committed` 覆盖含 checkpoint 的恢复与展示索引重建。
- 后台结果、失败、中断、异步补齐和窗口重建继续使用 0217 / 0218 已有测试，不复制第二套状态流。
- 浏览器视觉验收：`http://127.0.0.1:1420/?view=chat&assistantFixture=status-notices`，ego-browser，DPR 1。`1100×760` 文档 1100/1100、消息区 749/749；`820×620` 为 820/820、493/493；`560×420` 为 560/560、536/536。三档无文档或消息区横向溢出，输入区可见，提示在用户消息之后、工作过程之前。560×420 侧栏收至 0px，当前用户气泡顶部约 27px 位于窄消息区上沿之外；提示和完成结果仍在可见区。Enter 展开提示，Escape 收起并保留标题焦点。QA 截图仅在 `/tmp` 暂存，未入仓库。

## 验收与收尾

2026-12-22 验收完成。`npm test` 453 个文件、6541 项通过、2 项跳过；`npm run build`、`npm run docs:check` 与 `git diff --check` 通过；`src-tauri` 下 `cargo test --lib` 894 项通过、20 项忽略。重开回归确认 hosted snapshot 的 compaction 标记保存到用户消息 metadata 后仍能显示。

视觉检查覆盖 `1100×760`、`820×620` 与 `560×420`，DPR 1。三档文档和消息区均无横向溢出，提示锚定在用户轮次之后、工作过程之前，键盘展开与 Escape 收起保留焦点。小尺寸下当前用户气泡顶部有约 27px 超出消息区上沿，提示和后续内容仍可见，属于窄滚动区中的既有行为。截图仅暂存在 `/tmp`，未提交。

额外运行 `npm run ops:hosted-chat-webview-e2e`，实际 Tauri WebView 的隔离 profile 全流程回执为 `status: pass`、`failures: []`。该流程确认直接文件工具、后台气泡、跨窗停止、切宠、删除活动会话，以及强退后的中断结算和同会话续问；模型交互由回环服务驱动，临时 profile 在测试后清理。
