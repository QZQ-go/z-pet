# OpenBitFun 工作流程 UI 调研

日期：2026-09-19。用户使用过 OpenBitFun，认可其工作过程体验，要求据此改进 z-pet 聊天中的命令与工具 UI。

## 来源与方法

检查 [GCWing/OpenBitFun](https://github.com/GCWing/OpenBitFun) 官方公开源码；固定 main 为 `bcd6215ecb5ed1b88cdd9bdec0582e901cd68827`（2026-09-19 04:36:53 UTC），通过 GitHub API 与只读临时 checkout 交叉核对。下述结论来自实现阅读，未声称运行该版本的完整上游应用。

## 实现事实

| 观察 | 源码证据 | 对 z-pet 的启发 |
| --- | --- | --- |
| 一轮内容保留记录顺序，新 item 追加，更新不重新排队 | [ModelRoundItem.tsx](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/components/modern/ModelRoundItem.tsx#L438)、[FlowChatStore.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/store/FlowChatStore.ts#L6299) | 工具不能作为消息列表尾部的全局“当前任务”；必须归属于具体请求，最终回复位于工作过程之后 |
| ACP 模式下，工具后的文本关闭旧 segment 并建立新段 | [TextChunkModule.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/services/flow-chat-manager/TextChunkModule.ts#L23) | 文本 / 工具交错需要显式内容边界，不能通过 CSS 重排模拟完整事件流 |
| 命令运行预览最多 4 行，手动展开最多 15 行；完成自动收起；自动展开至少保留 1 秒，避免闪烁；用户手动选择优先 | [ExecProcessToolCardView.tsx](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/tool-cards/ExecProcessToolCardView.tsx#L18)、[状态转换](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/tool-cards/ExecProcessToolCardView.tsx#L134) | 活跃步骤可见，完成后让回复回到阅读中心；轮询不覆盖用户手动展开 / 折叠 |
| 命令模型区分命令、工作目录、输出、退出码与耗时；取消、拒绝、错误有明确状态 | [ExecProcessCardModel](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/tool-cards/ExecProcessToolCardView.tsx#L23) | 行内显示具体命令，cwd 不冒充命令摘要；停止后不能仍显示“执行中”；日志入口属于对应命令 |
| 用户向上阅读时暂停自动跟随，显式滚到底可以恢复 | [useAutoScroll.ts](https://github.com/GCWing/OpenBitFun/blob/bcd6215ecb5ed1b88cdd9bdec0582e901cd68827/src/web-ui/src/flow_chat/hooks/useAutoScroll.ts#L1) | 数据更新、审批到来不能强行打断历史阅读 |

## z-pet 原有问题与落地

原实现把 `assistantActivityHtml` 插在全部消息及 typing 之后，只追踪一个 `visibleTaskId`。由此造成工作面板位于回答下方、下一轮普通聊天清空之前的工作，以及重开对话无法确定旧任务归属。命令摘要用 cwd 的末级目录名，使不同命令看起来相同；命令输出文件和交付成果混排。轮询强制滚到底，原生 `details` 的默认与手动展开状态未区分。

本轮采用“用户请求 → 有序工作步骤 / 审批 → 成果 → 回复”的对话轮次投影。新增任务保存 conversationId / messageId；聊天按可见消息链定位，重生成按回复建立时间选取对应任务尝试。工作记录按原生数组顺序展示，活动任务 / 步骤展开，完成收起，手动选择优先，失败明确展示。命令显示首行摘要、展开后保留完整命令 / cwd / 退出码 / 输出入口。正文和工作更新均尊重历史阅读位置。

本次只借鉴交互逻辑，不复制 React、IDE 面板或 OpenBitFun 视觉品牌。z-pet 仍使用现有 shared token、原生 details 和生产聊天 renderer。原生保留最近 100 个任务；无轮次字段的既有历史不猜测关联，继续从空间回看；旧任务只有在当前窗口收到精确的 requestId 派发关联时才可临时定位，不能按标题或当前会话猜测。

当前原生任务快照没有逐行 stdout / stderr 流，因此本次展示命令与真实状态、退出码和已有输出文件，不伪造实时终端输出。也未把已有聚合 assistant 文本协议升级成 OpenBitFun 的完整 text/tool/text item 流；本轮按完整工作过程置于回复之前组织。流式终端与细粒度文本分段属于后续独立的数据契约能力。

实现与验证见 [ZP-2026-0053](../../tasks/done/ZP-2026-0053-chat-work-timeline.md)。
