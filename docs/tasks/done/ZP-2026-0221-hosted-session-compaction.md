ID: ZP-2026-0221
Kind: feature
Priority: P1
Title: 让宿主路径上的长会话压缩后继续
Created: 2026-12-19
Updated: 2026-12-22
Depends-On: ZP-2026-0216, ZP-2026-0195
Related: ZP-2026-0220, ZP-2026-0118.5, ZP-2026-0149.1

# 让宿主路径上的长会话压缩后继续

## 当前交接摘要

worker、Rust 宿主存储、会话恢复和用户提示均已接通。Pi 1.5.2 的 `prepareCompaction()` 提供原生历史投影与保留边界，`SessionManager.appendCompaction()` 写入原生条目；锁定版 `compact()` 会额外调用模型生成摘要。由于 [ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md) 明确决定首版不发摘要模型请求，本实现沿用聊天裁剪中的确定性有界摘录策略，并保留 Pi 的原生压缩边界、条目与分支语义。这是已接受的 ADR 与任务草案间冲突的明确处理。

压缩提交仅向宿主上报种类、ID 与父 ID；宿主记录低敏布尔事实，冷启动恢复和展示索引修复保留该事实，前端把对应用户轮次标为 `contextBudget: summarized`。worker 与相关 UI 聚焦测试 177 项、压缩冷启动 / 展示索引修复 Rust 测试 1 项已通过。全量 `npm test`、`npm run build`、`npm run docs:check` 和 `cargo test --lib` 均已通过。中文用量差值取自合成回环夹具，未采集真实服务商样本。

## 目标与验收

- 会话的有效历史逼近模型窗口时写入一次压缩条目，之后同一会话可以继续对话。被工具结果推到窗口上限的会话，下一条消息仍得到完整回复。
- 使用锁定版 Pi 的原生历史投影、保留边界与 `compaction` 条目格式，保留近期原文并让更早内容以有界上下文摘录进入有效历史；完整记录仍留在会话文件供展示和检索。Pi 1.5.2 的 `compact()` 会通过额外模型请求生成摘要；该行为与 ADR 0015 首版“不使用模型生成压缩摘要”的已接受决定冲突，因此首版依据既有 `createTemporaryAiContextSummary` 策略写确定性摘录，不调用 `compact()`。后续若产品决定启用模型摘要，应另行评估请求次数、等待、凭据与敏感数据边界。
- 压缩条目经会话 worker 写入，Pi 会话文件保持只有一个写入方。宿主经提交帧得知压缩发生，并把提示记在对应轮次。
- 用户在压缩发生的那一轮看到一次轻提示，沿用既有轮次提示的位置与降噪规则。不新增常驻面板、token 仪表盘或手动压缩按钮。
- 必要提示块与当前消息本身无法在预算内共存时，仍是零次模型调用的显式拒绝。
- 停止、重试、编辑、从较早回复创建分支、冷启动结算与展示索引重建，在含压缩条目的会话文件上行为不变。编辑压缩点之前的消息或从更早的回复分支后，下一轮不得立即再次超限。
- 短对话零变化：不触发压缩，不多一次模型调用，不出现提示。
- 记录中文场景下 worker 估算用量与模型实际用量的差，据此确定触发阈值的安全余量。现有估算按 3.5 字符折算一个 token，对中文偏乐观。
- 补充回环模型下的超限续聊、只压缩一次、分支 / 重试 / 编辑、冷启动与索引重建测试。提交前运行 `npm test`、`npm run build`、`npm run docs:check`，以及受影响的 Rust 与 Pi worker 测试。

## 实施入口

- 超限判定与上下文估算在 `ops/pi/agent.mjs`，会话上下文与提交帧在 `ops/pi/session-turn.mjs`。
- Pi 内核已支持压缩条目，会话上下文在条目存在时会省略更早的条目。可行性验证见 `ops/pi/session-spike/turn-context.mjs` 与[逐轮上下文验收](../../material/reports/pi-turn-context-acceptance-2026-12-04.md)。
- 确定性摘录规则可以参考 `src/chat/pet-chat-ai-message-projection.ts` 里不持久化的临时摘要；“已压缩”一档的提示文案与持久化标记已存在于 `src/chat/pet-chat-context-budget-feedback.ts`。
- 冷启动结算与索引重建读取会话文件：`src-tauri/src/commands/chat_turns/pi_history.rs`、`src-tauri/src/commands/chat_turns/projection.rs`。

## 实施与取舍

- `ops/pi/session-turn.mjs` 在当前用户消息提交后调用 Pi `prepareCompaction()`，将较早消息整理为限长摘录，再由同一个 worker `appendCompaction()`；会话文件没有第二写入方。摘录省略工具调用参数与 thinking，工具结果只留下省略标记。短轮次没有压缩提交或额外 provider 请求。
- Pi 1.5.2 将纯 cut-point 计算导出为 `prepareCompaction()`，完整 `compact()` 则调用 `generateSummaryWithUsage()` 并通过模型完成摘要。ADR 0015 的首版决策排除第二种路径；本任务不升级 Pi，也不改写该已接受产品边界。
- `TurnSnapshot.contextCompaction` 在 turns SQLite 中作为 durable boolean。冷启动从 Pi `compaction` 条目识别它，`chat.sqlite` 展示索引修复将其恢复为用户消息 `contextBudget: summarized`，会话窗口打开或切换时也只在消息 metadata 中保存该枚举。
- Pi request usage 与 worker 估算在诊断中并列记录。中文回环夹具使用 80 组重复中文细节，worker 估算 1,120 token、夹具 provider 回报 640 token，估算高 480 token；这是合成回环差值，不代表真实服务商抽样。触发阈值因此至少额外留 1,024 token（超过该夹具差值 544），随工具输出保留与窗口规模最多扩大到 4,096。未来获取不同模型的真实 usage 样本时仍可重新校准。

## 资源建议

低成本 Agent 适合在冻结后的边界内实现压缩写入、提交帧、轮次提示与回归测试。涉及 Pi 会话文件格式、worker 协议与冷启动结算的改动，在落地前由 GPT-6.3 Astra 复核恢复与分支契约。

## 依赖与边界

依赖 [0216](../done/ZP-2026-0216-chat-gap-refresh.md) 与已交付的宿主轮次（ZP-2026-0195），不依赖 0217。首版不采用模型生成的摘要，不提供手动压缩，不写入桌宠私人记忆，不改变应用退出后不自动续跑的规则。决策记录见 [ADR 0015](../../KB/decisions/0015-pi-session-kernel-and-host-control.md)。

## 验收与收尾

2026-12-22 验收完成。`npm test` 453 个文件、6541 项通过、2 项跳过；`npm run build`（含 Pi runtime bundle 与 Tauri 前端类型检查）通过；`npm run docs:check` 通过；`src-tauri` 下 `cargo test --lib` 894 项通过、20 项忽略。Pi worker 和 UI 定向套件 177 项通过；冷启动从 JSONL 恢复压缩标记、重建 hosted display index 的 Rust 回归通过。

会话 worker 的回环矩阵覆盖长中文压缩、只写一个 Pi checkpoint、完整保留新问题、避免重复 user entry、巨大工具结果后冷启动续聊、压缩点中断后的重试、从较早回复分支、编辑压缩点前的问题、必要上下文超限零 provider 调用和短对话单次 provider 调用。Pi 的完整摘要 API 本会额外发一次模型请求，已按 ADR 0015 排除，首版使用确定性有界摘录。provider usage 差值为合成回环样本，真实模型校准保留为后续观察。

另运行 `npm run ops:hosted-chat-webview-e2e`，实际 Tauri WebView hosted 路径全流程回执为 `status: pass`。该通用宿主集成演练不专门触发压缩；压缩路径本身由 Pi worker 回环矩阵和 Rust 恢复 / 索引测试覆盖。
