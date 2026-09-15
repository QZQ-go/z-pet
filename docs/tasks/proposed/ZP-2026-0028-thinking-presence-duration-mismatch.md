ID: ZP-2026-0028
Kind: bug
Priority: P2
Title: 思考状态与桌宠 thinking 动作组时长不同步
Owner: qzq
Created: 2026-09-15
Updated: 2026-09-15
Scope: runtime,chat
Source: user-report-2026-09-15
Parent: -
Children: -
External-Issue: -
Severity: 体验缺陷，无崩溃
Depends-On: -
Related: docs/architecture/runtime/pet-scheduler-design.done.md, docs/architecture/ai/ai-chat-runtime-events.done.md

# 思考状态与桌宠 thinking 动作组时长不同步

## 问题

2026-09-15 用户与桌宠聊天时观察到：聊天窗口仍在等待模型回复（thinking 状态保持），但桌宠的思考动作已经提前停止、回到默认姿态。桌宠侧触发了一个固定时长的保底 return timer，与 AI 思考会话的真实时长脱节。

## 当前事实与入口

进入 / 退出 thinking 动作组是两条通道，"谁先到谁生效"：

1. **进入**：AI 聊天发出 `presence-started`（slot=`thinking`）后，经 `ai.presence.thinking` trigger 绑定派发 `play-action-group`（`src/chat/pet-chat-action-runtime-adapter.ts` 的 `dispatchPetChatPresenceFeedbackToRuntime`）。
2. **保底定时器**：`feedback-thinking` 是 temporary mode，`play-action-group` 处理时会安排固定时长 return timer（`src/runtime/pet-runtime.ts` 中 `scheduleActionGroupReturn(activeRuntimeActionGroup?.editable.durationMs)`）：
   - 时长优先取动作组 `editable.durationMs`；内置"思考反馈组"无单独默认值，走 `DEFAULT_ACTION_DURATION_MS = 5_000`（`src/suite/pet-action-editor-model.ts`），即默认 **5 秒**；
   - 动作组缺失时进一步回退 `PET_FEEDBACK_DURATION_MS = 2_000`（`src/runtime/pet-runtime-contract.ts`）。
3. **正常退出**：`presence-ended` → `stop-action-group` 立即回 idle。

结果：模型响应超过 5 秒（reasoning 模型常态）时，保底定时器先把桌宠拉回 idle，聊天窗口仍在等待流式回复，两侧状态不同步。

## 根因判断

`feedback-thinking` / `feedback-working` 的语义是 **presence（持续状态，有明确 start/end 事件）**，但 runtime 对所有 temporary mode 动作组统一施加一次性动作的固定时长保底逻辑。该保底对点击反馈、表情类一次性触发合理，对 presence 类触发常态性提前截断。

## 修复候选方向（待裁决）

1. **presence 类动作组不安排 return timer**，完全依赖 `presence-ended`；配套长 watchdog（如 2~3 分钟无心跳强制回收）防事件丢失（聊天窗口关闭、桥接断开）导致永久卡在 thinking。
2. **调大保底时长**（如 60~120 秒）。改动最小，但慢模型仍可能被截断，治标不治本。
3. **presence 会话化**：thinking presence 带会话 id，聊天侧会话清理联动回收动作组，runtime 侧只保留最终兜底。

涉及 runtime 与 chat adapter 两侧边界：需要把"presence 类 trigger（`ai.presence.thinking` / `ai.presence.working`）"与"一次性动作 trigger"在 runtime 命令处理中区分开。

## 非目标与风险

- 不改动点击反馈、表情、rest / free activity 的现有 return timer 语义。
- 方案 1 / 3 需要考虑 `presence-ended` 丢失路径（窗口销毁、桥接异常）的兜底，避免引入"永久 thinking"新缺陷。

## 复现

1. 配置可用的 AI provider，打开聊天窗口发送一条消息。
2. 等待超过 5 秒（选择响应慢的模型或 reasoning 模型更稳定）。
3. 观察：聊天窗口仍显示思考中，桌宠已回到 idle 姿态。

## 收尾记录

- 2026-09-15：用户确认本次不修复，仅登记留痕。根因链路与三个候选方向已记录，待后续裁决排期。
