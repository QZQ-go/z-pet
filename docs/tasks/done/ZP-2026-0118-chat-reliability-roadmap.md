ID: ZP-2026-0118
Kind: feature
Priority: P0
Title: 桌宠聊天稳定性与表现联动收敛路线
Owner: qzq
Created: 2026-10-11
Updated: 2026-10-12
Scope: chat, ai, pet-presence, persistence
Source: 用户确认的桌宠产品取舍（2026-10-11）；docs/material/reports/bitfun-zcode-chat-window-gap-research-2026-10-11.md
Parent: -
Children: ZP-2026-0118.1, ZP-2026-0118.2, ZP-2026-0118.3, ZP-2026-0118.4, ZP-2026-0118.5
Depends-On: ZP-2026-0018
Related: ZP-2026-0017, ZP-2026-0075, docs/architecture/ai/companion-chat-framework.doing.md, docs/design/chat-window-ui-design.md

# 桌宠聊天稳定性与表现联动收敛路线

## 目标

在桌宠表现优先的前提下，把 AI 聊天收敛到稳定、可恢复、状态诚实的基础能力。用户应能明确知道本轮是在思考、生成、被停止、失败还是完成；关闭或重开窗口不应造成已显示内容、草稿或会话历史的静默丢失；聊天状态必须正确驱动桌宠 thinking / idle / error 等表现。

本路线不追求把聊天做成通用 Agent 工作台，优先修复会直接破坏陪伴体验的可靠性问题。

## 子任务与顺序

1. [ZP-2026-0118.1](../done/ZP-2026-0118.1-chat-turn-lifecycle-and-pet-presence.md)：回合状态闭环与桌宠表现联动（P0，已验收）。
2. [ZP-2026-0118.2](../done/ZP-2026-0118.2-chat-message-persistence-integrity.md)：消息与会话持久化完整性（P0，已验收）。
3. [ZP-2026-0118.3](../done/ZP-2026-0118.3-chat-session-draft-retention.md)：会话草稿保留与输入稳定性（P1，已验收）。
4. [ZP-2026-0118.4](../done/ZP-2026-0118.4-interrupted-chat-recovery.md)：中断回合的诚实状态与重试（P1，已验收）。依赖 0118.1、0118.2，不恢复后台网络任务，只恢复已显示内容和用户控制权。
5. [ZP-2026-0118.5](../done/ZP-2026-0118.5-context-budget-user-feedback.md)：上下文预算的低噪音提示（P1，已验收）。在现有预算和摘要策略上补可见反馈，不引入 token 仪表盘或手动记忆系统。

## 共同验收基线

- 每个回合只有一个明确终态；迟到的 provider / native / Pi 事件不能改写新会话、新套组或已结束回合。
- 桌宠表现与聊天状态同步：开始或生成中进入 thinking，完成回到正常陪伴，停止 / 失败 / 中断有明确但不夸张的回退表现；不会永久卡在 thinking。
- 停止、失败、重试、编辑和 fork 都不制造重复用户消息、重复 assistant 消息或错误会话归属。
- 不新增后台任务、跨重启继续生成、通用 Agent event log、工作目标 / 计划、普通消息文档附件、远程控制或语音能力。
- 子任务完成时至少运行对应 Vitest 定向测试、`npm run build` 和 `npm run docs:check`；涉及聊天 UI 的任务补充 WebView / 浏览器窄宽度与键盘路径验收。

## 实施边界

- 继续使用现有 `ConversationStore` / SQLite、`CompanionAgentBridge`、`PetChatReplyController`、presence router 和既有 provider / native transport，不因为对标产品新增 sidecar 或 supervisor。
- 如果需要为中断或消息终态增加 metadata，优先采用最小 provider-neutral 字段，并保持历史消息可读；不把 provider 原始 payload 或模型思维链写入聊天历史。
- “可靠”包括失败可见和可重试，不承诺网络异常、进程崩溃或操作系统强杀下的绝对零数据丢失；对无法确认的状态必须显示中断 / 未保存，而不是伪装完成。

## 验收结果记录

实施完成后在本节追加各子任务的测试命令、覆盖路径、已知限制和桌宠表现验收证据；所有子任务完成并回填后，本路线收尾为 done。

2026-10-11：0118.5 已完成本轮预算 typed signal、user metadata / SQLite v9 增量列和 composer 可展开 / 忽略提示。完整 Vitest 4216 项通过、1 项跳过，构建通过，原生数据库 48 项通过，浏览器 1100×760、820×620、560×420 验收无横向溢出并验证焦点、滚动与重开。结果不进入模型 / presence，未改变预算和摘要算法；正式集成的迁移风险及未覆盖的真实 provider / 原生 E2E 见子任务证据。

2026-10-12：0118.4 完成停止 / 失败 / 中断归一、请求前落盘空占位和保留旧尝试的显式重试。完整 Vitest 4269 项通过、1 项跳过，生产构建通过；macOS 隔离 WebView 使用真实 SQLite 两次进程启动完成 7 项恢复验收，未调用真实 provider。范围与可复现入口见子任务证据。

2026-10-12：0118.1、0118.2、0118.3 完成最终集成验收并移入 `done/`。当前 `dev` 集成分支 `npm test -- --reporter=dot` 通过（337 个测试文件，4267 passed、1 skipped），`npm run build`（Pi runtime、TypeScript、Vite）和 `npm run docs:check` 通过；聊天 SQLite 原生测试通过。隔离桌面 WebView `seed` / `reopen` 复跑通过 7 项真实 SQLite 恢复检查，回执见 `local/e2e/chat-recovery/com.qzq.zpet.recovery-1791789327779/report.json`。三档浏览器验收覆盖聊天窗口、thinking / stop 收束、会话草稿切换与焦点 / 溢出；真实 provider 故障注入和 DComp 实机仍不属于本路线默认门禁。

## 收尾记录（2026-10-12）

所有五个子任务均已进入 `done/`，回合终态、桌宠表现、消息持久化、中断恢复、会话草稿和上下文预算反馈均完成回填。本路线目标达成；后续真实 provider 故障注入或 DComp 专项验收如需扩大范围，应另建任务。

