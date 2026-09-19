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

## 修复前事实与入口

进入 / 退出 thinking 动作组是两条通道，"谁先到谁生效"：

1. **进入**：AI 聊天发出 `presence-started`（slot=`thinking`）后，经 `ai.presence.thinking` trigger 绑定派发 `play-action-group`（`src/chat/pet-chat-action-runtime-adapter.ts` 的 `dispatchPetChatPresenceFeedbackToRuntime`）。
2. **保底定时器**：`feedback-thinking` 是 temporary mode，`play-action-group` 处理时会安排固定时长 return timer（`src/runtime/pet-runtime.ts` 中 `scheduleActionGroupReturn(activeRuntimeActionGroup?.editable.durationMs)`）：
   - 时长优先取动作组 `editable.durationMs`；内置"思考反馈组"无单独默认值，走 `DEFAULT_ACTION_DURATION_MS = 5_000`（`src/suite/pet-action-editor-model.ts`），即默认 **5 秒**；
   - 动作组缺失时进一步回退 `PET_FEEDBACK_DURATION_MS = 2_000`（`src/runtime/pet-runtime-contract.ts`）。
3. **正常退出**：`presence-ended` → `stop-action-group` 立即回 idle。

结果：模型响应超过 5 秒（reasoning 模型常态）时，保底定时器先把桌宠拉回 idle，聊天窗口仍在等待流式回复，两侧状态不同步。

## 根因判断

`feedback-thinking` / `feedback-working` 的语义是 **presence（持续状态，有明确 start/end 事件）**，但 runtime 对所有 temporary mode 动作组统一施加一次性动作的固定时长保底逻辑。该保底对点击反馈、表情类一次性触发合理，对 presence 类触发常态性提前截断。

## 采用方案

采用带轮次身份的 presence 租赁和可续期 watchdog。仅把默认时长调大仍会截断慢请求；完全取消 timer 则无法回收异常失联的窗口。

- chat adapter 按 conversation / message / slot 构造 `presenceLeaseId`；presence start / end 分别进入带身份的 play / stop 命令。
- runtime 对租赁播放跳过动作组 duration；表现层每 15 秒发送 `presence-renewed`，桥接向开始时捕获的 action token / group 派发 renew 命令，刷新 120 秒失联 watchdog。
- 续租不重播动画、不重新抽取素材；同一个语义态内的 once applied action 仍遵守原有完成与基础动效接管规则。
- 旧轮次 stop / renew 不影响新轮次或同组手动播放，迟到心跳不能复活已过期或被打断的动作。
- 首段文本、成功终态、失败、取消、supersede、等待审批、dispose 均停止续租，并沿原有最短可见规则发出 end；异常丢失 end 时由 watchdog 回收。
- scheduler / free activity 更新保留 presence 归属与 watchdog；动作组移除或显式 interrupt / refresh 则清理租赁并回 idle，包括租赁的 working。
- 普通点击反馈、表情、预览、rest / free activity 与手动 working 保持原计时语义；按 presence 入口重绑定到其他动作组时，同样遵守 presence 生命周期。

## 验证与验收

- runtime 与真实 chat presentation / embedded bridge 的集成回归覆盖默认 5 秒 thinking、working、重绑定到 1 秒表情组的 presence：模拟等待 10 分钟仍保持目标语义态，续租不改变 animation projection。
- 覆盖首段文本、成功结束、失败、取消、supersede、失联 120 秒回收、迟到事件、同组手动播放、配置更新与资源移除。
- 表现层验证续租失败后重试、阻塞心跳不堆积、取消 / dispose 清除 timer；主窗口桥接验证绑定变更后续租原目标。
- 浏览器：2026-09-15，`http://localhost:1420/?view=playground&demo=ui-governance`，在独立验证页内挂载实际 runtime、内嵌舞台、默认素材、suite projection、chat bridge 与 presentation；未调用真实 provider。1280×720（实测 DPR 2）与 390×844（DPR 1）均无横向溢出，窄窗口无纵向溢出，素材加载正常。54 秒、97 秒时仍为 thinking，心跳没有额外 play；派发 first-text-delta 后正常翻回 idle。截图仅保留本机 `/tmp/z-pet-thinking-*.png`，不入库。
- `npm test`：210 个测试文件、2,137 项测试通过；新增 18 项回归覆盖上述边界。`npm run build`、`npm run docs:check`、`npm run check:submodules` 均通过。

## 风险与回滚

- 120 秒是最后一次成功续租后的失联预算，不是模型思考总时长上限。若浏览器 / 窗口计时被暂停超过预算，会按失联退出；恢复心跳不会擅自重播旧动作。
- 不涉及凭据、Tauri 权限、数据迁移或 DComp 专项改动；本次验证范围为 WebView。
- 回滚本次 runtime / chat 租赁改动即可恢复旧逻辑，无持久化数据变更。
- 长期事实已回填 runtime、scheduler 与 AI chat runtime events 架构文档。

## 复现

1. 配置可用的 AI provider，打开聊天窗口发送一条消息。
2. 等待超过 5 秒（选择响应慢的模型或 reasoning 模型更稳定）。
3. 观察：聊天窗口仍显示思考中，桌宠已回到 idle 姿态。

## 收尾记录

- 2026-09-15：首次登记时仅保留根因与候选方向；本次用户明确要求定位并修复，采用上述租赁方案完成实现与回归验证。
