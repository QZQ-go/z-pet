# 会话执行生命周期架构

> 状态：done
> Verified: 2026-12-19
> Code-Anchor: src/chat/pet-chat-execution-owner.ts#createPetChatExecutionOwner
> Code-Anchor: src/chat/pet-chat-app.ts#switchActiveSession
> Code-Anchor: src/chat/pet-chat-reply-controller.ts#createPetChatReplyController
> Code-Anchor: src/chat/pet-chat-session-management-controller.ts#createPetChatSessionManagementController
> Code-Anchor: src/pet-app/chat-action-bridge.ts#attachPetChatActionRuntimeBridge
> Code-Anchor: src-tauri/src/commands/assistant/mod.rs#assistant_stop_task
> Code-Anchor: src/pet-app/desktop-reply-bubble-surface.ts#attachDesktopReplyBubbleSurface
> Code-Anchor: src-tauri/src/commands/chat_event_relay.rs#expected_direction
> Code-Anchor: src/chat/hosted-chat.ts#createHostedChatClient
> Code-Anchor: src/chat/hosted-chat.ts#createVisibleInterruptedTurnContext
> Code-Anchor: src-tauri/src/commands/chat_turns/store.rs#record_commit_with
> Code-Anchor: src/chat/pet-chat-hosted-work-events.ts#hostedWorkEvents
> Code-Anchor: src/pet-app/hosted-chat-pet-projection.ts#attachHostedChatPetProjection

## 目标与依据

本文定义会话执行生命周期的已落地所有权与边界。实施任务 [ZP-2026-0193](../../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 已完成全部实施阶段：按会话独立的执行与精确停止、原生套组切换准入屏障与排空交接、活动会话删除停止确认事务、跨会话侧栏状态投影与桌面 Presence 多 lease 优先级聚合，以及独立于单次视图/控制器生命周期的 `PetChatExecutionOwner`。跨模块产品决策见 [ADR 0014](../../KB/decisions/0014-conversation-execution-lifecycle.md)，配套架构事实分别见[聊天框架](./companion-chat-framework.done.md)和[助理工作区](./companion-assistant-workspace.done.md)。

## 身份与所有权

- **套组 `suiteId`**：角色、工具权限、助理任务和 Presence 的所有权边界。桌宠切换以旧套组为范围进行活动工作交接。
- **会话 `conversationId`**：消息时间线、输入草稿、模型选择、各轮次状态、待处理应用请求、工作记录和结果的所有权边界。切换列表选中项只改变 UI 投影。
- **轮次 `turnId`**：由会话内一条用户消息发起的模型回复及关联工具工作。同一会话至多一个活动轮次，各自按序写回该会话；不同会话可同时活动。
- **原生任务 `taskId` 与请求 `workRequestId`**：一轮中的工具执行与操作记录。它们必须关联原套组、会话、轮次与消息身份。
- **应用请求 `hostRequestId`**：一条待处理的应用工具请求。处理前检查会话、尝试、任务与请求身份。窗口一次领取，回执归同一请求。取消、套组切换、会话删除和进程退出使未决请求失效。
- **界面窗口**：渲染当前会话状态和允许对当前会话操作的控件。窗口隐藏、关闭、切换选中会话和页面重建不能单独拥有或结束执行轮次。

执行及终态事件使用 `suiteId + conversationId + turnId` 路由。需要定位助理任务或应用请求时使用 `taskId + hostRequestId`。异步回执按其原始身份校验，不从当前窗口、当前套组或当前选中的会话推断归属。

## 运行控制

宿主轮次服务与原生助理 broker 协作执行桌面聊天。运行记录按套组和会话索引，取消操作必须指定目标轮次；停止 B 不取消 A 的回复、工具调用或 Presence。

窗口内的回复 controller 用于桌面离线演示、浏览器预览和注入 responder 的测试。桌面离线演示只产生本地确定性回复和桌宠反馈，消息保存在窗口内存。桌面聊天历史的消息正文由宿主轮次写入。[聊天持久化边界](chat-persistence-boundary.done.md#窗口写历史路径的退役)

快捷输入与完整聊天的轮次都由宿主执行并投影到同一展示索引。完整聊天窗通过带版本的宿主快照和会话快照看到其他入口发起轮次的进度、流式正文与终态，并可以停止它们；桌面不再有窗口之间的历史变更通知。

会话视图可随时卸载并重建。存储和运行时 owner 继续处理后台事件，持久化每轮部分回复、工作记录和终态。重新打开窗口时加载所选会话的最新状态，不重发请求。

执行引擎可因其自身限制拒绝同时启动的请求。拒绝或容量错误写回对应会话。基础 Agent 不设置应用级跨会话调度队列，用户自行控制同时进行的工作及其范围；不提供共享工作区锁、文件 revision 冲突保护、自动 worktree 或其他并发文件保护。各轮使用自己的工具清单。

## 宿主轮次（默认聊天路径）

宿主轮次服务在应用进程内运行，是 macOS Apple Silicon 与 Windows x64 上完整聊天和快捷输入唯一的模型执行路径。ZP-2026-0195.7 起它随包默认启用，没有按构建、identifier 或环境变量选择的开关：这些构建不再保留窗口执行路径，开关只能让聊天不可用。宿主 client 无法连接时，完整聊天保留草稿并暂停发送。轮次宿主在应用 setup 时按当前 profile 打开（`chat_turns.rs#startup`）：先结算上次退出留下的尝试和未完成的创建分支请求，并让单写入者保护先于任何窗口命令生效；打开失败只记诊断，由下一次宿主命令重试。

两个聊天入口在发送时按当前会话选用模型与图像理解路线。共享上下文装配器读取当前桌宠的私人记忆及最新 Skill 快照，再通过 `chat_turn_submit` 受理并使用 `chat_turn_stop` 停止指定尝试。完整聊天窗还可以处理待办的应用请求和会话删除。原生侧按实际 WebView 身份验证命令，并检查套组、会话、尝试、原生任务和 `hostRequestId`。窗口销毁后应用继续执行。宿主受理失败时错误回到发起会话并保留草稿，不会改走其他执行器或自动再次派发。

窗口路径写入的旧会话没有 Pi 历史，宿主无法从中续聊。这类会话保留为只读展示与检索历史，不提供重试、重新生成、编辑或创建分支入口，完整聊天显示只读提示；在其中发送消息时，消息落入当前套组的新宿主会话，与无套组遗留会话的规则相同，快捷入口同样新建会话。需要保留上下文的在用历史由 [.6 的一次性迁移工具](../../tasks/done/ZP-2026-0195.6-conversation-migration.md) 处理。

会话标题仍由窗口负责。新会话的首条用户消息在受理后存为回退标题，首条回复成功后经原有标题请求入口生成标题；没有窗口观察时完成的回复在历史被读取时补做，失败过的生成不重复。

两个聊天入口和桌宠主窗使用 `chat_turn_list` 的带版本快照。订阅按套组建立，先监听原生签名的 `z-pet://chat/hosted-turns-changed`，再读取快照。通知携带套组、会话与全局版本。收到当前套组的新版本后重新读快照，若读取期间已有更新版本则继续对账。完整聊天和快捷输入保留每 1.5 秒一次的周期核对。完整聊天用套组快照更新侧栏和控件，用会话快照与展示索引恢复原会话正文。发送只在当前套组的历史读取完成后可用。套组切换盖过进行中的读取时按新套组重新读取，宿主回报套组不一致时先重读套组事实再读历史，消息不会写进尚未落位的占位会话。快捷输入显示所关联轮次的停止入口。遇到需窗口执行的请求时，它显示「请在聊天窗口继续」，由「查看详情」定位到原会话和轮次。

桌宠主窗以事件驱动快照更新，只读当前套组的活动尝试、进程内近期终态和已保存答复的有界预览。切换套组会重新订阅，旧订阅的迟到快照被丢弃。版本缺口、页面恢复显示或 WebView 报告重新联网时重新对账。监听建立或快照读取失败时每 1.5 秒重试，收到提示但快照仍较旧时也走重试，恢复健康后停止周期读取。对已读取初始快照的主窗，宿主将同一套组的未读取通知合并，在 1.5 秒后最多补发一次最新版本，覆盖末条通知遗漏。成功的主窗快照会取消对应补发。

运行 `npm run ops:hosted-chat-webview-e2e` 可在隔离调试实例复现窗口销毁后的接管、停止和会话接续，以及并行轮次的桌宠投影。[E2E 范围](../../tasks/done/ZP-2026-0195.5-chat-and-pet-projections.md#开发-e2e-与验收证据) ZP-2026-0195.7 起同一入口还覆盖切换桌宠后聊天窗进入新套组、删除活动会话时停止其轮次，以及流式回复中强制结束应用进程后以同一 profile 重开：留下的尝试由启动结算标为中断，半稿保留，原会话可以继续，孤儿会话进程随之退出。

`conversations/hosted-turns.sqlite` 在一次事务中确定套组与产品会话对应的 Pi ID、写入用户消息和提交 ID，并占用会话的唯一活动槽。重复提交返回原尝试当前状态，收到忙碌回执的入口可以保留草稿。显式重试使用新提交 ID 指定旧尝试，只接受会话的最新尝试，复用用户消息并从原尝试的边界分配新的尝试和原生任务；`editsMessageId` 从被编辑消息的边界分支。宿主确认写入并投影用户消息与流式占位后才派发 Pi。原生任务绑定在派发前落盘，待处理应用请求由 broker 当前快照投影。派发使用随包 `session-worker.mjs`，Pi 会话文件是有效历史的唯一写入方。

`chat_turn_submit` 的可选 `context` 按尝试传递已装配的系统消息 `systemBlocks`、图像部分 `attachments`、附件引用文字 `attachmentText`、技能快照 `skillsSnapshotId`、主路线视觉能力 `modelSupportsImages`、委托图像路线 `imageAnalysis` 及 `modelRequestOptions`。模型选项沿用普通聊天的 `modelContextWindow`、`modelMaxOutputTokens` 及推理配置。图像部分要求主路线有视觉能力，附件引用文字要求委托图像路线。宿主使用已受理用户原文和已绑定 Pi ID 构造请求，并将附件引用文字附在模型侧用户消息末尾。纯附件首发使用空字符串作为用户原文。显式重试复用原消息，调用方按新尝试提供当轮快照。同一提交 ID 的回执重取继续使用已受理轮次。[宿主 Pi 适配器](../../../src-tauri/src/commands/ai/streaming/hosted.rs)

宿主在推进 Pi 游标的同一事务里记录每次尝试的工作过程（ZP-2026-0217）：`hosted-turns.sqlite` 的 `turn_events` 按宿主抵达顺序保存两类事件，工具调用之前已提交的回复片段（`reply`）和每次工具或应用操作（`tool`，带工具名、broker 操作 ID、执行 ID 与结果），`seq` 在尝试内递增。尝试标记、用户消息、最终回复和桌宠动作建议不记事件，普通陪伴聊天因此没有事件。流式边界在授权前报告调用、在回复 worker 之前报告 broker 新增的操作，宿主据此给步骤写上工具名与操作 ID；桌宠动作建议占隐藏步骤。调用与结果由宿主按 Pi 的顺序执行配对，结果只由 Pi 提交的条目写入，已提交结果的步骤不再被迟到的通知改写。`pet-chat` 的快照为列出的尝试附带事件，其他窗口标签不附带；完整聊天按 `seq` 把每次尝试的过程排在它自己的回复之前，气泡只保留最后一段回复，没有已提交结果的步骤随尝试终态显示为已停止或结果未确认。事件只含工具名、结果和操作 ID，界面只在该尝试绑定的任务内按 `operationId` 取详情，沿用既有身份与访问校验。调用、操作或执行通知写入失败时记录低敏诊断事件 `chat-turn-event` / `event-write-failed`。[实施与证据](../../tasks/done/ZP-2026-0217-chat-event-stream-and-recovery.md)

普通新消息沿最近一次成功轮次的 Pi 历史继续。若界面最近一轮以中断、失败或取消结束，发送时额外向模型提供该轮可见的原始用户请求、部分助手回复与终态作为有界系统上下文。该上下文不包含旧工具调用或结果，并要求模型重新核实其影响可能尚未确定的外部状态；显式重试仍从原轮次边界启动，原工具交换不会自动重放。当前聊天中的续作使用这份可见上下文，不通过跨会话历史视图重新找回同一请求。

停止以尝试为单位，等 Pi 进程和原生任务完成清理后才释放活动槽。清理超时后轮次显示可重试的 `stop-failed`。套组交接沿用原生准入屏障，旧套组排空前 preferences 提交拒绝激活新套组。删除活动会话需携带确认时的尝试 ID，宿主确认清理后才删除。进程重启时按 Pi 会话文件结算残留尝试：先把 Pi 已写入而宿主未确认的尾部条目补记成事件，再完整回复补投影为成功，没有已提交结果的工具调用记为结果未确认（结果 ID 与声明不同的按 Pi 顺序执行配对，不算未确认），其余标中断。自动应用请求只在活动轮次内有效。恢复只读已有记录，用户可显式重试，也可在新消息中明确接续；接续上下文仅包含上一轮可见请求、部分回复和状态，模型需重新核实外部状态。[轮次服务](../../../src-tauri/src/commands/chat_turns.rs) · [.4 持久化](../../tasks/done/ZP-2026-0195.4-session-persistence-and-recovery.md) · [聊天持久化](./chat-persistence-boundary.done.md#宿主轮次的-pi-历史与展示索引)

## 生命周期转换

| 事件 | 目标转换 |
| --- | --- |
| 切换或新建会话 | 只更换视图目标。旧会话轮次保持原态。 |
| 隐藏桌宠或收起 / 关闭聊天窗口 | 只改变可见性。已受理的活动轮次继续执行。 |
| 显式停止 | 取消当前会话的活动轮次及关联原生任务，记录 `cancelled / user-stop`。其他会话保持原态。 |
| 删除活动会话 | 先由用户确认停止并删除。只取消目标会话，所有轮次停止确认后删除消息数据。停止失败时保留该会话。外部副作用不回滚。 |
| 切换桌宠 | 对旧套组建立交接屏障，暂时禁止新轮次进入；枚举并停止全部会话的活动轮次，清除其自动应用请求，持久化 `interrupted / suite-switch`，释放 Presence。全部停止获确认后提交新身份。失败时保留旧套组为当前身份、禁止旧会话启动新轮次，并显示失败与重试；已完成停止的会话保留各自中断事实。 |
| 应用进程退出 | 中断进程内所有活动轮次，尽力保存已收到内容；重启显示中断并由用户主动重试。 |

对桌宠切换的工具调用也执行同一旧套组交接。发起切换的会话保留切换操作结果，旧套组其余未终结轮次中断。未停止成功的旧套组工作不能被错误记录为中断，也不能交给新套组。

## 应用请求与结果投影

每个会话独立跟踪自动应用请求。完整聊天窗领取前复核套组、会话、尝试和请求身份，一次领取并写回同一次请求。对于快捷输入发起的待处理请求，完整聊天窗显示原会话后才接手。窗口销毁或重载使已领取而未回执的请求以 `result-unconfirmed` 结算。重开原会话时可领取仍待处理的请求，也可复看已有结果。需要用户拿主意时，Agent 发普通消息结束该轮，后续回复在同一会话新开轮次。

回复、失败、停止和中断写回发起轮次，不改变当前查看目标。后台完成不抢焦点；会话列表状态由对应会话事实派生。删除和重试都只作用于目标会话，重试创建新轮次并保留其历史终态。

可见窗口正在展示发起会话时，用户直接在时间线阅读。收起窗口或查看其他会话时，观察到成功终态的窗口在会话栏标记未读，窗口重新可见并进入该会话时清除。应用进程写入轮次终态后，经宿主快照提供完成版本、完成时的桌面可见性和有界预览。主窗接入时恢复活动姿态，从接入时刻起处理新完成的轮次。回复气泡以会话与助手消息身份去重。[桌宠气泡设计](../../design/desktop-pet-ui-design.md#9-快捷回复气泡)

## 桌宠表现

每个执行中的轮次拥有独立的 Presence lease，释放使用相同的套组、会话和轮次身份。聊天舞台表现当前会话，桌面桌宠聚合当前套组的活动 lease。宿主快照在受理时投影为思考，首个工作工具实际执行时转为工作。工具之间和组织答复期间沿用工作姿态。窗口重建可恢复当前姿态，完成、失败或取消只释放该尝试的 lease。右键菜单开合、休息循环刷新和主窗显隐保留当前租赁。

聊天收起时，主窗口只从活动轮次的 `desktopPhase` 读取当前类别。宿主 `LiveView` 根据工具请求归类，在 `WorkStarted` 后展示执行类别，在 Pi 提交 `toolResult` 后转为整理结果。等待聊天窗口接手、停止以及停止失败按宿主状态投影。模型正文和动作建议不生成阶段。这个字段仅随 `main` 快照提供，工作过程事件仍仅给 `pet-chat`。并发时优先需要接手的轮次，同优先级保持当前尝试。

主窗的阶段和终态气泡不持有 Presence lease。成功预览只取最终答复，失败、取消只给状态，主窗快照排除失败和取消的半条正文。终态按会话与助手消息去重，展示优先于工作阶段，收起后再核对其余活动提示。[实现与验收](../../tasks/done/ZP-2026-0218-companion-chat-experience.md)

## 验证范围

实施任务 [ZP-2026-0193](../../tasks/done/ZP-2026-0193-conversation-execution-lifecycle.md) 已覆盖会话并行发送与各自回复、精确停止、多个会话请求、活动会话删除与失败重试、运行中重命名、切换桌宠交接失败与重试、桌面 Presence 聚合、视图卸载 / bootstrap 重建持续执行、窗口收起 / 重开以及进程退出恢复；收起窗口后的回复气泡与完成未读的交互验收见 [ZP-2026-0194](../../tasks/done/ZP-2026-0194-background-chat-reply-bubble.md)。配套代码落点已同步回填至 [聊天框架](./companion-chat-framework.done.md) 与 [助理工作区](./companion-assistant-workspace.done.md)。

