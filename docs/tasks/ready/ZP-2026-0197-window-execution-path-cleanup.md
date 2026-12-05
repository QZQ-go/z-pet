ID: ZP-2026-0197
Kind: maintenance
Title: 清理桌面不再到达的窗口执行路径代码
Created: 2026-12-05
Updated: 2026-12-05
Scope: chat
Related: ZP-2026-0195.7, ZP-2026-0151, ZP-2026-0186, ZP-2026-0194

# 清理桌面不再到达的窗口执行路径代码

## 目标

ZP-2026-0195.7 把 macOS 与 Windows 的聊天切到宿主轮次，并删除了 WebView 写消息历史的 IPC、Web Locks、快捷输入写入后的变更通知与两个入口的默认窗口 responder。仓库里仍留有一批只在「窗口内执行模型轮次」时才会到达的代码。它们现在只被浏览器演示、注入 responder 的测试或彼此调用，增加阅读与改动成本，也让「桌面只有一个执行路径」的事实需要靠约定维持。本任务移除这批死代码，让类型系统表达「桌面不构造窗口 responder」。

## 当前事实与入口

- 调用者逐项核对见[窗口写历史路径的退役](../../architecture/ai/chat-persistence-boundary.done.md#窗口写历史路径的退役)。
- `src/chat/companion-turn-coordinator.ts` 与 `src/bootstrap/quick-input-view.ts` 的 coordinator 分支：只在注入 `createResponder` 时创建；`pet-quick-input` 是桌面窗口，桌面上始终有宿主 client，因此这条分支只剩测试在用。
- `src/chat/pet-chat-persistence-controller.ts` 的消息写入（append、update、replace-tail、fork）与 `pet-chat-reply-controller.ts` 的窗口流回复：完整聊天的 `!hostedChat` 分支（`startReplyForSession`、`respond`、`createResponder`）在桌面上不再可达。
- `src/chat/pet-chat-ai-responder.ts` 的 `createDefaultPetChatAiResponder`：桌面不再调用，`hosted-chat.ts` 仍从同一模块取 `prepareHostedChatTurn`。
- `src/chat/pet-chat-app.ts` 的 `onTurnSettled` / `notifyCollapsedTurn`（ZP-2026-0194 窗口路径收起后的完成通知）与 `getNavigatorLocks` 之外残留的窗口执行钩子。
- `src/chat/conversation-tauri-sqlite-store.ts` 为满足 `ConversationStore` 形状保留的四个拒绝方法。
- 原生 `append_chat_message` / `update_chat_message_content` 非事务包装若只剩测试调用，一并收口。
- `src/chat/pet-chat-persistence-controller.ts` 的 `appendUserMessage`：首次 `flush` 在丢弃失败写入的 `try/catch` 之外。同一会话此前的写入失败过之后，普通重发在同一处再次抛出，只能经失败提示的「重试保存」恢复。这是 ZP-2026-0195.7 让测试先等历史读取完成时确认的既有行为，用例 `retries session creation after a recoverable persistence failure` 现按「重试保存」路径验证；是否让普通重发也能自愈在此一并决定。

## 范围与验收

- [ ] 盘点上述入口的真实调用者，区分「浏览器演示 / 测试仍需要」与「无人调用」，先列清单再删除；删除时同步删除只验证被删行为的测试。
- [ ] 把 `ConversationStore` 拆成桌面可用的会话元数据 / 只读合同与浏览器演示、测试用的完整合同，去掉拒绝方法；类型上保证 Tauri store 不暴露消息写入。
- [ ] `mountPetChatApp` 与 `mountQuickInputView` 在没有注入 responder 时不再保留窗口执行分支；浏览器 playground 的演示路径保持可用。
- [ ] `npm test`、`npm run build`、`npm run docs:check` 通过；macOS `npm run ops:hosted-chat-webview-e2e` 与 `npm run ops:ai-release-e2e` 不回归。

## 非目标

不改变宿主轮次的行为、存储格式或窗口间协作；不处理 `ops/` 下仍以窗口路径为前提、但已不再纳入交付门禁的历史脚本，发现时单独记录。
