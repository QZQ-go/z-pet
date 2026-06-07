# Chat Database Command Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-06-06
> 状态：done
> 关联 issue：`docs/issue/closed/2026-06-02-large-source-file-decomposition.md`
> 长期事实源：`docs/development/done/chat-database-foundation.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/codebase-organization.done.md`
> 目标代码：`src-tauri/src/commands/chat_database.rs`、`src-tauri/src/commands/chat_database/`

## 完成记录

2026-06-07 已完成当前路线的保守结构拆分：

- `chat_database.rs` 已收窄为 Tauri command facade、命令失败诊断 wrapper、renderer-facing command 输入 / 输出结构和子模块注册入口。
- schema / migration / meta 已进入 `schema.rs`，database path / app data root / open connection / 初始化已进入 `connection.rs`。
- session、message/search/diagnostics、action event、attachment DB 与 attachment file storage 分别进入 `sessions.rs`、`messages.rs`、`action_events.rs`、`attachments.rs`。
- shared sanitizer / pagination / path safety / metadata 清洗进入 `sanitize.rs`，SQLite row mapper 进入 `rows.rs`。
- 原内联测试已迁入 `tests.rs`，保留 `cargo test commands::chat_database` 覆盖。

本路线未改变 Tauri command 名称、参数、返回 JSON shape、SQLite schema version、migration SQL、attachment storage ref、路径安全策略或数据库行为语义。

## 背景

`src-tauri/src/commands/chat_database.rs` 当前约 4012 行，其中生产实现约 2688 行、内联测试约 1324 行。它是聊天 SQLite 持久化的 Tauri native command 边界，同时承担了 schema、migration、CRUD、附件文件、sanitizer、row mapper、搜索和诊断汇总。

这个文件属于已记录的大文件技术债。随着聊天历史、附件、标题生成、失败诊断和 action event 都已经落地，继续把所有数据库实现放在一个 command 文件中，会让后续任何聊天持久化改动都牵连过多上下文。

当前任务恢复原 deferred Track B，但只做保守结构拆分：Tauri command 名称、参数、返回结构、SQLite schema 和行为语义都保持不变。

## 目标

- 把 `chat_database.rs` 收窄为 Tauri command facade 和 module registration 入口。
- 将 schema / migration、session repository、message repository、action event repository、attachment storage、sanitizer / mapper 分层到 `src-tauri/src/commands/chat_database/` 子模块。
- 保持现有 `cargo test commands::chat_database` 覆盖能继续运行。
- 降低新增聊天持久化、附件存储、搜索或诊断能力时的局部修改成本。

## 非目标

- 不改变 SQLite schema version、migration 内容或表结构。
- 不新增 FTS、message blocks、memory summary、attachment metadata schema 或诊断 UI。
- 不改变 Tauri command 名称、参数、返回 JSON shape 或错误字符串语义。
- 不改变 attachment storage ref 格式、路径安全校验、data URL 限制或删除策略。
- 不改变 active session、session search、pagination、message metadata sanitizer 和 failure diagnostics 语义。
- 不把 native database 实现替换成外部服务或新的数据库抽象框架。

## 目标模块形态

建议形成下面的局部模块，而不是一次性引入通用 data layer：

```text
src-tauri/src/commands/chat_database.rs
src-tauri/src/commands/chat_database/
  mod.rs
  schema.rs
  connection.rs
  sessions.rs
  messages.rs
  action_events.rs
  attachments.rs
  sanitize.rs
  rows.rs
  tests.rs
```

说明：

- `chat_database.rs` 或 `chat_database/mod.rs` 保留 `#[tauri::command]` 表面。
- `schema.rs` 承接 schema version、DDL、migration 和 meta version 读写。
- `connection.rs` 承接 app data path、database open、command error classification。
- `sessions.rs` 承接 session CRUD、active session 和 title update。
- `messages.rs` 承接 message append/update/current branch/search/diagnostics。
- `action_events.rs` 承接 pet suggestion event append/list。
- `attachments.rs` 承接 attachment metadata、data URL decode、storage ref、path safety 和 file delete。
- `sanitize.rs` 与 `rows.rs` 承接共享 sanitizer、pagination、mapper。
- 测试可以先留在原文件或集中 `tests.rs`，等生产拆分稳定后再按 repository 迁移。

## 建议波次

### Wave 0：Module Skeleton 与 Facade 稳定

目标：

- 新建 `src-tauri/src/commands/chat_database/` 模块目录。
- 只移动无行为风险的常量、共享类型或 mapper helper。
- 保持 `tauri::generate_handler!` 调用和 command 可见性稳定。

验收：

```text
cd src-tauri && cargo test commands::chat_database
cd src-tauri && cargo check
```

### Wave 1：Schema / Connection / Migration

优先拆出：

- database path / app data root；
- open connection；
- schema version read / write；
- migration runner；
- chat meta get / set / delete。

边界：

- 不改变 schema version。
- 不改 DDL 和 migration SQL。
- 不改变 newer schema rejection 语义。

### Wave 2：Session Repository

优先拆出：

- list / get / create / rename / update title / delete session；
- active session get / set；
- session title source sanitize / inference；
- unique session id helper。

边界：

- 不改变 title source 条件更新、generated title metadata 或 delete cascade 行为。
- 不改变 `ChatSessionSummary` / `ChatSession` 返回 shape。

### Wave 3：Message Repository 与 Search

优先拆出：

- append message；
- update message content；
- set current message；
- list messages for session；
- get message；
- parent / cross-session validation；
- search messages；
- AI failure diagnostics。

边界：

- 不改变 branch parent 规则、includeInAiHistory、metadata sanitizer、LIKE search escaping 或 diagnostics low-sensitivity policy。

### Wave 4：Action Event Repository

优先拆出：

- append action event；
- list action events；
- get action event；
- event kind / status sanitize。

边界：

- 不把 action events 扩展成通用 tool-call log。
- 不改变 existing pet suggestion event summary 字段。

### Wave 5：Attachment Storage 与 Path Safety

优先拆出：

- attachment metadata sanitizer；
- data URL media validation / decode；
- storage ref create / sanitize / prefix stripping；
- read / write path resolve；
- path-inside-root 和 symlink 拒绝；
- delete session attachment files。

边界：

- 不改变 `chat-attachments://` 或现有 storage ref 格式。
- 不扩大可写路径、文件类型、文件大小或 data URL 接收范围。
- 不返回绝对路径给 renderer-facing command。

### Wave 6：测试迁移

目标：

- 如果生产模块已经稳定，把测试按 schema、sessions、messages、attachments、action events 拆分。
- 保留一组 command facade smoke，证明 Tauri command 表面没有变化。

边界：

- 不删除覆盖。
- 不把测试迁移和 schema 行为变化混在同一提交。

## 验证

每个波次至少运行：

```text
cd src-tauri && cargo test commands::chat_database
cd src-tauri && cargo check
```

涉及前端 runner contract 时额外运行：

```text
npx vitest run src/chat/conversation-tauri-sqlite-store.test.ts src/chat/conversation-store.contract.test.ts src/chat/pet-chat-bootstrap.test.ts
npm run build
```

整条路线完成后运行：

```text
npm test
npm run build
cd src-tauri && cargo check
```

## 完成标准

- Tauri command facade 可以用一段话说明为“解析 command 参数、打开数据库、调用 repository / storage helper 并返回现有 JSON contract”。
- schema、repository、attachment storage 和 sanitizer 不再混在同一源码文件。
- 后续新增聊天数据库能力时有明确模块落点。
- 如果长期代码地图发生变化，回填 `docs/architecture/codebase-organization.done.md` 和聊天数据库相关长期文档。
