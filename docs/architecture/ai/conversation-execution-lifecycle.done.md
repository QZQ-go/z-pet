# 会话执行生命周期架构

> 状态：done
> Verified: 2026-12-04
> Code-Anchor: src/chat/pet-chat-execution-owner.ts#createPetChatExecutionOwner
> Code-Anchor: src/chat/pet-chat-app.ts#switchActiveSession
> Code-Anchor: src/chat/pet-chat-reply-controller.ts#createPetChatReplyController
> Code-Anchor: src/chat/pet-chat-session-management-controller.ts#createPetChatSessionManagementController
> Code-Anchor: src/pet-app/chat-action-bridge.ts#attachPetChatActionRuntimeBridge
> Code-Anchor: src-tauri/src/commands/assistant/mod.rs#assistant_stop_task
> Code-Anchor: src/chat/pet-quick-turn-events.ts#emitPetChatTurnSettled
> Code-Anchor: src/pet-app/desktop-reply-bubble-surface.ts#attachDesktopReplyBubbleSurface
> Code-Anchor: src-tauri/src/commands/chat_event_relay.rs#expected_direction

## 目标与依据

本文定义会话执行生命周期的已落地所有权与边界。实施任务 [ZP-2026-0193](../../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 已完成全部实施阶段：按会话独立的执行与精确停止、原生套组切换准入屏障与排空交接、活动会话删除停止确认事务、跨会话侧栏状态投影与桌面 Presence 多 lease 优先级聚合，以及独立于单次视图/控制器生命周期的 `PetChatExecutionOwner`。跨模块产品决策见 [ADR 0014](../../KB/decisions/0014-conversation-execution-lifecycle.md)，配套架构事实分别见[聊天框架](./companion-chat-framework.done.md)和[助理工作区](./companion-assistant-workspace.done.md)。

## 身份与所有权

- **套组 `suiteId`**：角色、工具权限、助理任务和 Presence 的所有权边界。桌宠切换以旧套组为范围进行活动工作交接。
- **会话 `conversationId`**：消息时间线、输入草稿、模型选择、各轮次状态、待处理授权、工作记录和结果的所有权边界。切换列表选中项只改变 UI 投影。
- **轮次 `turnId`**：由会话内一条用户消息发起的模型回复及关联工具工作。同一会话至多一个活动轮次，各自按序写回该会话；不同会话可同时活动。
- **原生任务 `taskId` 与请求 `workRequestId`**：一轮中的工具执行、审批等待和操作记录。它们必须关联原套组、会话、轮次与消息身份。
- **授权 `approvalId`**：一条具体的待执行操作请求。处理前验证其所属任务仍活动、套组未切换且身份匹配。取消、桌宠切换、会话删除及进程退出均使对应未决授权失效。
- **界面窗口**：渲染当前会话状态和允许对当前会话操作的控件。窗口隐藏、关闭、切换选中会话和页面重建不能单独拥有或结束执行轮次。

执行及终态事件使用 `suiteId + conversationId + turnId` 路由。需要定位助理任务或授权时继续使用 `taskId + approvalId`。异步回执按其原始身份校验，不从当前窗口、当前套组或当前选中的会话推断归属。

## 运行控制

回复 controller、桌面流注册表与原生助理 broker 协作实现活动轮次。运行记录按套组和会话索引，取消操作必须指定目标轮次和其原生任务；停止 B 不取消 A 的回复、工具调用、授权或 Presence。

快捷输入提交前会在其 WebView 请求独立的 shared Web Lock，并等锁回调获准后再隐藏窗口。锁按 `turnId` 持有，直到终态消息持久化 flush 与 settled 回调完成；窗口 dispose 会释放所有锁。Web Locks 不可用或请求失败时继续提交，保持 browser-only 与 API 降级兼容。

快捷输入写入用户消息、流式回复和终态后，原生聊天数据库向完整聊天窗发送带签名的变更通知。通知携带会话和对应回复的标识、流式状态与顺序，消息内容仍由聊天窗从同一数据库读取。可见窗口重新读取当前会话，收起期间累积的变更在重开时合并刷新。完整聊天窗显示快捷输入轮次的进度并暂时禁用当前会话发送。其停止按钮对应由完整聊天发起的轮次。

会话视图可随时卸载并重建。存储和运行时 owner 继续处理后台事件，持久化每轮部分回复、工作记录和终态。重新打开窗口时加载所选会话的最新状态，不重发请求。

执行引擎可因其自身限制拒绝同时启动的请求。拒绝或容量错误写回对应会话。基础 Agent 不设置应用级跨会话调度队列，用户自行控制同时进行的工作及其范围；不提供共享工作区锁、文件 revision 冲突保护、自动 worktree 或其他并发文件保护。逐任务工具权限和审批照常执行。

## 隔离开发实例的宿主轮次

ZP-2026-0195.2 在应用进程内增加宿主轮次服务。调试构建使用非日常 identifier 并设置 `ZPET_HOSTED_CHAT=1` 时开放。两个聊天窗口可以调用 `chat_turn_submit`、`chat_turn_list` 和 `chat_turn_stop`。完整聊天窗另可调用 `chat_turn_resolve_approval` 和 `chat_turn_delete`。命令按实际 WebView 身份执行，套组、产品会话、尝试、原生任务与审批 ID 分别验证。窗口通过查询重新读取轮次，应用在窗口销毁后继续执行。

`conversations/hosted-turns.sqlite` 在一次事务中确定套组与产品会话对应的 Pi ID、写入用户消息和提交 ID，并占用会话的唯一活动槽。重复提交返回原尝试当前状态，收到忙碌回执的入口可以保留草稿。显式重试使用新提交 ID 指定旧尝试，只接受会话的最新尝试，复用用户消息并从原尝试的边界分配新的尝试和原生任务；`editsMessageId` 从被编辑消息的边界分支。宿主确认写入并投影用户消息与流式占位后才派发 Pi。原生任务绑定在派发前落盘，审批等待由 broker 当前快照投影。派发使用随包 `session-worker.mjs`，Pi 会话文件是有效历史的唯一写入方。

`chat_turn_submit` 的可选 `context` 按尝试传递已装配的系统消息 `systemBlocks`、图像部分 `attachments`、附件引用文字 `attachmentText`、技能快照 `skillsSnapshotId`、主路线视觉能力 `modelSupportsImages`、委托图像路线 `imageAnalysis` 及 `modelRequestOptions`。模型选项沿用普通聊天的 `modelContextWindow`、`modelMaxOutputTokens` 及推理配置。图像部分要求主路线有视觉能力，附件引用文字要求委托图像路线。宿主使用已受理用户原文和已绑定 Pi ID 构造请求，并将附件引用文字附在模型侧用户消息末尾。纯附件首发使用空字符串作为用户原文。显式重试复用原消息，调用方按新尝试提供当轮快照。同一提交 ID 的回执重取继续使用已受理轮次。[宿主 Pi 适配器](../../../src-tauri/src/commands/ai/streaming/hosted.rs)

停止以尝试为单位，等 Pi 进程和原生任务完成清理后才释放活动槽。清理超时后轮次显示可重试的 `stop-failed`。套组交接沿用原生准入屏障，旧套组排空前 preferences 提交拒绝激活新套组。删除活动会话需携带确认时的尝试 ID，宿主确认清理后才删除。进程重启只按 Pi 会话文件结算残留尝试，不重新派发：完整回复补投影为成功，没有已提交结果的工具调用记为结果未确认，其余标中断；留在磁盘上的旧审批在 broker 重载后被撤销。存储归属、写入顺序与索引重建见[聊天持久化](./chat-persistence-boundary.done.md#宿主轮次的-pi-历史与展示索引)。聊天窗和快捷输入的实际发送、应用工具交互及桌宠状态投影由 .5 接入。[轮次服务](../../../src-tauri/src/commands/chat_turns.rs) · [.4 持久化](../../tasks/verifying/ZP-2026-0195.4-session-persistence-and-recovery.md) · [.5 窗口接入](../../tasks/deferred/ZP-2026-0195.5-chat-and-pet-projections.md)

## 生命周期转换

| 事件 | 目标转换 |
| --- | --- |
| 切换或新建会话 | 只更换视图目标。旧会话轮次和授权保持原态。 |
| 隐藏桌宠或收起 / 关闭聊天窗口 | 只改变可见性。所有套组活动轮次继续执行或等待授权。 |
| 显式停止 | 取消当前会话的活动轮次及关联原生任务，记录 `cancelled / user-stop`。其他会话保持原态。 |
| 删除活动会话 | 先由用户确认停止并删除。只取消目标会话，所有轮次停止确认后删除消息数据。停止失败时保留该会话。外部副作用不回滚。 |
| 切换桌宠 | 对旧套组建立交接屏障，暂时禁止新轮次进入；枚举并停止全部会话的活动轮次，清除其授权，持久化 `interrupted / suite-switch`，释放 Presence。全部停止获确认后提交新身份。失败时保留旧套组为当前身份、禁止旧会话启动新轮次，并显示失败与重试；已完成停止的会话保留各自中断事实。 |
| 应用进程退出 | 中断进程内所有活动轮次，尽力保存已收到内容；重启显示中断并由用户主动重试。 |

对桌宠切换的工具调用也执行同一旧套组交接。发起切换的会话保留切换操作结果，旧套组其余未终结轮次中断。未停止成功的旧套组工作不能被错误记录为中断，也不能交给新套组。

## 授权与结果投影

每个会话独立跟踪授权项。当前会话 composer 只允许处理其活动任务的有效授权。会话列表显著标示存在待授权项的非当前会话，并能切回对应会话；授权执行前再次验证审批身份，忽略已经撤销或过期的回执。

回复、失败、停止和中断写回发起轮次，不改变当前查看目标。后台完成不抢焦点；会话列表状态由对应会话事实派生。删除和重试都只作用于目标会话，重试创建新轮次并保留其历史终态。

完成轮次是否未读由保存时的窗口可见性决定：只有可见窗口正在展示发起会话才算已读；窗口收起（含收起前选中的会话）或正在查看其他会话时标记完成未读，窗口重新可见并进入该会话时清除。窗口收起时，执行 owner 在该会话终态效果的写入队列成功排空后，以 `z-pet://chat/turn-settled` 向主窗口发出一次低敏投影（会话、用户消息与助手消息身份、套组和有界摘要）。该事件的原生转发方向固定为 `pet-chat → main`，与快捷输入的 `quick-turn-settled` 互不开放；写入失败、窗口在写入期间重新可见或套组已切换时不再发出。主窗口气泡宿主在展示前读取原生 presence 快照，仅在桌宠主窗可见且聊天窗未打开时展示，并按会话与助手消息身份去重，因此重投也只显示一次；桌宠主窗隐藏时收起该气泡，避免之后显示时补弹。完整聊天的气泡不进入快捷输入的回复表情配对（ZP-2026-0194）。

## 桌宠表现

每个执行中的轮次拥有独立的 Presence lease，释放使用相同 `suiteId + conversationId + turnId` 身份。完整聊天发起的轮次在窗口打开时由当前会话的聊天舞台表现，其他会话的状态显示在会话栏。快捷输入继续向主窗发送按套组和轮次归属的姿态，聊天舞台打开期间主窗也接收状态转换和续租。收起聊天后，桌面桌宠按同一套组的活动 lease 聚合表现。右键菜单开合、休息循环刷新和主窗显隐保留当前租赁。待授权由会话状态提供关注入口。完成、失败或取消只释放目标 lease。

聊天收起后成功答完的轮次另以一次性回复气泡预告最终答复；它只是聊天记录的临时投影，不持有 Presence lease，桌宠从思考或工作回到日常的时机不影响它。

## 验证范围

实施任务 [ZP-2026-0193](../../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 已覆盖会话并行发送与各自回复、精确停止、多个授权、活动会话删除与失败重试、运行中重命名、切换桌宠交接失败与重试、桌面 Presence 聚合、视图卸载 / bootstrap 重建持续执行、窗口收起 / 重开以及进程退出恢复；收起窗口后的回复气泡、按窗口可见性维护的完成未读及其原生事件方向见 [ZP-2026-0194](../../tasks/verifying/ZP-2026-0194-background-chat-reply-bubble.md)。配套代码落点已同步回填至 [聊天框架](./companion-chat-framework.done.md) 与 [助理工作区](./companion-assistant-workspace.done.md)。

