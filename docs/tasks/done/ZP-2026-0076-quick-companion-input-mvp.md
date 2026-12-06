ID: ZP-2026-0076
Kind: feature
Priority: P1
Title: 桌宠快捷输入与桌面陪伴回复 MVP
Owner: qzq
Created: 2026-09-24
Updated: 2026-10-07
Scope: chat, companion, host-shell, assistant, desktop-pet
Source: user-request（快捷键唤起轻量输入、桌面陪伴工作与回复气泡）
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0018, ZP-2026-0030
Related: docs/product/AI桌宠聊天产品说明.md, docs/product/桌宠助理产品说明.md, docs/architecture/ai/companion-assistant-workspace.done.md, docs/architecture/host-shell-windowing.done.md

# 桌宠快捷输入与桌面陪伴回复 MVP

## 当前交接摘要

2026-09-26（收尾）：用户完成真实场景人工验收，确认快捷输入唤起、提交后桌宠留在桌面工作、回复气泡与详情回看的整体体验可用，任务迁移 `done/`。真实 Tauri 运行态项（快捷输入全局键、气泡终态与原生 click-through、透明窗口呈现）随本次日常使用一并确认；Windows WebView2 透明表现与输入法环境下的快捷键表现未单独实测，属于独立平台验证范围，不阻塞 MVP 验收。长期结论已回填 5 处长期文档（见文末收尾记录）。

## 历史推进与验收记录（2026-09-24 至 2026-09-26）

2026-09-26：快捷输入浮层视觉收尾为透明悬浮卡片。`pet-quick-input` 窗口开启 `transparent: true` 并关闭原生阴影（`ToolWindowConfig` 新增 `shadow` 字段，chat / console 保持 `shadow: true`）；前端 `.quick-input-surface` 以 12px 透明边距渲染 16px 圆角卡片，承接柔和投影与 hairline 边界。头部为青绿 presence 圆点 + eyebrow + 桌宠名，关闭改为无边框幽灵按钮；输入区为内嵌浅底字段，聚焦转白底 + 青绿细边 + 共享 focus ring， caret 取强调色；发送为青绿胶囊按钮，状态入口为胶囊次级按钮。DOM 契约（`data-quick-input-*`、`.quick-input-surface__label`）未变。浏览器 fallback 验证：`?view=quick-input` 在 480×180 / 1100×760 / 820×620 / 560×420（DPR 1，headless Chrome 截图 + ego-browser CDP 度量）无横向 / 纵向溢出，发送与关闭均在视口内，textarea 初始聚焦；焦点仿真下 `:focus` 计算样式为白底、45% 强调色细边、3px 共享 ring；blocked 态显示危险色状态与“打开 AI 设置”胶囊入口且保留草稿。透明窗口在真实 Tauri 运行态（尤其 Windows WebView2）的呈现仍需原生实测。

2026-09-26：完成基础设施审阅与 UI 收尾。快捷输入在提交边界刷新当前套组快照，原生 `pet-quick-input` 任务使用任务级 full 权限但不改持久套组权限；气泡矩形已注册到主窗口透明层命中测试，隐藏空白继续穿透；quick input 与回复气泡完成正式视觉、按钮、焦点和键盘交互。视觉收尾后 `pet-quick-input` 原生窗口改为透明并关闭原生阴影（`ToolWindowConfig` 新增 `shadow` 字段，`transparent: true` / `shadow: false`），圆角卡片与柔和投影由前端 `.quick-input-surface` 承接（原生阴影会描出整个透明矩形）；用户已在真实 Tauri 窗口日常使用并确认可用。Wave 1-3 基础设施原有事实如下：

- Wave 1 `companion-turn-coordinator.ts`（后续随 ZP-2026-0197 退役）：headless 轮次协调器，复用 reply controller / persistence controller / presence router / observability 模块；普通聊天保留 UI 专属装配，快捷入口使用这套 headless 编排；套组感知会话解析（空会话仅在 store 无套组意见或匹配时收养，无套组改写 API，不匹配一律新建）；单活动任务冲突（协调器活动轮 / 提交在途 / 原生工作任务探测）；无终态流防御性兜底 settle；`entryPoint` 仅进 `turn-submitted` 低敏 trace（`AiChatTraceStep`/`AiChatTraceSourceWindow` 扩展 `turn-submitted` / `quick-input`），未进入消息 schema 与数据库。
- Wave 2：Rust 注册 `CommandOrControl+Shift+Space`（`QUICK_INPUT_SHORTCUT`，注册失败记 `quick-input-shortcut-register` 诊断）；聊天窗口已打开时快捷键聚焦聊天窗口并发 `z-pet://chat/focus-composer`；否则打开/聚焦 `pet-quick-input`（480×180 无边框置顶、跳过任务栏、固定尺寸、不执行 handoff，`ToolWindowConfig` 新增 `always_on_top`/`skip_taskbar` 字段）。前端 `quick-input` 视图（Enter/Shift+Enter/Esc、空输入不提交、初始焦点、提交后隐藏不取消、busy 显示“当前正在处理”+查看详情）；presence 以 `pet-quick-input` 来源发给主窗口；transport emit 新增 `sourceWindow`/`targetWindow` 选项并修复同步 emit 失败的未处理 rejection；capability 增加 `pet-quick-input`；高级设置“快捷键”组按平台展示快捷输入组合（`data-quick-input-shortcut` 行）。
- Wave 3：`pet-quick-turn-events.ts` 终态低敏投影（120 字摘要上限）经既有 transport 发主窗口；`pet-desktop-reply-bubble.ts` 气泡控制器（identity 去重、Markdown 摘要清洗、45s 过期、superseded/dismiss、openActive，内存态不跨重启）；主窗口 `desktop-reply-bubble-surface` 接线渲染最小气泡宿主，点击经 `openPetChatWindow({ focusTarget })` 定位；聊天窗口支持 `focusSessionId`/`focusMessageId` URL 参数与 `z-pet://chat/locate-message` 事件，`pet-chat-app` 新增 `locateMessage`/`initialFocusTarget`，`activateSession` 返回可等待的 hydration Promise。

验收结论与遗留边界（2026-09-26 收尾时点）：

- 主窗口气泡交互层已由 runtime overlay hit-test 覆盖，透明空白保持穿透；气泡终态与原生 click-through 已随真实 Tauri 日常使用确认。
- UI 视觉验收：本地 Vite WebView fallback 已完成 `?view=quick-input` 的 480×180 / 1100×760 / 820×620 / 560×420 四档检查（悬浮卡片形态、无溢出、控件可见、焦点与 blocked 态度量见交接摘要）；透明悬浮卡片的实际呈现已在真实 Tauri 运行态（macOS）使用确认。Windows WebView2 透明表现未单独实测。
- Wave 4 真实场景验收已由用户完成（快捷输入整体体验确认可用）；输入法环境下的快捷键表现未单独逐项记录。
- 遗留已知边界：快捷输入窗口被操作系统真正销毁（非隐藏）时 turn 会随 `ai::cancel_streams_for_window` 取消；MVP 只保证“隐藏/Escape 不取消”。如需覆盖销毁场景另立任务。
- 收尾验证：`npm test` 通过（268 个测试文件，2920 passed、1 skipped），`npm run build`、`npm run docs:check`、`npm run check:submodules`、`cargo test --manifest-path src-tauri/Cargo.toml --lib`（333 passed、7 ignored）均通过。

2026-09-24：用户确认先验证“快捷输入 → 桌宠留在桌面工作 → 完成后气泡回复”的完整体验。MVP 快捷输入路径默认使用完全开放权限，不在小输入框或回复气泡中引入审批；普通聊天现有的“需审批 / 完全开放”选择保持不变。

快捷输入已接入 Companion Turn Coordinator；完整聊天窗口继续保留自身面向 UI 的提交装配，但与快捷入口复用 reply controller、persistence、presence、AI responder 和原生 Assistant 任务边界。快捷输入不是第二套 Agent，也不按每次任务创建新会话。

## 目标

验证下面这条最短产品闭环：

1. 用户通过一个全局快捷键唤起小型输入浮层。
2. 用户可以输入普通闲聊，也可以直接交代一件小工作，不需要选择模式。
3. 输入提交后浮层隐藏，当前桌宠继续留在桌面上，并通过已有 thinking / working Presence 表现处理过程。
4. 回复和工作结果先写入现有聊天会话与助理任务记录。
5. 桌宠在桌面旁显示一条简短回复气泡；用户点击气泡后进入完整聊天窗口查看全文、工具记录、审批替代信息和结果入口。

产品验证重点是“把一句话直接交给桌宠”是否自然、快速和有生命感，而不是新增一套通用 Agent 工作台。

## MVP 权限决策

快捷输入路径在本阶段固定使用 `full` 权限：

- 不在快捷输入浮层中显示文件访问、命令执行或联网搜索审批卡。
- 不在桌面回复气泡中等待或承接审批操作。
- 需要外部文件、命令或联网工具时，直接沿用现有完全开放工具策略执行。
- 仍然只调用当前系统已经接入的工具；完全开放不代表凭空获得浏览器、Office 解析或其他未接入能力。
- 操作系统权限、账户登录状态、工具预算、取消和失败处理继续生效。
- 用户在输入中明确提出的只读、不要修改等约束仍然有效；完全开放不产生新的用户目标。
- 普通聊天窗口继续使用当前持久化的权限选择和审批语义，不被快捷输入的实验策略覆盖。

这是为了先验证低摩擦体验的临时 MVP 决策，具有明确的权限风险。公开合并或正式发布前必须由维护者单独审阅；后续应增加快捷任务的可见权限提示、审批护栏或可选模式，而不是把本阶段行为默认为长期安全方案。

## 当前事实与代码入口

- 全局快捷键注册位于 `src-tauri/src/platform/shortcuts.rs`，当前 `CommandOrControl+Alt+P` 只负责显示 / 隐藏桌宠；快捷输入需要新的稳定组合，不能复用该动作，也不应占用 macOS `Command+Space`。
- 完整聊天窗口由 `src/shell/pet-chat-window.ts` 创建和聚焦，打开时会执行聊天舞台 handoff；快捷输入浮层不能沿用该 handoff，否则主桌宠会从桌面消失。
- 会话、当前活动会话和消息写入由 `src/chat/conversation-store.ts`、`src/chat/conversation-tauri-sqlite-store.ts` 与 `src-tauri/src/commands/chat_database/` 承接。
- 普通发送与回复编排目前集中在 `src/chat/pet-chat-app.ts`；快捷入口不应复制 provider、历史、标题和回复落盘逻辑，应先抽出可被完整聊天和快捷输入共同调用的 headless turn coordinator。
- `src/chat/pet-chat-reply-controller.ts`、`src/chat/pet-chat-assistant-controller.ts` 和 `src/assistant/assistant-client.ts` 已有回复、任务、工作记录、取消和结果关联能力。
- 桌宠思考 / 工作表现由 `src/chat/pet-chat-presence-feedback-router.ts` 等现有链路驱动；快捷任务应复用该链路。
- 现有会话搜索位于 `src/chat/pet-chat-session-search.ts`，当前用于本机会话列表过滤和消息预览，还没有把搜索结果自动注入下一轮模型上下文的能力。

## 会话与上下文规则

快捷输入默认追加到当前桌宠的当前活动会话。它是一种入口，不是一种会话类型。

- 用户显式点击“新建会话”时才切断上下文。
- 快捷入口解析活动会话时必须同时校验当前 `suiteId`，不能让切换后的桌宠继承另一只桌宠的活动会话。
- 没有匹配当前套组的可用会话时，创建新的当前套组会话。
- 每条快捷输入仍然是普通 user message；可选的 `entryPoint: quick-input` 只作为低敏 UI / 诊断元数据，不改变 AI 历史语义。
- 当前上下文投影的 40 条消息 / 24,000 字符限制可作为 MVP 的初始上限，但接近上限时应保留可解释的状态提示，不能把早期上下文被尾部截断伪装成长期记忆。
- 自动摘要、长期记忆和自动历史召回不属于本任务的首轮实现。

后续历史保险应新增受控的 conversation recall 能力：只返回少量带 session/message identity 的命中片段，限制字符数并标记为历史参考，禁止把全库消息静默拼入 prompt。

## 目标用户流程

### 快捷输入

- 注册一个不与系统 Spotlight 冲突的固定组合，例如 `CommandOrControl+Shift+Space`；具体组合在 macOS、Windows 和输入法环境中实测后固定。
- 快捷键由 Host Shell 唤起或聚焦 `pet-quick-input` 小窗口，窗口保持轻量、可键盘操作和有明确初始焦点。
- 桌宠主窗口保持可见，不执行完整聊天窗口的 companion handoff。
- `Enter` 提交，`Shift+Enter` 换行，`Escape` 关闭浮层；输入为空时不提交。
- 完整聊天窗口已经打开时，优先聚焦其 composer，避免同时出现两个输入焦点。

### 提交与执行

- 快捷浮层只提交文本和当前 suite / session identity，不直接调用 provider。
- coordinator 将消息追加到当前会话，并沿用现有 responder、reply controller、AssistantTask、诊断和持久化链路。
- 提交后浮层立即隐藏，但不能因为浮层关闭而取消已经开始的任务。
- 当前桌宠进入 thinking；首次真实工具执行后进入 working，并保持到本轮终态。
- 每只桌宠当前仍只允许一个活动工作任务。已有任务运行时，MVP 不排队、不合并第二轮输入，浮层显示“当前正在处理”，并提供打开详情的入口。

### 回复气泡

- 回复气泡只消费已经落盘的 assistant message / AssistantTask 终态，是聊天记录的临时投影，不建立第二份消息记录。
- 气泡显示短文本摘要，去除 Markdown 复杂结构和过长工具输出；完整回复、工作记录、结果文件和失败详情留在聊天窗口。
- 气泡以 `sessionId + messageId` 或等价稳定 identity 去重，避免多窗口事件重复展示。
- 点击气泡打开或聚焦完整聊天窗口，并定位到对应会话、消息和工作记录。
- 成功、失败和取消都应有简短状态；快捷路径不会出现审批等待气泡。
- 桌宠被用户隐藏、任务结果到达时主窗口不可用或气泡无法显示时，结果仍必须保留在聊天历史，并提供打开聊天的恢复入口。
- 气泡有明确的过期和关闭行为，不能在应用重启后重复播放旧回复；重启后的完整事实以聊天历史和助理任务记录为准。

## 任务生命周期边界

现有产品把聊天窗口关闭、切宠和退出定义为停止任务；快捷输入浮层不能直接继承这个生命周期。实现必须明确区分：

- 关闭快捷输入浮层：只关闭输入表面，不取消已提交任务。
- 明确点击停止：沿用现有取消语义，停止后不启动新的工具操作。
- 切换桌宠：取消或中断当前桌宠的活动任务，不能由新桌宠误领结果。
- 应用退出：沿用当前退出停止和重启标记为 interrupted 的策略，不自动恢复。
- 完整聊天窗口打开后查看任务：不应因为查看详情而创建第二个任务或重复执行。

## 分步交付

### Wave 1：共享请求编排

- 从 `pet-chat-app.ts` 抽出可被窗口 UI 调用的 headless turn coordinator。
- 统一 suite identity、活动会话解析、消息写入、回复启动、任务关联和终态事件。
- 增加快捷入口来源元数据与单活动任务冲突处理。
- 补充普通聊天 UI 装配与 headless 快捷入口的跨入口回归证据，确认两者继续消费相同的 reply / persistence / presence / responder 模块。

### Wave 2：Host Shell 与快捷输入

- 注册新的全局快捷键并补充注册失败诊断。
- 增加 `pet-quick-input` 窗口或等价轻量 surface，处理显示、聚焦、Escape、提交和关闭。
- 不执行聊天舞台 handoff，不隐藏桌宠主窗口。
- 在高级设置的固定快捷键区域展示新组合；MVP 不做自定义快捷键。

### Wave 3：桌面回复气泡

- 增加 main pet bubble controller，监听 coordinator 的完成 / 失败 / 取消事件。
- 以稳定消息 identity 去重，限制摘要长度，处理超时、关闭、隐藏和恢复入口。
- 点击后打开完整聊天并定位消息；完整聊天已经打开时直接刷新对应会话。
- 复用现有桌宠 Presence，增加最小必要的气泡表现，不把聊天窗口扩成工作台。

### Wave 4：真实场景验收

- 普通闲聊：快捷输入一句话，桌宠完成自然回复并显示气泡。
- 文件工作：输入“帮我看一下桌面上刚出现的资料并给我简短汇报”，在 MVP 完全开放策略下直接执行并交付结果。
- 连续任务：任务 1 完成后通过快捷输入提交任务 2，验证仍使用同一会话上下文。
- 详情回看：点击气泡进入完整聊天，看到全文、任务记录和结果入口。
- 运行中重复唤起：显示已有任务状态，不产生并发工作任务。

## 验收标准

- 固定快捷键在支持平台上可唤起输入浮层；不覆盖现有显示 / 隐藏快捷键，也不依赖 `Command+Space`。
- 浮层初始焦点正确，Escape 关闭后焦点回到合理的桌面表面，窗口没有横向溢出或被屏幕边缘裁切。
- 提交后桌宠主窗口仍在桌面上，显示 thinking / working / 完成或失败表现。
- 快捷输入外部文件或联网任务时不会出现审批卡或等待审批状态，能够直接沿用 `full` 权限完成当前已接入工具的执行。
- 完整聊天窗口的普通会话仍保持原有需审批 / 完全开放行为。
- 快捷输入消息、assistant 回复、`workRequestId`、AssistantTask 状态和结果记录均能在现有数据域中找回。
- 快捷输入连续提交默认使用同一当前套组会话；切换套组后不会泄露上一只桌宠的上下文。
- 关闭快捷浮层不会取消已提交任务；明确停止、切宠和退出仍遵守现有取消边界。
- 回复气泡只展示一次，摘要可读，点击后能定位完整消息；气泡失效不影响聊天历史和任务记录。
- 当前活动任务存在时不会产生第二个活动任务，也不丢失用户输入反馈。
- 通过 `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`，并按 UI 工作流在 `1100×760`、`820×620`、`560×420` 检查输入浮层、焦点、气泡和窗口边缘行为。

## 非目标、风险与回滚

本任务不包括：

- 自动摘要、长期记忆、向量检索或跨会话自动召回；
- 快捷任务排队、后台定时任务、重启后自动恢复；
- MVP 阶段的快捷任务审批、权限编辑器或细粒度授权护栏；
- 另造一套 provider、Agent loop、工具协议或聊天数据库；
- 将回复气泡扩展为完整日志面板、编辑器或第二个聊天窗口。

主要风险是快捷路径固定完全开放后，外部文件、命令和联网工具会在没有逐任务确认的情况下执行。该风险必须在公开合并 / 正式发布前由维护者审阅，后续护栏至少应考虑一次性权限提示、快捷入口权限开关、任务范围审批和结果可追踪性。

若 MVP 需要回滚，应移除快捷键注册、quick input surface、bubble controller 和 coordinator 的快捷入口适配；保留现有普通聊天、AssistantTask、会话历史和完全开放 / 需审批设置，不删除已经产生的聊天记录、工作记录或成果。

## 长期回填

实现并验收后，按事实更新：

- `docs/product/AI桌宠聊天产品说明.md`：补充快捷入口与桌面回复气泡的产品行为；
- `docs/product/桌宠助理产品说明.md`：说明快捷 MVP 的临时完全开放边界及后续护栏方向；
- `docs/architecture/ai/companion-chat-framework.done.md`：记录 coordinator、会话入口和任务生命周期边界；
- `docs/architecture/host-shell-windowing.done.md`：更新快捷键与 quick input 窗口事实；
- 对应 UI 设计文档：记录输入浮层、桌面气泡和详情跳转的长期交互规则。

## 收尾记录

- 2026-09-26：用户完成真实场景人工验收，确认快捷输入 → 桌宠桌面工作 → 回复气泡 → 详情回看的整体体验可用，任务迁移 `done/`。
- 实现提交：`05878e5f`（feat(chat): ZP-2026-0076 桌宠快捷输入与桌面回复气泡 MVP）。
- 长期回填落点：[AI桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[桌宠助理产品说明](../../product/桌宠助理产品说明.md)、[companion-chat-framework](../../architecture/ai/companion-chat-framework.done.md)、[host-shell-windowing](../../architecture/host-shell-windowing.done.md)、[chat-window-ui-design](../../design/chat-window-ui-design.md)。
- 遗留边界：Windows WebView2 透明表现与输入法环境实测留待 Windows 平台日常使用确认；快捷输入窗口被系统销毁时的取消语义为已知边界；MVP 固定 `full` 权限的公开合并前维护者审阅要求继续有效。
