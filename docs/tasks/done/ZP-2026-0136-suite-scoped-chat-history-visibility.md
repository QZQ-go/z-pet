ID: ZP-2026-0136
Kind: bug
Priority: P1
Title: 聊天会话列表与搜索按套组隔离
Owner: qzq
Created: 2026-10-23
Updated: 2026-10-23
Scope: chat
Source: user-report
Parent: ZP-2026-0018
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/ai/chat-persistence-boundary.done.md

# 聊天会话列表与搜索按套组隔离

## 当前交接摘要

已完成：用户报告切换桌宠（流萤 → 甘雨）后仍能看到其他套组的聊天记录。排查确认产品与架构文档只保证了“异套组历史不能成为新轮次的模型上下文”和助理只读历史视图的套组过滤，而 UI 会话列表 / 消息搜索此前有意保持跨套组可见（`chat_list_sessions`、`chat_search_messages` 无 suite 过滤，`setCompanionIdentity` 不刷新侧栏）。维护者裁决采用“完全按套组过滤”：会话列表与搜索只显示当前套组的会话，无 suiteId 的遗留会话保持可见，发送边界守卫不变。已实现 store 契约（`ListSessionsInput.suiteId` / `SearchMessagesInput.suiteId`）、SQLite 谓词、memory store / browser adapter 同步过滤、聊天窗口摘要加载过滤、套组切换时的侧栏内存过滤 + flush 后合并新套组持久化会话、搜索控制器 `getSuiteId` 接线。

剩余：无。

## 背景

- 用户在甘雨桌宠下能看到流萤的聊天会话标题与完整记录；与“AI 桌宠聊天应默认发生在当前激活桌宠套组的上下文里”的产品心智冲突。
- 代码注释 `A historical session remains browseable after a suite switch` 表明跨套组浏览是当时的实现折中，无产品文档背书；ZP-2026-0115 做助理历史视图时已注意到“UI 列表与搜索跨套组”但未改 UI。
- 本机日库实测：7 个会话全部带 suite_id（两个套组），无遗留无主会话。

## 实现

- `src/chat/conversation-store.ts`：`ListSessionsInput` / `SearchMessagesInput` 增加可选 `suiteId`。
- `src/chat/conversation-memory-store.ts`：列表与搜索按“当前套组或无 suiteId”过滤；不传 suiteId 不过滤。
- `src-tauri/src/commands/chat_database.rs` + `sessions.rs` + `messages.rs`：`ChatListSessionsInput` / `ChatSearchMessagesInput` 增加 `suite_id`，SQL 谓词 `(?n IS NULL OR s.suite_id = ?n OR s.suite_id IS NULL)`；诊断 payload 记录 `hasSuiteFilter` 布尔。
- `src/chat/pet-chat-app.ts`：`loadSessionSummaries` 传当前 suiteId；`setCompanionIdentity` 套组切换时内存过滤侧栏（保留无主会话）、flush 后 `mergeMissingSuiteSessionsFromStore` 合并新套组持久化会话（不走全量 hydrate，`hasLocalConversationChanges` 粘性会跳过替换）；`ensureCurrentSuiteSession` 注释更新为发送边界守卫。
- `src/chat/pet-chat-session-search.ts`：新增 `getSuiteId` 选项并传入搜索请求。

## 验收标准

- [x] 甘雨套组下侧栏与搜索不出现流萤的会话；切回流萤各自恢复。
- [x] 无 suiteId 遗留会话在任何套组下仍可见；空会话与发送边界行为不变（异套组会话仍不可发送）。
- [x] 聊天窗口打开期间切换套组：旧套组行即时消失，新套组持久化会话在 flush 后进入侧栏；被中断会话的草稿在切回后保留。
- [x] 维护者日常安装版实机验收（2026-10-23 用户确认切宠后隔离生效）。

## 验证

- `npm test`：365 文件 / 4858 通过 / 1 跳过（2026-10-23）。
- `npm run build`（tsc + vite）通过。
- `cargo test --lib chat_database`：53 通过；改动文件 rustfmt 干净（存量漂移未混入）。
- 新增测试：契约层套组过滤（memory / browser adapter / tauri driver）、`pet-chat-session-search` 套组范围、`pet-chat-persistence-boundary` 侧栏隔离与切换合并、Rust `session_listing_and_message_search_scope_to_the_requested_suite`。
- 更新测试：`pet-chat-app` 三个原编码“跨套组可浏览”的用例改为隔离语义（切套组后侧栏仅剩新会话；中断会话切回原套组后可点击且草稿保留；异套组会话水合后不出现在侧栏）。

## 长期结论回填

- [chat-persistence-boundary](../../architecture/ai/chat-persistence-boundary.done.md) 并发与套组一节补充 UI 列表 / 搜索的套组隔离与切换合并路径。
- [AI桌宠聊天产品说明](../../product/AI桌宠聊天产品说明.md) 用户能力补充按套组隔离的会话列表与搜索。

## 收尾记录

2026-10-23：实现与自动化验证完成后，维护者在日常使用中确认切宠后会话列表隔离生效，任务收尾。提交位于 dev 分支（fix(chat): scope session list and search to the current suite）。
