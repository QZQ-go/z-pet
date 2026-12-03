ID: ZP-2026-0193
Kind: feature
Priority: P1
Title: 会话执行生命周期独立化
Owner: qzq
Created: 2026-12-02
Updated: 2026-12-03
Scope: chat-session / assistant-task-lifecycle / pet-switch / multi-session-execution
Source: 2026-12-02 用户确认会话拥有独立生命态、切换桌宠批量中断及并发由用户管理
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/KB/decisions/0014-conversation-execution-lifecycle.md、docs/draft/conversation-execution-lifecycle-proposal.md、ZP-2026-0186、docs/product/AI桌宠聊天产品说明.md、docs/product/桌宠助理产品说明.md、docs/design/chat-window-ui-design.md、docs/architecture/ai/companion-chat-framework.done.md、docs/architecture/ai/companion-assistant-workspace.done.md

# 会话执行生命周期独立化

## 当前交接摘要

- 阶段一已于 2026-12-02 完成并提交，代码提交为 `a0c9f8ca`；`cb77a4ed` 记录任务进入 doing。完整聊天切换查看会话不取消回复，按会话投影忙碌与 Presence，授权和停止定位当前会话；原生不同会话任务可并行，精确停止不影响其他会话。
- 阶段二已于 2026-12-03 完成并提交（`0cf6b070`）。套组身份切换、创建、复制及删除活动套组后的回落共用原生准入屏障；屏障枚举套组内流请求，逐个精确取消并等待注册表排空，全部确认后才提交新身份。停止或提交失败保留旧身份与可重入 token；WebView 重建可恢复同一目标的 handoff，成功提交后按当前 profile 的 canonical activeSuite 恢复释放遗留屏障。发起切换的助理任务保留操作回执，其旧 suite 后续工具动作被拒绝。
- 阶段三（活动会话删除事务与运行中重命名）已于 2026-12-03 完成并提交（`46693e0f`）。
- 阶段四（跨会话侧栏状态投影与桌面 Presence 聚合）已于 2026-12-03 完成并提交（`92b9fdd7`）。
- 阶段五（稳定的跨 view/controller 执行 owner）已于 2026-12-03 完成并提交（`79bf9a82`）。新增 `src/chat/pet-chat-execution-owner.ts` 承接会话列表、活动回复、流式持久化、未读/终态标记、Presence 与助理轮询；`pet-chat-app` 支持 `dispose({ preserveExecution: true })` 仅卸载视图不中断执行；`pet-chat-bootstrap` 重建控制器时复用同一 `executionOwner`，仅在真实 `pagehide` / 窗口卸载 / 宿主退出时终止活动执行并保留 ZP-2026-0186 中断恢复契约。
- 阶段六（综合验收与文档收尾）已于 2026-12-03 完成：补充原生流注册表容量上限不取消无关请求的 Rust 单元测试，完成全部前后端门禁验证，架构文档 `conversation-execution-lifecycle.done.md` 与 `companion-chat-framework.done.md` / `companion-assistant-workspace.done.md` 及索引同步更新，任务归档至 `done/`。
- 已确认：隐藏桌宠、关闭或收起聊天、切换或新建会话均不影响已启动轮次；停止只针对当前会话；切换桌宠中断旧桌宠名下全部未结束轮次并撤销未决授权。
- 应用进程退出继续遵循 ZP-2026-0186，终止活动任务，重启后标记中断且不自动恢复。
- 方案设计于 2026-12-02 完成，任务随后由 ready 转入 doing。产品裁决见 [ADR 0014](../../KB/decisions/0014-conversation-execution-lifecycle.md)，完整边界与竞品证据见 [会话执行生命周期方案](../../draft/conversation-execution-lifecycle-proposal.md)。
- 已确认用户自行管理不同会话的并发；基础 Agent 不增加共享工作区冲突保护、自动隔离或应用级队列。已回填聊天、助理与聊天 UI 产品规范。
- 实施按会话级流与任务、精确停止和授权、桌宠切换交接、跨会话状态与 Presence、退出恢复及综合验收分阶段推进。架构文档随阶段回填当前代码事实与剩余目标。

## 实施记录

### 阶段一：跨会话运行与精确停止（已完成，2026-12-02）

- 前端：`src/chat/pet-chat-app.ts` 按会话维护 busy、runtime status、Presence router 和 presentation；切换查看目标只替换视图；Composer Stop 只停止当前会话回复与原生任务；后台回复仍写回发起会话。会话列表行可在后台执行期间继续打开菜单。
- 助理：任务状态、授权投影与停止均按 conversationId 过滤。旧任务缺少会话身份时只在未选择会话的兼容上下文展示，不向已选中的其他会话猜测归属。
- 原生：同一 suite 不同 conversationId 可并行活动，同一会话仍保持单活动任务；缺少会话身份的调用保留 suite-wide 独占；停止只取消匹配 task/request 的 stream。
- 验收：`npm test` 通过（6254 passed，2 skipped）；`npm run build` 通过；前端定向测试 234/234 通过；Rust 四项新增定向测试通过；`npm run docs:check` 在路径同步后通过。本阶段之外仍需完成窗口 owner 与桌宠交接生命周期后，才能验收整体目标。

### 阶段二：套组切换交接事务（已完成，2026-12-03，`0cf6b070`）

- 前端交接统一包住直接切换、创建、复制、活动套组删除后的回落，以及助理 `suite_activate`。发起切换的任务 ID 从待停止集合排除，工具结果按发起时的旧 suite 返回；失败显示可重试状态。
- 原生 suite gate 与请求注册共用稳定锁顺序，覆盖普通聊天流和助理任务。停止按 requestId 定位，等待流从注册表退出；超时不释放 gate。token 绑定目标 suite，允许同目标在 WebView 重建后恢复，拒绝不同目标接管。
- 偏好提交结果不确定或停止失败时保留旧 suite 与 gate。偏好已提交但释放回执失败时，重建后仅在同 profile、canonical activeSuite 匹配目标时清理遗留 gate。旧 suite 的后续工具调用在工具执行入口被拒绝。
- 阶段验证：前端定向验证 9 文件 253/253 通过；`npm test` 通过（6267 passed，2 skipped）；`npx tsc --noEmit`、`npm run build`、`npm run docs:check` 通过；Rust suite handoff 5 项与请求排空超时/确认测试通过。

### 阶段三：活动会话删除事务与运行中重命名（已完成，2026-12-03，`46693e0f`）

- 删除存在活动轮次或待授权任务的会话时，确认弹窗明确说明会先停止该会话轮次并撤销待处理授权、再删除本地聊天记录，不影响其他会话且不回滚已完成外部副作用。
- `pet-chat-assistant-controller` 新增按会话查询活动状态与严格抛错的停止确认入口 `confirmStopForConversation`，原生 `assistant_stop_task` 同步等待流从注册表排空并在超时后允许重试。停止确认失败时保留会话与活动工作并在弹窗内提示重试。
- 删除会话前在 `pet-chat-persistence-controller` 中清理该会话尚未落盘的防抖内容更新与历史写入失败记录，避免触发伪写入失败。重命名不再受执行中状态阻塞；非桌面套组切换回退路径同步使用 `suite-switch` 中断原因。

### 阶段四：跨会话侧栏状态投影与桌面 Presence 聚合（已完成，2026-12-03，`92b9fdd7`）

- 侧栏会话行按优先级投影 `waiting-approval`（待授权）、`running`（进行中）、`failed`（失败）、`interrupted`（已中断）与 `unread`（后台完成未读）；`rail-stage` 处于桌宠舞台视图时在「聊天记录」Tab 显示低噪音状态指示点。后台完成、失败或中断不切换当前选中会话、不抢焦点；切回会话即清除未读标记。切宠中断消息区分展示 `本轮中断（切换桌宠）`。
- `pet-chat-assistant-controller` 扩展全会话状态回调 `onConversationStatusesChange`，后台会话进入 `waiting-approval / waiting-host` 时同步更新侧栏标记并暂停对应会话的工作 Presence。
- `pet-chat-feedback-presentation` 支持 `stage / desktop / none` 三态投影：窗口打开时仅当前查看会话驱动聊天内舞台，切换会话平滑切换舞台投影；窗口收起后全部活动会话交接至桌面。
- 桌面 `chat-action-bridge` 维护活动 lease 集合并按 `working > thinking` 优先级聚合：低优先级或不展示 lease 结束不干扰当前表现，展示中 lease 结束自动晋升其余活动 lease，仅在全部活动 lease 释放后回归静息。

### 阶段五：稳定的跨 view/controller 执行 owner（已完成，2026-12-03，`79bf9a82`）

- 新增 `src/chat/pet-chat-execution-owner.ts` 持有会话列表、活动轮次、流式持久化、未读与终态状态、Presence router/presentation 和助理控制器，并与单次 `mountPetChatApp` 视图实例解耦。
- `pet-chat-assistant-controller` 增加 `detach()` 仅解除 DOM 监听而不停止轮询或活动任务；`pet-chat-reply-controller` 支持动态读取最新 responder/factory。
- `pet-chat-app` 支持 `dispose({ preserveExecution: true })` 仅分离视图而不取消活动轮次；视图卸载期间后台轮次继续流式写入、持久化并更新未读/终态，新视图挂载后直接恢复最新状态且不重发请求。
- `pet-chat-bootstrap` 的 `remountActiveController()` 在非演示聊天重建时复用同一 `executionOwner`；真实 `pagehide` 与 `stableController.dispose()` 仍终止活动执行并落盘 `interrupted / disposed`，保持 ZP-2026-0186 退出恢复契约。

### 阶段六：综合验收与文档收尾（已完成，2026-12-03）

- 补充 Rust `commands::ai::streaming::registry` 容量上限不取消现有无关请求的单元测试（`capacity_limit_rejects_excess_request_without_cancelling_existing_requests`），并修复 `commands::assistant::app_tools::tests::TaskFixture::remove_suite` 在删除活动套组后回落 `activeSuiteId` 以匹配阶段二套组守卫。
- 补充前端并发多授权隔离回归测试（`src/chat/pet-chat-app.test.ts`：`isolates concurrent pending approvals across multiple sessions and resolves each independently`），覆盖两个待授权会话 + 一个空闲会话并发场景下的徽标投影、composer 授权卡隔离与各自独立批准/拒绝。
- 浏览器真实视觉验收（2026-12-03，DEV 预览入口 `http://127.0.0.1:1420/?view=chat&assistantFixture=multi-session`，DPR 1）：
  - `1100×760`（默认桌面尺寸）：「桌宠舞台」视图下「聊天记录」Tab 右上角显示 6px 琥珀色状态点（`data-chat-tab-status="waiting-approval"`，`aria-label="聊天记录（有待授权对话）"`，`docOverflowX: 0`）；切到「聊天记录」视图后 Tab 指示点立即隐藏，全部 4 类状态徽标（待授权 / 进行中 / 失败 / 已中断）均与会话标题保持单行 38px 紧凑对齐、长标题省略截断、`本轮中断（切换桌宠）` 正文清晰、`listOverflowX: 0`；右键删除运行中会话弹出 `420×274` 确认框，首次停止失败内联展示 `.pet-ui-dialog__error` 并将焦点落至「重试停止并删除」，Escape 关闭弹窗并恢复焦点至原会话行。
  - `820×620`（接近最小尺寸）：`docOverflowX: 0`、`listOverflowX: 0`，切入待授权会话后 composer 授权卡完整落于视口内且输入框可达。
  - `560×420`（桌面窄窗口回退）：`docOverflowX: 0`，展开上方抽屉后横向 66px 会话卡片内状态徽标均保持单行居中对齐。
  - 视觉验收中发现并当场修复两处真实缺陷：① `.pet-chat-history__row` 原继承单列 grid 导致状态徽标折行至第二行，改为 flex 水平对齐并消除多余外边距；② `syncCompanionPresenceFoldedState()` 切到「聊天记录」Tab 未同步刷新 Tab 指示点，补充 `syncSessionRowStatusesInDom()` 后即时隐藏。
- 文档同步与归档：架构文档晋升为 `docs/architecture/ai/conversation-execution-lifecycle.done.md`，同步回填 `docs/architecture/INDEX.md`、`companion-chat-framework.done.md`、`companion-assistant-workspace.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/design/chat-window-ui-design.md` 及 ADR / 产品 / 草案引用。
- 综合验收门禁：Rust 全量 `cargo test` 通过（`z_pet_lib` 841 passed / 0 failed / 20 ignored；`runtime_lifecycle` 5 passed / 0 failed）；前端全量 `npm test` 通过、`npm run build`（含 `tsc` 与 `vite build`）通过、`npm run docs:check` 零告警通过。

## 实施前代码基线（2026-12-02）

- 完整聊天切换已有会话会取消原会话回复并停止助理工作：`src/chat/pet-chat-app.ts#activateSession`。
- 完整聊天发送门控和 Composer busy 状态使用窗口级 `thinkingSessionId`：`src/chat/pet-chat-app.ts#prepareChatSubmission`。
- 回复 controller 已通过 `activeRuns` 按会话保存流，但 UI 与销毁逻辑尚未实现跨视图独立生命周期：`src/chat/pet-chat-reply-controller.ts#createPetChatReplyController`。
- 原生助理限制每只桌宠同时一个活动任务；停止原生任务仍按窗口取消 streams：`src-tauri/src/commands/assistant/mod.rs#assistant_stop_task`、`src-tauri/src/commands/ai/streaming/registry.rs#cancel_streams_for_window`。
- 审批 UI 目前从观察到的活动任务中选取入口；无法稳定并列呈现多个会话的审批：`src/chat/pet-chat-assistant-controller.ts#pendingAuthorization`。
- 桌宠表现、窗口交接与应用退出的已实施边界以 [ZP-2026-0186](../done/ZP-2026-0186-chat-window-background-task-continuation.md) 和当前 `.done.md` 架构正文为准。

## 目标

实现每段会话独立的执行生命态。切换查看目标不会取消工作，停止、审批、消息与表现只作用于目标会话；切换桌宠时旧套组全部活动轮次被中断。产品与目标架构见 [ADR 0014](../../KB/decisions/0014-conversation-execution-lifecycle.md) 和 architecture index 中的生命周期架构条目。

目标体验是用户可以在多个会话之间切换或并行工作，并始终能对正确会话查看进度、授权、停止、重试和取得结果。桌宠切换构成旧桌宠名下活动会话的统一中断边界。

## 已确认行为

- 隐藏桌宠、收起或关闭聊天窗口、切换或新建会话不会停止任何已有活动轮次。
- 每个会话的停止入口只停止该会话当前轮次及其任务，不影响其他会话。
- 桌宠切换先阻止旧套组启动新轮次，再中断旧桌宠名下所有未终结轮次，包括等待授权的轮次，撤销旧授权并释放对应 Presence。只有全部停止得到确认后才激活新桌宠；失败时保留旧桌宠为当前身份并展示重试。已经发生的文件操作保留。
- 用户自行控制跨会话并发。基础 Agent 不负责防止共享工作区里的并行文件冲突，也不增加自动工作区隔离或应用级并发调度；现有权限和审批仍然生效。
- 删除活动会话需确认停止该会话并删除；只有目标会话的轮次与授权受影响，未确认停止时保留会话。已发生的外部操作不回滚。
- 真正退出应用仍中止活动执行。应用重启不自动续跑，按照既有恢复契约显示中断状态。

## 已完成的方案设计

- 对照 OpenCode、OpenBitFun 与智谱 ZCode 的开源实现，固定版本、源码链接和当前可采纳机制见草案。
- 用户批准的产品规则、竞品证据和目标所有权模型已记录于 ADR、产品与设计文档、计划架构和方案草案。
- 当前 `.done.md` 继续描述实施前事实；此任务实施阶段逐步更新相应架构代码落点。

## 计划分步交付

### 架构与回归边界

保留现有存储合同、任务权限、窗口收起与进程退出规则。同步包含完整聊天、快捷输入、Pi worker、Tauri 流和多窗口存储消费方回归；共享工作区并发由用户控制，不新建锁、自动隔离或应用级调度能力。

### 会话级生命周期与路由

将运行记录与界面实例解耦，为每个轮次保存 `suiteId / conversationId / turnId` 及相关任务身份。切换会话只改变投影；不同会话可以各有一个活动轮次；新事件落回发起会话。页面销毁不再等同聊天关闭，宿主退出仍执行明确中断。

### 精确停止与授权隔离

停止和审批以会话轮次及原生 task / approval 身份定位，拒绝迟到回执和跨会话状态污染。待授权请求在会话切换后仍可被定位和处理；新会话的 composer 不显示其他会话的授权动作。

### 原生会话任务与资源边界

按决议为 Pi / 原生助理建立按会话归属的活动任务注册与精确取消能力。用户控制各会话的任务范围和并行数量。基础 Agent 不加入共享工作区冲突保护、自动隔离或并发调度；运行时达到自身容量限制时，向目标会话明确报告，不停止不相关会话。

### 桌宠切换与 Presence 聚合

桌宠切换采用单一交接流程，阻止旧身份新任务、取消所有旧桌宠轮次、撤销审批、持久化终态、释放每轮 Presence，再激活新身份。多个轮次共享单只桌宠的舞台状态应可聚合，单轮终态不能清理其他活动轮次的状态。

### 可观察状态与综合验收

侧栏区分运行、待授权、失败、完成未读和中断；后台完成不夺焦点。建立跨会话验收矩阵，覆盖同时运行、互相停止、多个授权、切桌宠时取消、窗口隐藏和退出恢复。

## 方案验收

- 产品规则完整区分切换查看目标、停止单轮、切换桌宠和退出应用。
- 事件、任务、审批、结果和 Presence 都有可验证的会话归属，不依赖当前选中会话猜测身份。
- 同一会话的轮次顺序确定，不同会话可以独立活动；达到运行时资源限制时不终止无关工作。
- 不同会话的轮次、审批、状态、结果与停止均能独立定位；共享工作区并发由用户控制，现有权限和审批仍有效。
- 桌宠切换仅在旧套组所有未终结轮次与审批确认中止后完成；失败保留旧套组身份，可重试，不影响已完成外部副作用记录。
- 删除活动会话前明确确认仅停止并删除目标会话；取消操作或停止失败时保留会话。
- 界面可查看后台会话状态、回到待授权会话并精确停止目标会话。
- 应用退出和重启沿用 ZP-2026-0186 的中断及恢复边界。
- 会话执行 owner 的窗口隐藏、重开与控制器重建不改变活动轮次；只有用户停止、切换桌宠或应用退出会终止活动执行。
- 产品、ADR、交互设计、目标架构和代码状态一致；实现后同步更新架构索引与状态。

## 范围与边界

- 不构建脱离主应用进程的 daemon，不承诺系统退出或重启后任务继续运行。
- 不将旧桌宠的授权、会话、工具权限或 Presence 转移给新桌宠。
- 不回滚中断前已经完成的文件、命令或其他外部副作用。
- 不增加共享工作区冲突锁、版本检测、自动 worktree 或应用级跨会话任务队列；并发选择归用户管理。

## 长期结论回填

产品定义、聊天交互、跨域决策和目标架构已回填至 [AI 桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[桌宠助理产品说明](../../product/桌宠助理产品说明.md)、[聊天窗口设计](../../design/chat-window-ui-design.md)、[ADR 0014](../../KB/decisions/0014-conversation-execution-lifecycle.md)、[会话执行生命周期架构](../../architecture/ai/conversation-execution-lifecycle.done.md)、[聊天框架架构](../../architecture/ai/companion-chat-framework.done.md)、[助理工作区架构](../../architecture/ai/companion-assistant-workspace.done.md) 与 [Tauri 宿主窗口架构](../../architecture/host-shell-windowing.done.md)。

