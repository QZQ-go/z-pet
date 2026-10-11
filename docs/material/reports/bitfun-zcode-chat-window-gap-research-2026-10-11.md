# BitFun / ZCode AI 聊天窗口对标与 z-pet 缺口调查

日期：2026-10-11

状态：调查材料，不构成已批准的产品或架构决策。

## 调查范围与来源

这里的 BitFun 指当前开源的 [GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun)，而不是历史闭源发行名称。ZCode 以官方 [zai-org/ZCode](https://github.com/zai-org/ZCode) 为主，必要时用公开的协议适配实现核对事件语义。调查重点是聊天窗口中用户能看到、能控制、能恢复的能力，不评价模型质量或 provider 价格。

本次固定的外部版本线索：

- OpenBitFun `main` 当前远端 HEAD：`0f1f1708a7eaf1974708578655d93525a38b74a6`；公开稳定发行页显示 `OpenBitFun 1.0.3`，并列出会话页、滚动文本、前台发送状态、线程目标、远程回退、后台资源和活动回执等聊天相关变更。[官方仓库](https://github.com/GCWing/OpenBitFun)、[1.0.3 release](https://github.com/GCWing/OpenBitFun/releases)
- ZCode `main` 当前远端 HEAD：`aac4755666d09fdcd70272fcf063c077a639015f6`；官方 README 标明同一套 Agent / 会话同时提供 Desktop、Web 和 CLI/TUI 入口，README 记录的发行版本为 v3.14.3。[官方仓库](https://github.com/zai-org/ZCode)
- z-pet 对照当前工作树；没有把未提交的运维文件改动纳入判断。

上游 checkout / 完整桌面应用启动因 GitHub 直连超时未能完成；当前版本号和功能点以 GitHub 官方仓库 / release 页面、远端 HEAD 和可读取的公开源码页面交叉核对，没有声称完成运行态 UX 可用性测试。ZCode 的 v3.14.3 是 README 标注版本，不等同于 2026-10-11 当天最新发行号。社区适配器协议只用于理解公开事件模型，不作为官方客户端视觉证据。

## 当前 z-pet 已经具备什么

以下不是待办，而是本次判断缺口时明确排除的“已有能力”：

- 会话侧栏、新建、重命名、删除、按标题 / 预览 / 消息搜索和 SQLite 持久化。
- 每个会话独立保存连接与模型；composer 可按连接分组搜索并切换模型。
- 多行输入、Enter 发送、Shift+Enter 换行、停止回复、错误重试和普通回复重新生成。
- 图片附件的预览、保存、历史回显、编辑时沿用和视觉模型能力检查。
- 用户消息编辑后替换当前消息及后续内容；显式从消息创建独立会话分支。
- 文件 / 目录 / 网页搜索 / shell 助理任务的审批、停止、结果入口和按消息归属的工作时间线。
- 桌宠 thinking / emotion / action 建议与聊天生命周期的事件桥接。

这些实现可分别在 [聊天窗口规范](../../design/chat-window-ui-design.md#会话栏)、[消息区](../../design/chat-window-ui-design.md#消息区)、[工作过程时间线](../../design/chat-window-ui-design.md#工作过程时间线)、`src/chat/pet-chat-app.ts`、`src/chat/pet-chat-assistant-controller.ts` 和 `src/chat/pet-chat-persistence-controller.ts` 核对。此前 OpenBitFun 编辑回退 / 显式分支调查和工作时间线调查的已实施结论也保留在 [消息编辑调查](./openbitfun-chat-edit-rollback-research-2026-09-19.md) 与 [工作流程调查](./openbitfun-work-timeline-research-2026-09-19.md)。

## 对标观察

| 观察面 | BitFun / ZCode 的可验证事实 | z-pet 当前边界 | 判断 |
| --- | --- | --- | --- |
| 有序工作过程 | OpenBitFun FlowChat 按轮保留追加顺序，文本、命令 / 工具和结果有显式 segment；命令卡区分命令、cwd、输出、退出码、耗时和取消状态。既有源码调查还记录了“文本 / 工具 / 文本”不能靠 CSS 重排模拟。[工作流程调查](./openbitfun-work-timeline-research-2026-09-19.md) | 原生 `AiChatEvent` 只有 `chat-text-delta`、执行起止、终态和桌宠动作建议；助理任务 UI 是按轮聚合的工作卡。设计文档明确写着“完整事件分段与逐行终端输出尚未接入”。 | **P0**：这是最直接影响信任、排障和长任务可读性的缺口。 |
| 后台任务与恢复 | OpenBitFun 1.0.x 持续补强远程控制、前台发送状态、后台资源、活动回执和目标控制；ZCode 的 Agent runtime 有 foreground / background 子代理、任务状态、完成产物和取消路径，公开源码可见 background 生命周期与 watchdog。[OpenBitFun release](https://github.com/GCWing/OpenBitFun/releases)、[ZCode subagent runner](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/packages/core/src/subagent/runner.ts) | 当前聊天窗口用 `thinkingSessionId` 表示活动回复，输入、附件、编辑、切换会话等入口在回复期间被禁用；`PetChatReplyController` 的运行由窗口内 `AbortController` 管理，没有 session subscribe / reconnect / background inbox。助理任务快照可保留，但普通模型回合不能离开当前窗口继续。 | **P0**：没有后台任务和恢复，长工作不能“关窗后继续、回来再看”，也不能安全地在忙碌会话中追加指令。 |
| 编辑、回退、分支 | OpenBitFun 把编辑回退和显式 fork 作为两个不同动作：编辑改变当前有效路线，fork 产生新 session；回退前检查空闲、队列和目标轮次。[消息编辑调查](./openbitfun-chat-edit-rollback-research-2026-09-19.md) | z-pet 已实现同样的产品语义，且保留图片附件和桌宠会话模型。 | 已达到基线，不是当前优先缺口。 |
| 长会话上下文 | ZCode 的会话是可恢复的持久 session；OpenBitFun 的发布记录包含上下文压缩取消、完整工具上下文 fork 和会话活动回执等维护项。 | z-pet 在发送边界做固定 `40` 条 / `24,000` 字符的自动投影并丢弃旧消息到一次性摘要；聊天 UI 没有上下文占用、即将压缩、已压缩或“查看本轮实际上下文”的可见反馈，也没有用户可控的 compact / summarize。 | **P1**：短对话无感，长对话会出现“历史还看得到，但模型没有看到”的落差。 |
| 任务目标与计划 | OpenBitFun 1.0.3 把 thread goal 放进 composer workspace strip，并提供 Standard / Ultimate 等不同 harness；这让用户可看到任务完成条件和当前工作模式。[官方 README](https://github.com/GCWing/OpenBitFun)、[release notes](https://github.com/GCWing/OpenBitFun/releases) | z-pet 有陪伴 / 助理权限和工具审批，但没有会话级目标、计划状态、完成条件或明确的“继续 / 等待输入 / 已完成”控制。 | **P1**：进入工作型 Agent 后会明显影响可控性；不应直接照搬复杂 harness。 |
| 工具审批与细节 | ZCode 事件协议生态展示 `tool.updated`、permission request、后台 Agent / Bash 的状态、输出尾部和取消；OpenBitFun 的工具卡强调参数、结果和可检查的状态。[公开协议说明](https://github.com/william0wang/zcode-acp/blob/main/docs/PROTOCOL.md) | z-pet 已有审批、工作目录、退出码、输出文件和停止按钮，但没有逐个工具调用的输入 / 输出事件，也不能在文本之间准确显示“模型先说了什么、调用了什么、结果回来后又说了什么”。 | 与第一项合并为 **P0** 的事件契约；UI 不是先行问题。 |
| 输入与资料 | OpenBitFun 最近版本持续修复图片编辑保留、会话图片点击预览和 composer inline reference；ZCode 的 Web / 移动入口支持图片、文档、代码片段等会话资料，并以工作区 / 项目作为上下文边界。[OpenBitFun release](https://github.com/GCWing/OpenBitFun/releases)、[ZCode mobile capability summary](https://github.com/AlfredChaos/zcode-mobile/blob/main/README.en.md) | z-pet 聊天消息只持久化图片附件；文本文件和目录走助理选择器并触发工作任务，不能作为普通消息的可见引用 / 预览；当前 composer 没有文件拖放和剪贴板文本转附件路径。 | **P1**：在工作模式中会限制“把资料交给模型”的自然度；陪伴模式可暂缓。 |
| 草稿保留 | 这项对比以 z-pet 自己已写下的草稿保留规范为准，不声称从 BitFun / ZCode 运行态验证了每种切换路径。 | `src/chat/pet-chat-app.ts` 的 `activateSession()` 在切换会话时直接清空 `draftText`、`attachmentDrafts` 和附件提示；这与产品 / 设计文档要求“切换保留草稿与附件”不一致。 | **P1**：这是当前就能从代码确认的日常数据丢失风险，优先级高于收藏、远程和语音。 |
| 会话组织 | OpenBitFun 有 workspace session tabs、按工作区归属会话、活动回执、任务标记和远程会话页；ZCode 将会话绑定 project / workspace，并可从 Desktop、Web、CLI 继续。[OpenBitFun release](https://github.com/GCWing/OpenBitFun/releases)、[ZCode README](https://github.com/zai-org/ZCode) | z-pet 有搜索、标题和分支，但会话基本是单层最近列表；没有收藏 / 固定、按桌宠 / 工作区过滤、标签页或任务收件箱。 | **P2**：会话数量变多后才显著；先做事件和恢复。 |
| 用量与结果回执 | OpenBitFun release notes 提到 usage settings、活动回执和前台发送状态；ZCode 子代理记录 duration、tool use count、tokens 和完成产物。[OpenBitFun release](https://github.com/GCWing/OpenBitFun/releases)、[ZCode subagent runner](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/packages/core/src/subagent/runner.ts) | z-pet 有脱敏诊断 trace，但普通聊天消息没有输入 / 输出 token、耗时、重试次数、模型实际选择或本轮产物摘要。 | **P2**：对排障和成本意识有价值；不应泄露 provider 原始响应。 |
| 跨设备 / 远程 | BitFun 把同一任务投影到桌面、移动和浏览器；ZCode 官方发行同时覆盖 Desktop、Web、CLI/TUI，并通过 server / WebSocket 继续会话。[OpenBitFun README](https://github.com/GCWing/OpenBitFun)、[ZCode README](https://github.com/zai-org/ZCode) | z-pet 是本机 Tauri 桌宠聊天，没有 Relay、远端客户端或会话事件订阅。 | **P3 / 战略项**：除非产品目标转向远程控制，不应作为当前聊天窗口门槛。 |

## 关键缺口排序

### P0：把聊天事件从“文本流 + 聚合任务”升级为可恢复的轮次事件流

建议新增 provider-neutral 的事件类型和持久化模型，至少能表达：`turn.started`、文本 segment、tool call started / input、permission requested / decided、tool result / stdout tail、artifact produced、turn completed / failed / cancelled。每个事件带 `conversationId`、`messageId`、`turnId`、顺序号和状态，UI 按原始顺序渲染折叠卡；不能把工具卡放到整段回复末尾再靠布局补救。

第一阶段不需要暴露模型思维链，也不需要把所有原始日志放进普通聊天。只要让用户看到“正在做什么、是否等待批准、做完了吗、结果在哪里、失败能否重试”，并让窗口重挂载后可以从最后顺序号恢复即可。

### P0：后台任务、队列与恢复

在事件流之上增加 session-owned task supervisor：窗口关闭或切换后任务继续；重新打开先订阅快照和增量事件；composer 在任务运行时允许加入 follow-up（排队、steer 或明确拒绝三者择一）；活动任务有收件箱入口；停止必须按 turn / task 精确取消。普通陪伴聊天可以继续保持单回合阻塞，但工作模式不能永远绑定当前 WebView 生命周期。

### P1：可见的上下文生命周期

保留现有自动预算作为保护，但增加轻量 context meter、压缩前提示、已压缩摘要标记和“仅从当前轮继续”的明确语义。后续再决定是否允许用户手动 compact；不要把固定字符截断直接解释成完整记忆能力。

### P1：普通消息的一等资料引用

把文本 / 代码 / 文档附件与助理工作区选择分开：消息中显示文件名、大小、来源和可移除状态，模型收到的是受限内容或明确引用；工具仍按现有审批边界读取目录。先做文本和代码片段，再做文档解析与产物预览。

### P1：切换会话不丢草稿

为每个会话保存独立 composer draft（文本、图片附件草稿和附件错误状态），切换、搜索定位、窗口重挂载和模型切换都只切换草稿，不清空它。持久化可以先保留在窗口内存，后续再决定是否写入本机草稿表；发送成功后才清空对应会话草稿。现有产品与设计规范已经要求这一语义，因此适合先做窄范围回归修复。

### P1：目标与工作模式

在 composer 提供低噪音的会话目标和模式状态：陪伴、工作；工作模式可显示当前目标、待审批、运行中、等待输入、完成 / 失败。它比复制完整 harness 更符合桌宠聊天定位。

### P2：会话治理与回执

增加固定 / 收藏、按桌宠 / 工作区筛选、任务标记和可选的会话标签；在消息或轮次详情中显示模型、耗时、token / 费用（若 provider 提供）和产物清单。保留现有脱敏诊断边界，不把原始 provider payload 放进聊天。

### P3：远程与语音

远程会话、移动控制、语音输入 / 持久语音历史属于产品方向扩展。它们可以借鉴 ZCode / BitFun 的 session projection，但目前不应挤占聊天核心事件契约和恢复能力的优先级。

## 不建议当前照搬的部分

- OpenBitFun 的完整 Rust Agent workspace、编辑器和多 harness；z-pet 仍应保持 companion chat 的低噪音窗口。
- ZCode 的账号、订阅、远端 server 和多端 Relay；当前 z-pet 的本机凭据和 Tauri 边界更适合先完善本地可靠性。
- 模型思维链全文展示；应展示可审计的工具与状态摘要，而不是未经筛选的内部推理。
- 把文件、终端、MCP 和桌宠动作都放进普通陪伴模式；现有 Tool Broker / 权限边界应继续保留。

## 结论

z-pet 现在缺的不是“再加几个聊天按钮”。基础聊天 UX 已经达到可用基线，最关键的两项是：

1. **可持久、可按顺序回放的 Agent 事件流**，让文本、工具、审批和结果在同一轮里真实对应；
2. **独立于窗口生命周期的后台任务与恢复**，让长任务可以继续、回来能接上、停止和失败有确定归属。

上下文可见性、普通资料引用和会话目标是紧随其后的 P1；收藏、用量回执、远程和语音属于后续阶段。

本报告只沉淀对标事实与缺口优先级，不改变当前代码和既有产品决策。下一步若进入实施，应先单独建立 P0 事件契约与恢复验收任务，再决定是否引入 sidecar / Agent supervisor。
