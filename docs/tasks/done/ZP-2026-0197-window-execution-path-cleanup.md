ID: ZP-2026-0197
Kind: maintenance
Title: 清理桌面不再到达的窗口执行路径代码
Created: 2026-12-05
Updated: 2026-12-06
Scope: chat
Related: ZP-2026-0195.7, ZP-2026-0151, ZP-2026-0186, ZP-2026-0194

# 清理桌面不再到达的窗口执行路径代码

## 当前交接摘要

正式桌面聊天和快捷输入均通过宿主受理轮次，Tauri 会话存储仅暴露会话元数据与消息读取。桌面离线演示、浏览器聊天预览、冻结故事和内部请求入口通过回归验证。普通发送先重试当前会话的待保存操作，恢复后只提交本次草稿。

## 目标

ZP-2026-0195.7 把 macOS 与 Windows 的聊天切到宿主轮次，并删除了 WebView 写消息历史的 IPC、Web Locks、快捷输入写入后的变更通知与两个入口的默认窗口 responder。本任务清理正式聊天与快捷输入中已退役的窗口执行代码，让桌面的会话存储接口在类型上排除消息正文写入。桌面离线演示仍提供本地回复，浏览器 playground 仍可演示聊天。

## 清理前的调用者

- 快捷输入仅在注入 `createResponder` 时构造 `companion-turn-coordinator`。桌面普通发送由宿主受理，零模型时的「试试演示模式」会打开完整聊天窗口。[快捷输入入口](../../../src/bootstrap/quick-input-view.ts)
- 完整聊天的 `mountChatInstance` 在桌面使用宿主 client。`mountDemoChatInstance` 则显式传入本地 `respond`，演示消息保存在窗口内存中。清理 `startReplyForSession` 和窗口回复 controller 时须保留这条首用路径。[聊天启动入口](../../../src/chat/pet-chat-bootstrap.ts) · [聊天产品说明](../../product/AI桌宠聊天产品说明.md)
- `createDefaultPetChatAiResponder` 仍由冻结的风铃镇故事 responder 调用，按 ADR 0007 保留编译和启用态测试。`hosted-chat.ts` 的 `prepareHostedChatTurn` 也复用该模块的轮次输入与装配逻辑。[故事 responder](../../../src/story/pet-story-responder.ts) · [冻结决策](../../KB/decisions/0007-freeze-story-product-line.md) · [宿主请求装配](../../../src/chat/hosted-chat.ts)
- `pet-chat-execution-owner.ts` 的 `notifyCollapsedTurn` 经 `onTurnSettled` 转发旧窗口路径的完成通知。清理该钩子时保留宿主轮次完成后向桌宠展示回复气泡的行为。
- Tauri 会话 store 为满足 `ConversationStore` 形状保留了 append、update、replace-tail 和 fork 四个总是拒绝的写方法。原生层另有实际调用者。宿主用 `update_chat_message_content` 保存流式回复和终态，隔离的旧历史 E2E 用 `append_chat_message` 准备数据，清理时保留两处用途。[窗口写历史路径的退役](../../architecture/ai/chat-persistence-boundary.done.md#窗口写历史路径的退役) · [宿主投影写入](../../../src-tauri/src/commands/chat_database/hosted.rs) · [旧历史夹具](../../../src-tauri/src/commands/chat_database.rs)

## 普通发送遇到保存失败

2026-12-06 维护者确认，用户点击普通发送时，先自动重试一次当前会话此前失败的本地写入。桌面完整聊天在 `submitHostedChat` 中等待会话元数据保存，再向宿主提交。使用窗口存储的路径在 `appendUserMessage` 中等待该会话保存。现有用例 `retries session creation after a recoverable persistence failure` 只覆盖后者经「重试保存」手动恢复，现有 `retryFailedWrites()` 会重放所有会话的失败写入。[发送分支](../../../src/chat/pet-chat-app.ts) · [写入队列](../../../src/chat/pet-chat-persistence-controller.ts)

## 范围与验收

- [x] 盘点正式桌面、桌面离线演示、浏览器、冻结故事和测试的调用者，再删除闲置实现及其专属测试。正式桌面聊天与快捷输入的启动入口只接入宿主轮次。把 `ConversationStore` 拆成桌面会话元数据与消息读取合同，以及浏览器和测试使用的完整合同。Tauri store 的类型只暴露桌面可用操作。
- [x] 从桌面快捷输入的「试试演示模式」进入完整聊天，发送后看到「【演示回复】」和桌宠反馈。演示期间真实模型请求为零，演示消息仅存内存。留一段未发送草稿，启用首个聊天模型后自动切回正式聊天，输入框保留原草稿。浏览器开发预览的聊天演示也可用，现有入口为 `/?view=chat&demo=1`。
- [x] 经桌面完整聊天的普通发送入口验证保存恢复。会话 A 有待保存的元数据时，用户编辑草稿并点击发送，保存恢复后宿主仅受理当前草稿一次。持续失败时宿主受理和模型调用均为零，草稿与「重试保存」入口可用。让会话 B 同时有失败写入，验证在 A 发送只重试 A，B 的待保存操作留给 B 处理。
- [x] 将原窗口存储用例改为通过普通发送恢复，覆盖被拒绝的旧草稿不会随保存重试发出。实现后同步[聊天持久化边界的故障与恢复说明](../../architecture/ai/chat-persistence-boundary.done.md#故障与恢复)。
- [x] `npm test`、`npm run build`、`npm run docs:check` 通过，macOS `npm run ops:hosted-chat-webview-e2e` 与 `npm run ops:ai-release-e2e` 通过。

## 验收证据（2026-12-06）

- 现行桌面入口与冻结故事通过测试。Tauri driver 和 store 均已移除四个消息写入方法，会话元数据合同由 Tauri、浏览器适配器和内存 store 共同运行，正文写入合同由后两者运行。宿主继续更新投影正文，旧历史夹具继续使用原生造数。快捷输入的首个阶段提交为 `8d87a441`。
- macOS Apple Silicon 隔离 WebView 通过 `npm run ops:hosted-chat-webview-e2e`。从快捷输入打开离线演示，回复含「【演示回复】」并触发桌宠舞台反馈，正式 SQLite 没有演示会话或消息，回环模型请求为 0。启用首个模型后自动切到正式聊天，未发送草稿完整保留。跨窗停止、后台回复气泡、套组切换和强退后恢复均通过。
- 浏览器使用 `/?view=chat&demo=1` 验证，三档 viewport 为 1100×760、820×620、560×420，DPR 为 2。页面横向滚动宽度等于 viewport，消息区 clientWidth 与 scrollWidth 分别为 749/749、493/493、536/536。演示回复可见，焦点留在输入框，发送按钮位于可视区。截图为本机临时文件。
- [宿主发送测试](../../../src/chat/pet-chat-hosted-turns.test.ts) 通过真实 composer 触发保存失败。两个会话同时有失败写入，A 发送只重试 A。持续失败时宿主请求装配和轮次受理均为 0，保留草稿与「重试保存」。恢复后只受理编辑过的草稿一次，B 的失败仍可见。[本地发送测试](../../../src/chat/pet-chat-app.test.ts) 同时覆盖新会话保存失败和用户正文写入被拒绝，恢复后库中只有新草稿与对应回复。
- Node 24.22.3 下 `npm test` 通过 449 个文件、6406 例，1 例跳过。`npm run build` 和 `npm run docs:check` 通过。`npm run ops:ai-release-e2e` 在 macOS 隔离构建通过 16 个动作及结果报告中的 554 项检查。复跑使用同一命令和本地回环 fixture，原始报告留在被忽略的本机 E2E 输出目录。

## 非目标

不改变宿主轮次的行为、存储格式或窗口间协作；不处理 `ops/` 下仍以窗口路径为前提、但已不再纳入交付门禁的历史脚本，发现时单独记录。

原生事件转发表仍保留旧窗口完成事件的权限规则，正式前端已移除发送和监听。历史对照脚本 `ops/hosted-chat-perf/run.mjs` 和 `ops/upgrade-drill/run.mjs` 仍用旧 checkout 测量窗口路径，延续原有历史用途。
