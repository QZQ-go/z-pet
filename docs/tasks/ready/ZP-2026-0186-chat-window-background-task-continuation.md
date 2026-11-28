ID: ZP-2026-0186
Kind: feature
Priority: P1
Title: 收起聊天窗口后继续执行桌宠任务
Created: 2026-11-28
Updated: 2026-11-28
Scope: pet-chat / assistant task lifecycle / desktop-pet presence / Tauri windows
Source: 2026-11-28 用户确认收起聊天后任务继续，并由桌面宠物工作态呈现
Related: ZP-2026-0030、ZP-2026-0076、ZP-2026-0118.4、docs/product/桌宠助理产品说明.md、docs/architecture/ai/companion-assistant-workspace.done.md

# 收起聊天窗口后继续执行桌宠任务

## 目标

用户在完整聊天中交代任务后，收起聊天窗口只收起聊天界面，不隐式停止当前轮次。应用进程仍运行时，当前桌宠继续执行任务，桌面主宠物通过当前套组已有的工作动作或工作立绘表达工作状态。用户显式停止任务或退出应用时，任务停止。

本任务建立应用运行期间的任务连续性，不实现脱离应用进程的守护服务，也不在重启后自动恢复未完成任务。

## 已确认的产品行为

- **收起完整聊天窗口**：隐藏聊天表面并恢复桌面主宠物；当前聊天轮次、回复流和助理任务保持活动。关闭窗口不等于停止任务。
- **桌面工作表现**：把当前有效聊天 presence 交给桌面主宠物。首次真实工具执行后使用当前套组 `ai.presence.working` 绑定的工作动作或立绘，并跨工具调用间隙保持到本轮终态。若尚未进入真实工具执行，沿用现有思考表现，不伪造工作状态。
- **重开聊天**：同一轮次与会话继续显示在聊天窗口，活动 presence 交回聊天舞台。桌面主宠物与聊天舞台不同时显示同一工作表现。
- **等待审批**：任务保持等待，不启动未获准操作；按现有产品规则暂停工作表现。重开聊天后用户可以允许或拒绝。
- **停止与应用退出**：聊天中的显式停止继续取消当前轮次。退出应用会终止活动任务，重启后将未终结任务标记为中断，不自动继续。已经发生的外部修改不因停止而回滚。
- **切换桌宠**：本任务保持现有语义，切换当前桌宠会停止其活动轮次。后台任务不会转交给另一只桌宠。

不新增进度面板、常驻通知或第二套工作状态设置，直接复用当前宠物的工作表现能力。

## 当前事实与主要入口

- 完整聊天 `pagehide` 当前会 dispose 回复控制器与助理控制器，从而取消活动轮次和原生助理任务：[`pet-chat-app.ts`](../../../src/chat/pet-chat-app.ts)、[`pet-chat-reply-controller.ts`](../../../src/chat/pet-chat-reply-controller.ts)、[`pet-chat-assistant-controller.ts`](../../../src/chat/pet-chat-assistant-controller.ts)。
- Tauri 窗口销毁会取消对应窗口名下的 AI 流：[`lib.rs`](../../../src-tauri/src/lib.rs)、[`streaming/registry.rs`](../../../src-tauri/src/commands/ai/streaming/registry.rs)。
- 快捷输入通过隐藏窗口保留 WebView，因此提交后的轮次继续：[`pet-quick-input-window.ts`](../../../src/shell/pet-quick-input-window.ts)、[`quick-input-view.ts`](../../../src/bootstrap/quick-input-view.ts)。
- 完整聊天开启时，presence 由聊天舞台 Runtime 承接；主窗口在 `chatDocked` 时忽略对应信号。窗口收起后需要把仍然有效的 presence 转交给桌面 Runtime，并在终态释放同一轮次的工作 lease：[`pet-chat-companion-stage-runtime-bridge.ts`](../../../src/chat/pet-chat-companion-stage-runtime-bridge.ts)、[`chat-action-bridge.ts`](../../../src/pet-app/chat-action-bridge.ts)、[`pet-chat-handoff.ts`](../../../src/shell/pet-chat-handoff.ts)。
- 工作与审批表现契约见 [`AI 桌宠聊天产品说明`](../../product/AI桌宠聊天产品说明.md) 和 [`桌宠助理产品说明`](../../product/桌宠助理产品说明.md)。

## 实施切片

1. 将完整聊天窗口的用户关闭操作改为收起保留，使 WebView 与活动轮次生命周期分离；保留真实应用退出时的任务终止边界。
2. 建立聊天舞台与桌面主宠物之间的活动 presence 转交。按 conversation、message、turn 与 suite 身份绑定 lease，窗口隐藏和重开时只允许一个可见舞台承接，迟到的终态不能释放另一轮次的工作表现。
3. 保持显式停止、审批等待、切宠和应用退出的既定语义；核对助理任务快照、聊天历史和部分回复在收起、重开及终止后的状态一致。
4. 同步产品与架构文档，覆盖窗口收起、presence 转交和应用退出后的恢复边界。

## 验收标准

- 活动轮次期间收起完整聊天窗口，桌面宠物出现且聊天轮次继续。工具调用之间仍保持工作动作；收到回复终态后工作表现结束并回到当前宠物的正常状态。
- 在模型思考中、首次工具执行后、工具间隙、流式回复中、等待审批和任务终态等阶段分别收起与重开聊天，验证状态与执行结果一致。审批等待期间无获准范围外的新操作。
- 重开聊天显示同一会话、同一用户消息与正确的部分或最终回复，可从原有停止入口取消任务；不会重复提交请求或重复执行工具。
- 收起后桌面主宠物承接仍活动的 presence；重开后由聊天舞台承接。两处不会同时播放同一轮工作表现，停止或终态只释放该轮对应 lease。
- 切换桌宠仍按现行语义停止旧桌宠的轮次，不把旧任务或工作状态归到新桌宠。
- 应用退出后活动任务停止；再次启动时未完成轮次为中断状态，不自动执行。已完成修改和已记录结果保持可追溯。
- 补充针对窗口隐藏 / 重开、presence 转交、迟到事件、停止和退出的回归测试。提交前运行 `npm test`、`npm run build`、`npm run docs:check`，以及本次变更涉及的 Rust 测试。

## 非目标与边界

- 不在应用退出、崩溃或系统重启后继续运行或自动恢复任务。
- 不增加独立后台服务、任务调度、定时任务或跨应用会话的持久执行能力。
- 不改变工作权限、工具授权、桌宠套组归属和快捷输入的工具策略。
- 不要求增加任务进度面板或常驻通知；桌面宠物工作动作是收起期间的主要可见状态。
