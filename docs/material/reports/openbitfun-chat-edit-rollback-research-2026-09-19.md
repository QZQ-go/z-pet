# OpenBitFun 消息编辑、回退与分支会话调查

日期：2026-09-19。问题来源：z-pet 编辑消息后出现 `‹ 2/2 ›`，用户希望参照 OpenBitFun，调查能否改成编辑即回退，需要保留不同路线时显式创建会话分支。

后续决策：编辑回退与显式分支已实施；维护者又在 [ZP-2026-0055](../../tasks/done/ZP-2026-0055-chat-development-history-reset.md) 要求开发期直接清除旧历史，不再采用本文提出的归档保全建议。

## 方法与范围

- 通过 GitHub API 核对官方 [GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun) main，并读取固定提交 [`bcd6215ecb5ed1b88cdd9bdec0582e901cd68827`](https://github.com/GCWing/OpenBitFun/commit/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827)（2026-09-19 04:36:53 UTC）的源码。
- z-pet 对照版本为 `8e93aa94`，包含已完成的按轮次工作时间线。
- 本报告为源码调查，未启动完整 OpenBitFun 应用验证。没有以单个项目推断“多数应用都已采用”同一方案，也没有核实旧实现最初参考 Open WebUI 的历史动机。
- 调查阶段没有修改运行时代码或本机聊天数据库；随后用户确认实施，交付与验收记录见 [ZP-2026-0054](../../tasks/done/ZP-2026-0054-chat-edit-rollback-and-fork.md)。以下 z-pet 现状指调查时基线 `8e93aa94`，当前实现以任务和长期架构文档为准。

## OpenBitFun 的实际语义

| 能力 | 源码事实 | 固定版本证据 |
| --- | --- | --- |
| 编辑并重跑 | 找到目标轮次，取得会话修改锁，先执行回退，再在同一会话发送修改后的内容；空文本拒绝，未改变的文本直接返回 | [UserMessageEditService.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/services/UserMessageEditService.ts#L56) |
| 回退边界 | 回到目标用户消息发送前；目标轮次及后续不再属于当前有效历史。修改前要求会话空闲、待发队列为空，并检查目标轮次身份和目录版本；后端成功后重新读取权威历史 | [SessionRollbackService.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/services/SessionRollbackService.ts#L52)、[FlowChatStore.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/store/FlowChatStore.ts#L5756) |
| 用户提示 | 编辑提交前有确认，列出文件恢复、历史移除与重新执行的影响；编辑失败显示错误。没有把历史变更包装成无副作用的文字修改 | [UserMessageItem.tsx](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/components/modern/UserMessageItem.tsx#L383) |
| 原生删除 | 持久化回退阶段、恢复文件与运行时上下文后提交回退，删除后缀对话轮次、上下文快照等文件。成功编辑不会留下可选择的旧对话后缀 | [coordinator.rs](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/assembly/core/src/agentic/coordination/coordinator.rs#L8437)、[session_manager.rs](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/assembly/core/src/agentic/session/session_manager.rs#L6380) |
| 显式会话分支 | 单独的分支按钮调用 fork API，得到新 session ID，加载新会话历史并切换；不是在旧消息下增加一个可选版本 | [ForkSessionButton.tsx](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/components/modern/ForkSessionButton.tsx#L17)、[SessionModule.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/services/flow-chat-manager/SessionModule.ts#L764) |
| 分支内容与边界 | 回复操作区传当前轮 ID；默认复制至该轮（含目标轮），底层也支持目标轮之前。复制完整对话轮、工具结果、上下文与相关执行证据，来源文件快照不随分支复制；不会因 fork 自动得到独立工作区 | [回复入口](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/components/modern/ModelRoundItem.tsx#L788)、[轮次边界](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/services/services-core/src/session/lineage.rs#L38)、[session_branch.rs](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/assembly/core/src/agentic/persistence/session_branch.rs#L83) |
| 局部执行尝试 | 模型轮次仍保存 attempts，旧尝试可以通过折叠的重试历史查看；这与用户消息的 sibling 版本导航不同 | [ModelRoundItem.tsx](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/components/modern/ModelRoundItem.tsx#L694) |
| 编辑限制 | 当前入口不允许图片消息、远端会话、usage report、steering 消息等直接编辑；只接受桌面输入产生的对应消息 | [编辑资格检查](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/services/UserMessageEditService.ts#L36) |

“编辑回退”与“显式分支”是两种独立操作。编辑后的当前会话保持单一推进路线，但仍保留执行尝试与相关证据。回退成功后重发仍可能失败；前端重发失败没有恢复旧尾部的逻辑，所以这两个动作不能等同为一次不可分割的模型调用。

上游另有回退阶段标记和工作区检查点，用于处理中断与故障恢复，不能当作编辑成功后可供用户恢复的旧版本备份。目标轮回退会最终提交清理；另一个 staged undo / redo 模式不能用于推断桌面编辑会自动保留历史。[阶段数据](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/assembly/core/src/agentic/session/revert.rs#L9)、[中断恢复](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/crates/assembly/core/src/agentic/coordination/coordinator.rs#L8482)。

## z-pet 调查基线为何产生版本切换

当前保存编辑时创建新用户消息，`parentId` 与原消息相同，再把它追加到 `session.messages`；原消息及其后续继续存在。截图中 `2/2` 正是同级消息计数，不是一个单独多余的展示控件。[保存编辑](../../../src/chat/pet-chat-app.ts)、[版本控件](../../../src/chat/pet-chat-message-rendering.ts)。

重新生成和失败重试也只是把 `currentMessageId` 移回旧回复的父消息，随后追加新的回复；没有删除旧回复和后续。因此仅改变编辑逻辑，或用 CSS 隐藏计数，仍会留下另一类隐式分支。[重试与重生成](../../../src/chat/pet-chat-session-actions.ts)。

当前 `getVisibleMessages()` 从选中的叶子沿 `parentId` 回溯，构成实际展示 / 请求上下文；切换版本时又沿子节点寻找末端。这是同一会话内部消息树的实现，并非简单列表。[消息投影](../../../src/chat/pet-chat-session-state.ts)、[分支切换](../../../src/chat/pet-chat-session-actions.ts)。

当前消息操作有复制、编辑、重新生成或重试，没有创建独立分支会话的入口。`ensureCurrentSuiteSession()` 的跨桌宠处理会新建空会话并继承模型选择，不复制原历史，不能当作现成的 fork 功能。[消息操作](../../../src/chat/pet-chat-message-rendering.ts)、[跨桌宠边界](../../../src/chat/pet-chat-app.ts)。

## 结构简化会影响哪些地方

| 范围 | 当前事实与影响 |
| --- | --- |
| 搜索与会话摘要 | SQLite 搜索查询会话全部消息；会话消息数统计全部节点，预览取最新时间的非空消息，均未限定当前选中路线。可能出现搜索命中隐藏版本、预览与打开内容不一致。线性化时需一起收敛。[搜索](../../../src-tauri/src/commands/chat_database/messages.rs)、[摘要](../../../src-tauri/src/commands/chat_database/sessions.rs) |
| 存储写入 | `ConversationStore` 目前只有逐条追加 / 更新与设置当前消息，没有原子尾部替换和复制会话。持久化控制器会吞掉后台队列错误，让本窗口内存继续工作；不能直接用这一机制承载“删历史后重发”。[接口](../../../src/chat/conversation-store.ts)、[队列](../../../src/chat/pet-chat-persistence-controller.ts) |
| 附件 | 编辑会创建新附件记录并共享原文件。文件按会话目录保存，删除会话直接删除该目录；若独立分支继续共享来源路径，删除原会话会破坏分支图片。跨会话复制需要独立文件生命周期。[编辑附件](../../../src/chat/pet-chat-app.ts)、[文件存储与删除](../../../src-tauri/src/commands/chat_database/attachments.rs) |
| 工作过程 | native task 已保存 conversationId / messageId，UI 按消息身份与回复时间选择尝试。编辑若复用旧 ID，会让旧命令看起来属于修改后的文字；分支复制也不能把来源工作当成新会话执行过的命令。[任务关联](../../../src/chat/pet-chat-assistant-controller.ts) |
| 关联记录 | 删除消息会级联删除附件 metadata，动作事件的 message_id 会置空；native 工作任务独立存储，没有同一数据库外键。历史删除、文件清理与工作审计必须分别定义。[数据库 schema](../../../src-tauri/src/commands/chat_database/schema.rs) |
| 请求上下文 | Pi 每次从本次 request.messages 构造 Agent 初始消息；因此线性化后的有效消息列表可以成为后续模型上下文。仍需验证取消与迟到回调，不能仅删 UI DOM。[Agent 初始化](../../../ops/pi/agent.mjs) |
| 历史兼容 | SQLite 与旧 localStorage 导入都保存树关系。需要覆盖旧分支迁移和 fallback adapter，不能只修改当前窗口内存。[持久化架构](../../architecture/ai/ai-chat-runtime-events.done.md#chat-history-persistence) |

## 可行性判断

可行，且与用户希望的轻量聊天窗口一致：单会话保留一条有效历史，编辑 / 重生成修改当前位置之后的内容，不同探索路线通过独立会话保留。可简化 sibling 计算、叶子指针、可见链回溯、搜索与预览一致性处理；无需照搬 OpenBitFun 的 React、完整会话编排或文件检查点系统。

这是一项贯穿消息操作、存储和旧数据兼容的改造。永久保存的内容与接口仍需有稳定消息 ID、顺序、附件归属和任务关联；简化不等于把这些关联一起去掉。归档旧路线或复制分支会增加公共前缀副本，所以不能承诺数据库总大小必然缩小。

OpenBitFun 对图片编辑的限制也不是 z-pet 必须继承的产品限制：z-pet 已有图片消息编辑能力，应在尾部替换时继续保留。对外文案应明确回退的是聊天上下文；已经执行的命令、写文件和其他外部动作不会因此自动撤销。

分步方案、迁移保全建议与回归清单见 [实施记录 ZP-2026-0054](../../tasks/done/ZP-2026-0054-chat-edit-rollback-and-fork.md)。
