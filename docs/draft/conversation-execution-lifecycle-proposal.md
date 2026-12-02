# 会话执行生命周期方案

> 状态：产品决议已确认；竞品源码证据与设计推导随实施任务保留
> 更新：2026-12-02
> 决策：[ADR 0014](../KB/decisions/0014-conversation-execution-lifecycle.md)
> 实施路线：[ZP-2026-0193](../tasks/ready/ZP-2026-0193-conversation-execution-lifecycle.md)

## 目标

让每段对话成为独立的工作单元。用户可以切换当前查看内容，而不会意外取消已交给桌宠的工作。一个会话内的停止、授权、进度、结果和失败都只属于该会话。

当前桌宠仍是会话的身份与权限边界。切换桌宠时，旧桌宠名下全部未结束的轮次统一中断，且不能把未决授权或活动表现带到新桌宠。

## 已确认的产品规则

| 用户操作 | 建议的生命周期结果 |
| --- | --- |
| 隐藏桌宠 | 所有会话继续。隐藏只改变桌面可见性。 |
| 收起或关闭聊天窗口 | 所有会话继续。窗口关闭只释放或隐藏界面，不停止执行。重新打开后恢复实际状态。 |
| 切换或新建对话 | 原会话继续。新会话独立开始，不触发旧会话停止。 |
| 在会话 B 点停止 | 只停止 B 当前活动轮次及其关联任务。会话 A 不受影响。 |
| 切换当前桌宠 | 阻止旧桌宠启动新轮次，中断旧桌宠所有运行中和等待授权的轮次并撤销未决授权。停止均获确认后切换；停止失败则保留旧桌宠为当前身份并提供重试。 |
| 退出应用进程 | 沿用既有规则，中止活动执行并持久化中断状态。重新启动不自动重放请求。应用重启后的持续执行不在本方案范围内。 |

切换桌宠应作为一个有序交接：先阻止旧桌宠启动新轮次，再取消旧桌宠所有活动请求与任务，关闭未决授权并释放对应 Presence，最后激活新桌宠。用户已看到或文件系统已产生的结果保留，不执行回滚。

## 生命周期对象与身份

- **桌宠套组（`suiteId`）**确定当前角色、助理权限、工作区选择和可见桌宠。
- **会话（`conversationId`）**拥有消息历史、草稿、运行状态、待处理授权、工作过程和结果归属。它在用户切换视图时继续存在。
- **轮次（`messageId` / `turnId`）**是一段会话中由某条用户消息发起的一次请求，包括流式回答和该轮的工具工作。每个会话同一时刻最多执行一个轮次，避免单条消息时间线内出现无法排序的并发回复。不同会话可同时活动。
- **助理任务（`workRequestId` / `taskId`）**是轮次中可能出现的原生工具执行、授权等待与操作记录。任务与其会话轮次绑定，不通过当前选中会话推断归属。
- **界面视图**只订阅当前会话并显示状态。切换视图不拥有、不销毁会话轮次。

事件路由和取消至少绑定 `suiteId + conversationId + turnId`。涉及原生任务或授权时再绑定 `taskId + approvalId`。停止操作携带启动该次停止动作时捕获的目标身份，避免切换会话后迟到的点击或回执命中另一轮。

## 轮次状态

建议统一公开状态为：

| 状态 | 含义 |
| --- | --- |
| `running` | 模型或工具正在执行。 |
| `waiting-approval` | 等待用户批准本会话中的操作。 |
| `waiting-host` | 等待宿主完成用户已触发的应用操作。 |
| `completed` | 本轮已正常结束。 |
| `failed` | 本轮因已知错误结束。 |
| `cancelled` | 用户在该会话中显式停止。 |
| `interrupted` | 桌宠切换、应用退出或不可恢复的宿主中断。 |

状态与终态原因应落在原会话消息与工作记录中。切换会话不能将旧轮次变为 `interrupted`。桌宠切换造成的中断应保留可识别原因，切回后仍可重试。已完成的工具副作用保留并继续记录，不因终态而撤销。

## 并发与资源边界

1. 同一会话顺序处理轮次，不并行修改同一时间线。
2. 不同会话拥有独立轮次。停止、授权决定、失败或切换视图都只改变目标会话。
3. 用户自行决定哪些会话并行运行，并负责避免对共享文件或目录的冲突操作。基础 Agent 不增加按路径加锁、版本冲突检测、自动工作区隔离或跨会话调度队列。遇到运行时固有容量限制时，应向当前会话报告该轮无法启动或继续，不能静默中断其他会话。
4. 现有工具权限与逐任务审批仍按当前产品契约执行。忽略的是并发文件冲突防护，不是权限边界。
5. 同一轮等待授权时，用户可以切到另一会话继续操作；授权入口必须仍然能定位并处理原会话的请求。

桌宠切换是唯一由用户普通导航动作触发的跨会话批量中断。应用进程退出仍是现有宿主生命周期边界，不等于会话切换。

## 界面状态投影

- 会话列表继续使用现有时间排序与选中态。运行中、等待授权和完成未读状态应与选中态分开呈现。
- 后台回复或工具完成不强制切换当前会话，不抢输入焦点。用户可通过会话状态直接找到需要查看或授权的会话。
- 打开某会话时，停止按钮和授权入口只显示该会话当前轮次的操作。待授权会话未选中时应有明确状态，并提供回到该会话的入口。
- 桌面只有一个当前桌宠形象，不能同时表现多个会话各自的身体动作。若任一会话工作中，桌宠可呈现聚合工作状态；任何一轮完成不得清除其他轮次持有的工作状态。等待授权优先表达为需要用户关注的状态，而不是继续表现正在工作。
- 聊天窗口打开时，当前会话的 Presence 由聊天舞台承接；窗口收起后按既有规则交给桌面桌宠。每个轮次持有独立 Presence lease，释放必须按轮次身份精确匹配。

具体图标、颜色、未读规则、访问等待授权会话的入口，实施前按 [聊天窗口设计](../design/chat-window-ui-design.md) 和当前参考页面补充，不在本草案内冻结视觉细节。

## 参考开源项目

核对的是开源仓库源码与项目文档，不表示已运行上游桌面应用。实现参考固定在如下版本或提交：

- **OpenCode v1.19.6**，提交 `f4e363c8295fa90a03dddc451882fffe8fbce357`。服务端用 `SessionID` 查找运行器，取消接口也接收目标 `sessionID`。参考：[session/run-state.ts](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/session/run-state.ts)、[session routes](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/server/routes/instance/httpapi/groups/session.ts)。
- **OpenBitFun v1.0.12**，提交 `447d8feda3d3ee04fa6a5d0ec4389b9f281a2422`。切换活动会话只改变展示目标；停止会把目标会话及轮次发给执行层。参考：[FlowChatStore](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/flow_chat/store/FlowChatStore.ts#L5059-L5090)、[MessageModule](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/flow_chat/services/flow-chat-manager/MessageModule.ts#L924-L938)、[SessionStateMachine](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/flow_chat/state-machine/SessionStateMachine.ts#L345-L353)。
- **智谱 ZCode v4.0.0**，提交 `a4b4445141eb7d3b3e99eada9292775383bfc44e`。界面文档区分关闭面板和终止 CLI 会话；停止命令使用明确的 `sessionId`，可附带执行 ID。参考：[会话面板生命周期](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/docs/v4-refactor/06-ui.md#L8-L16)、[SessionPane 停止操作](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/ui/src/v4/SessionPane.tsx#L5342-L5346)。

采纳共同机制：**当前查看目标与执行目标分离，执行、审批和停止都显式绑定会话身份。** Z-Pet 还需额外处理桌宠套组身份、单一可见 Presence、每宠批量切换中断、Pi 原生任务、共享工作区和宿主窗口退出。

### 竞品的工作区并发方式

本次进一步核对三者的共享项目写入机制。它们都提供了会话执行独立能力，但不能把这概括成“默认共享工作区已全面防冲突”。

- **OpenCode**：运行器与停止按会话隔离。v1 工具的 `edit` 按规范化文件路径加进程内 semaphore，但 `write` 路径没有共用这把锁；同一发行提交的 core `edit` 还会在写前按读取内容做条件写入检查，而 core `write` 仍是普通写入。Git worktree 是显式创建的隔离能力，没有依据表明默认每个会话各用一份 worktree。[运行状态](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/session/run-state.ts#L35-L86) · [v1 edit 锁](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/tool/edit.ts#L35-L45) · [v1 write](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/tool/write.ts#L38-L68) · [core 条件编辑](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/core/src/tool/edit.ts#L161-L197) · [core worktree](https://github.com/anomalyco/opencode/blob/f4e363c8295fa90a03dddc451882fffe8fbce357/packages/opencode/src/worktree/index.ts#L199-L228)。
- **OpenBitFun**：会话可显式选择独立 Git worktree，默认仍在项目目录。固定版常规文件 edit/write 读取文件后直接写入，核对范围内没有发现跨会话文件锁或版本冲突裁决。[worktree 文案](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/web-ui/src/locales/en-US/worktrees.json#L6-L13) · [edit](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/crates/assembly/core/src/agentic/tools/implementations/file_edit_tool.rs#L294-L325) · [write](https://github.com/openBitFun/OpenBitFun/blob/447d8feda3d3ee04fa6a5d0ec4389b9f281a2422/src/crates/assembly/core/src/agentic/tools/implementations/file_write_tool.rs#L544-L571)。
- **智谱 ZCode**：普通会话默认使用项目工作目录，worktree 会话是创建时可选的目录隔离。文件写入和补丁包含 revision 检查，可以发现过期文件版本；这能保护特定文件操作，却不等于不同会话天然有独立目录或所有工具共享的互斥协议。[worktree 契约](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/docs/git/worktree.md#L10-L27) · [Write revision](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/apps/zcode-cli/packages/core/src/tool/handlers/write.ts#L107-L120) · [文件系统 revision contract](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/apps/zcode-cli/packages/contracts/src/interfaces/file-system.port.ts#L163-L179)。

因此，共享工作区问题确实存在，但它不属于 Z-Pet 基础 Agent 的保护范围。Z-Pet 采用用户自行控制并发的产品边界，不提供针对并行文件操作的额外冲突保护；现有权限审批保持不变。

## 已确认的实施边界

- 活动会话删除必须二次确认，明确停止并删除该会话。仅目标会话及其未决授权受影响；停止未确认时保留会话。
- 桌宠切换使用 `interrupted / suite-switch` 终态原因，与用户停止的 `cancelled / user-stop` 区分。切回旧桌宠显示中断状态，可从原用户消息重试。
- 收起聊天时，桌面桌宠只需表达是否有该套组的执行中工作；待授权状态通过对应会话标记和授权入口呈现。每轮独立 Presence lease，单轮结束不能释放其他活动轮次。
- 运行时自身容量限制按目标会话明确失败，不形成应用级排队，不通过取消其他任务获取容量。
- 现有 `.done.md` 架构文档继续描述当前实现事实。实现阶段另按代码变化更新状态与代码落点，方案目标不冒充已上线行为。

本方案的正式产品决议见 [ADR 0014](../KB/decisions/0014-conversation-execution-lifecycle.md)，产品与聊天窗口规范已同步。实现路线图由 [ZP-2026-0193](../tasks/ready/ZP-2026-0193-conversation-execution-lifecycle.md) 承接。

