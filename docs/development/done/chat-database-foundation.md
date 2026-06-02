# Chat Database Foundation Roadmap

> 类型：development task plan
> 创建日期：2026-05-25
> 状态：done for current scope
> 关联调研：`docs/navigation/2026-05-25-chat-app-database-storage-research.md`、`docs/navigation/2026-05-25-cherry-studio-research.md`
> 关联长期文档：`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-pet-action-intents.done.md`、`docs/product/AI桌宠聊天产品说明.md`

## 背景

`z-pet` 当前聊天窗口已经具备基础会话列表、消息历史、分支对话结构、AI Gateway 接入和桌宠动作建议链路。当前历史由 `src/chat/pet-chat-history-store.ts` 保存为 `localStorage` JSON snapshot，适合第一阶段验证，但不适合作为长期对话底座。

随着“把桌宠对话功能做扎实”的目标推进，聊天数据会从简单文本历史扩展到：

- 更长会话历史；
- 分支对话；
- 消息块；
- 搜索与分页；
- provider / model / route 低敏 metadata；
- pet emotion / action suggestion event 记录；
- 失败诊断摘要；
- 未来的记忆摘要、附件 metadata 和知识库引用。

这些能力需要事务、索引、迁移和可控查询边界。本路线已引入 SQLite，但不把 SQL 直接暴露给 UI，而是在应用层建立 `ConversationStore` typed API。

## 目标

- 引入 SQLite 作为聊天域数据库。
- 保留当前 `localStorage` v1 snapshot 的兼容读取与一次性迁移。
- 建立 typed repository API，隔离 UI 与 SQL。
- 保持 AI Gateway、凭据边界、桌宠 runtime 受控事件边界不被数据库改造打穿。
- 为后续搜索、消息块、桌宠表现事件摘要、记忆摘要和附件 metadata 留出 schema 扩展空间。

## 非目标

- 不把所有应用状态迁移到 SQLite。
- 不把 API key、Authorization header、provider 原始响应、raw stream chunk、完整请求 / 响应 payload 写入数据库。
- 不在聊天 UI 中暴露任意 SQL 查询能力。
- 不在第一波实现知识库、向量检索、跨设备同步或多用户服务端数据库。
- 不改变桌宠 runtime 只消费受控 `PetActionIntent` 的原则。
- 不让 SQLite 成为素材原文件存储；附件和素材原文件仍应在 app data 文件系统中保存，数据库只保存 metadata 和引用。

## 设计原则

### Typed API 优先

UI 和 AI 事件处理层只调用领域方法，例如：

```ts
type ConversationStore = {
  listSessions(input: ListSessionsInput): Promise<SessionSummary[]>;
  getSession(input: GetSessionInput): Promise<ConversationSession | undefined>;
  createSession(input: CreateSessionInput): Promise<ConversationSession>;
  renameSession(input: RenameSessionInput): Promise<void>;
  deleteSession(input: DeleteSessionInput): Promise<void>;
  appendMessage(input: AppendMessageInput): Promise<ConversationMessage>;
  setCurrentMessage(input: SetCurrentMessageInput): Promise<void>;
  searchMessages(input: SearchMessagesInput): Promise<MessageSearchResult[]>;
};
```

底层可以使用 Tauri SQL plugin、Rust command 或后续 ORM，但这个选择不应泄漏到 UI。

### 兼容迁移

当前 `z-pet.chat-history.v1` 不能直接废弃。首次启用数据库时应：

1. 检查 SQLite 是否已经完成 `localStorage` v1 migration；
2. 若未完成，读取并 sanitize 现有 snapshot；
3. 将 sessions / messages 写入 SQLite；
4. 记录 migration marker；
5. 保留旧 snapshot 一段时间作为回退来源，避免迁移失败导致用户历史丢失。

迁移必须是 best-effort 且可恢复：迁移失败不应阻止用户继续聊天。

### 数据最小化

聊天数据库只保存产品需要的应用级数据：

- 用户可见消息；
- 会话标题、时间、当前分支指针；
- 低敏 metadata，例如 provider id、model id、apiFormat、endpoint kind、脱敏错误 code；
- 受控动作建议事件摘要；
- 后续附件 / 引用 / 记忆摘要的本机引用。

禁止保存：

- API key / token；
- Authorization header；
- provider raw stream chunk；
- provider 原始完整 JSON；
- 完整请求 payload；
- 本机敏感绝对路径；
- 凭据文件路径；
- 可分享套组不应携带的私密上下文。

### 分层存储

建议长期分层：

| 数据类型 | 存储 |
| --- | --- |
| 聊天 sessions / messages / branches | SQLite |
| message blocks / pet suggestion events | SQLite |
| 搜索索引 / 记忆摘要 metadata | SQLite |
| 附件原文件 / 素材文件 | App data 文件系统 |
| AI key / token | 现有 credential boundary |
| 窗口偏好 / 轻量 UI 状态 | localStorage 或 Tauri Store |

## 初始 schema 建议

第一版 schema 应小而稳，不急着覆盖所有未来能力。

建议表：

```sql
CREATE TABLE chat_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  suite_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  current_message_id TEXT,
  archived_at TEXT
);

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  parent_id TEXT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  include_in_ai_history INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  provider_id TEXT,
  model_id TEXT,
  api_format TEXT,
  error_code TEXT,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
);

CREATE INDEX idx_chat_sessions_updated_at
  ON chat_sessions(updated_at);

CREATE INDEX idx_chat_messages_session_created_at
  ON chat_messages(session_id, created_at);

CREATE INDEX idx_chat_messages_parent_id
  ON chat_messages(parent_id);
```

`chat_meta` 用于保存 schema version、`active_session_id`、`localStorage` v1 import marker 等应用级数据库状态，避免把迁移标记继续散落在 renderer storage 中。第一版可以用 `chat_meta.key = 'chat_history_v1_imported_at'` 表达旧 snapshot 是否已经导入。

当前已增加或预留的扩展点：

- `chat_sessions.title_source` / `title_generated_at` / `title_generation_model_id` / `title_generation_error_code`：已用于会话标题来源、AI 标题生成时间、模型 id 和低敏失败类别；自动标题和手动重命名都通过 `ConversationStore.updateSessionTitle()` 条件写回，避免后台结果覆盖 `user-renamed` 标题；
- `chat_action_events`：已用于受控 pet emotion / action suggestion 摘要，后续可按独立切片补动作执行结果摘要；
- `chat_message_blocks`：reasoning、text、code、citation 等块，暂缓到消息形态需要时再做；
- `chat_attachments`：附件 metadata 与 app data 引用，暂缓到文件 / 图片输入产品需求明确后再做；
- `chat_memory_summaries`：用户可控的长期记忆摘要，暂缓到长期记忆产品边界稳定后再做；
- FTS 虚拟表或等价搜索索引，暂缓到 `LIKE` 搜索无法满足本机历史规模或中文命中质量后再做。

## 波次 0：方案入轨与边界固定

状态：done。

目标：

- 将聊天数据库路线纳入 development。
- 明确 SQLite 是聊天域底座，不替代凭据、素材文件和轻量配置。
- 明确 UI 只通过 typed repository API 访问数据库。

验收：

- 本文档进入 `docs/development/README.md`；收口后已移入 Done 列表。
- 调研文档进入 `docs/navigation/README.md` 当前报告列表。

完成后回填：

- 已在后续波次回填 architecture。

## 波次 1：SQLite 技术底座与迁移框架

状态：done。typed API / memory store / schema registry / native SQLite 初始化、迁移执行器与 CRUD command 边界已落地；后续波次已将聊天 UI 切换到异步 store 和 SQLite 默认路径。

目标：

- 引入 SQLite 运行时能力。
- 建立数据库初始化、migration version、schema migration 测试。
- 建立 `ConversationStore` 接口与 memory / sqlite 两种实现轮廓。

建议改动：

- 优先评估 Rust-side SQLite command 边界；只有在 Tauri SQL plugin 能完全隐藏在 repository 内部且不把 SQL 暴露给 UI 时再选择插件路线。
- 将数据库文件固定在 app data 范围内，例如 `chat/chat.sqlite`，并由 native 层负责路径创建、迁移和事务。
- 新增 `src/chat/conversation-store.ts` 定义 typed API。
- 新增 `src/chat/conversation-memory-store.ts` 保持单测快速、无 native 依赖。
- 新增 SQLite 实现模块，内部隐藏 SQL；如果走 Rust-side command，TS 层只保留 typed client adapter。
- 新增 schema migration 文件或等价 Rust migration registry。

当前进展：

- 已新增 `src/chat/conversation-store.ts`，定义 Promise 型 `ConversationStore` typed API，覆盖会话列表、读取、创建、重命名、删除、追加消息、更新消息内容、当前分支指针、active session 与搜索入口。
- 已新增 `src/chat/conversation-memory-store.ts`，作为无 native 依赖的 memory implementation，供后续 contract tests 与 UI 异步接入过渡使用。
- 已新增 `src/chat/conversation-sqlite-schema.ts`，记录第一版 SQLite schema 与 migration registry 草案，明确只保存低敏 `provider_id` / `model_id` / `api_format` / `error_code` metadata。
- 已新增 `src/chat/conversation-store.contract.test.ts`，用同一组 async contract 覆盖 memory store 的会话、消息、分支指针、搜索与防御性复制行为，并校验初始 SQLite schema 不含 API key、Authorization 或 raw stream 字段。
- 已新增 `src-tauri/src/commands/chat_database.rs` 与 `initialize_chat_database` Tauri command，由 native 层在 app local data 的 `chat/chat.sqlite` 创建数据库、开启 foreign keys、执行 schema migration 并记录 `chat_meta.schema_version`。
- 已扩展 `src-tauri/src/commands/chat_database.rs` 的领域 command，覆盖 session list / get / create / rename / delete、message append / update、current message、active session 与本地 message search；renderer 仍不接触 SQL。
- 已扩展 `src/chat/conversation-tauri-sqlite-store.ts`，提供 Tauri SQLite driver 与 `ConversationStore` adapter；adapter 已通过同一组 contract tests。

验收：

- 可以创建数据库并运行 schema migration。（已完成）
- memory store 与 sqlite store 通过同一组 contract tests。（已完成：memory store 与 Tauri SQLite adapter 均已覆盖）
- 不改变现有聊天 UI 行为。
- `npm test` 通过；涉及 Tauri native 能力时补充可运行的最小集成验证。

完成后回填：

- `docs/architecture/overview.md` 增加聊天数据库代码落点。

## 波次 2：异步 ConversationStore 接入层

状态：done for current scope。`mountPetChatApp` 内部已统一到 `ConversationStore` typed API；显式 `ConversationStore` 注入、async hydrate、领域写入队列、localStorage v1 adapter 与受保护的 Tauri SQLite store 探测已落地。波次 3 后，Tauri 环境会先尝试将旧 `localStorage` v1 snapshot 导入 SQLite，再使用 SQLite store；导入或 SQLite 初始化失败时才回退到旧 adapter。流式写入采用首个 delta 创建消息、后续 delta 更新消息内容的最小策略，后续若需要更高写入频率控制，可在波次 4/5 增加时间窗口节流。

目标：

- 让聊天 UI 可以消费 Promise 型 store，而不是继续假设 `getSnapshot()` / `setSnapshot()` 是同步整包读写。
- 保留当前内存状态驱动渲染的简单性，但把持久化入口改成按领域操作提交。
- 为 SQLite store 接入前先稳定加载态、失败 fallback、流式写入节流和并发顺序。

建议改动：

- 在 `mountPetChatApp` 外围或 bootstrap 层增加异步加载步骤：先显示基础 loading / fallback，再注入已初始化的 `ConversationStore`。
- 将整包 `persistSessions()` 拆成领域操作，例如 `createSession`、`appendMessage`、`updateAssistantMessageContent`、`setCurrentMessage`、`renameSession`、`deleteSession`。
- 对流式 `chat-text-delta` 做最小写入节流：UI 可即时更新内存文本，数据库按 message 创建、增量合并或 completion flush 的策略写入。
- 定义 store 写入失败策略：持久化失败不阻断当前聊天，但 UI 应保留本轮内存状态，并可在后续产品可信度路线中提示用户。

当前进展：

- `mountPetChatApp` 已支持显式注入 Promise 型 `ConversationStore`，并可从 async store hydrate 会话、消息、当前分支与 active session。
- 聊天 UI 仍保留内存状态驱动渲染，但会话创建、active session、重命名、删除、消息追加、消息内容更新和分支指针切换已统一拆成 `ConversationStore` 领域操作写入队列；旧 `PetChatHistoryStore` 只保留在 bootstrap / adapter 边界，不再出现在 `mountPetChatApp` 公共接口或 UI 内部同步整包读写分支。
- 写入队列按顺序提交，并把持久化失败视为可恢复错误；数据库临时失败不会清空当前输入、消息或流式回复。会话创建失败后不会提前标记为已持久化，后续消息仍会尝试补建会话。
- 已增加可测试的 history load 状态与迟到 hydrate 防护：聊天窗口可观察 pending / success / recoverable failure，且用户已经在当前窗口产生本地会话变更后，async hydrate 不会覆盖当前内存聊天状态。
- 已新增 `src/chat/conversation-history-store-adapter.ts`，将旧 `PetChatHistoryStore` 包装成 `ConversationStore`，用于波次 3 迁移 / fallback 过渡。
- `mountDefaultPetChatApp` 已在 Tauri 环境初始化 SQLite `ConversationStore`，并在默认 store 选择前执行 localStorage v1 best-effort 兼容迁移；SQLite 不可用或迁移失败时会回退到旧 adapter。
- `src/chat/pet-chat-app.test.ts` 已补充 async conversation store hydrate pending / ready / failed、旧 localStorage adapter 异步恢复、模拟会话领域写入、流式 delta append/update 策略、持久化失败不阻断流式 UI，以及创建失败后继续补建会话的测试；`src/chat/pet-chat-bootstrap.test.ts` 已覆盖 localStorage fallback 经 adapter remount 恢复历史，并覆盖旧 snapshot 存在时不会被 SQLite 默认路径遮住。

验收：

- 聊天窗口加载历史时有可测试的 pending / success / recoverable failure 路径。（已完成）
- 发送、流式回复、失败消息、分支切换、重命名和删除不再依赖同步整包 snapshot API。（已完成）
- memory store contract tests 覆盖异步 API 与流式写入策略。（已完成；UI 级测试覆盖流式写入策略）
- 当前 `localStorage` store 可通过 adapter 暂时继续工作，UI 行为不回退。（已完成）

完成后回填：

- 暂不更新 architecture；等 SQLite store 真正成为默认实现后同步长期文档。

## 波次 3：localStorage v1 兼容迁移

状态：done for current scope。旧 `z-pet.chat-history.v1` snapshot 的 best-effort 导入、`chat_meta.chat_history_v1_imported_at` marker、重复导入保护、旧 adapter fallback 与迁移测试已落地；旧 localStorage key 暂不删除。

目标：

- 将现有 `z-pet.chat-history.v1` snapshot 迁移到 SQLite。
- 保持迁移失败时用户仍可继续聊天。
- 避免重复迁移或重复写入。

建议改动：

- 复用 `sanitizePetChatHistorySnapshot` 作为迁移输入清洗。（已完成）
- 使用 `chat_meta` 记录 migration marker，例如 `chat_history_v1_imported_at`。（已完成）
- 按 session / message 写入 SQLite，并保留有效 `parentId` / `currentMessageId`。（已完成；悬空 parent/current pointer 会被剥离）
- 迁移后先不删除旧 localStorage key，等后续版本确认稳定后再考虑清理。（已完成）

当前进展：

- 已新增 `src/chat/conversation-local-storage-v1-migration.ts`，在 renderer bootstrap 边界读取并 sanitize 旧 snapshot，经 `ConversationStore` typed API 写入 SQLite，不向 UI 暴露 SQL。
- 已扩展 `src-tauri/src/commands/chat_database.rs`，提供 `chat_get_local_storage_v1_imported_at` / `chat_mark_local_storage_v1_imported` 两个窄 command；marker 保存在 `chat_meta.chat_history_v1_imported_at`。
- `mountDefaultPetChatApp` 在 Tauri 环境会初始化 SQLite driver、执行 v1 导入并使用 SQLite store；若 SQLite 初始化或迁移失败，会继续使用 `PetChatHistoryStore` adapter，保证聊天窗口可挂载且旧历史仍可见。
- 迁移会保留旧字段 `text`、provider / model / apiFormat / errorCode 低敏 metadata、active session、有效分支 parent；损坏 JSON、空历史、悬空 parent/current pointer 和已超过旧 store 上限的历史都经过旧 sanitizer 和迁移层防御处理。
- 已新增 `src/chat/conversation-local-storage-v1-migration.test.ts` 覆盖导入、旧字段、悬空 parent、重复 marker 和失败不写 marker；`src/chat/pet-chat-bootstrap.test.ts` 覆盖默认 SQLite 导入、已导入不重复、迁移失败 fallback。

验收：

- 空历史、损坏 JSON、旧字段 `text`、无效 parent、超过上限历史都能安全处理。（已完成）
- 已迁移数据库再次启动不会重复导入。（已完成）
- 迁移失败不会阻断聊天窗口挂载。（已完成）

完成后回填：

- `docs/architecture/ai/ai-chat-runtime-events.done.md` 更新 Chat History Persistence 的当前事实。（已完成）

## 波次 4：聊天 UI 切到 SQLite ConversationStore

状态：done for current scope。Tauri 默认路径已使用 SQLite `ConversationStore`；聊天 UI 读写、会话管理和分支行为均经 typed store；会话列表 hydrate 已改为 summary/preview 优先，启动时只按需加载 active session 正文，切换会话时再读取目标会话完整消息。

目标：

- SQLite store 成为聊天历史默认实现。
- 聊天 UI 不再直接依赖完整 JSON snapshot 或 `PetChatHistoryStore`。
- 会话列表、当前会话、追加消息、删除会话、重命名、分支切换都通过 typed store 完成。

建议改动：

- 在 `src/chat/pet-chat-bootstrap.ts` 注入默认 conversation store。（已完成）
- 将 `PetChatHistoryStore` 兼容层保留为 migration / fallback adapter，而不是长期 UI 依赖。（已完成）
- 保持现有 `parentId` / `currentMessageId` 分支行为。（已完成）
- 将 active session id 迁移到 SQLite `chat_meta`，不再依赖 localStorage snapshot 的 `activeSessionId`。（已完成）

当前进展：

- `mountDefaultPetChatApp` 在 Tauri 环境初始化 SQLite driver、执行 localStorage v1 迁移并注入 SQLite `ConversationStore`；显式注入和 fallback adapter 仍保留用于测试、迁移失败和非 Tauri 预览。
- `mountPetChatApp` 的会话创建、active session、重命名、删除、消息追加、消息内容更新、当前分支指针、分支切换、失败重试和重新生成都经 `ConversationStore` 领域操作提交。
- `hydrateFromConversationStore` 现在先通过 `listSessions()` 读取 summary / preview，并只对 active session 调用 `getSession()` 加载完整正文；用户切换到未 hydrate 的历史会话时再按需加载该会话正文，避免较多历史下启动时读取所有消息内容。
- `src/chat/pet-chat-app.test.ts` 已覆盖按需加载边界：多会话历史启动时只拉 active conversation body，切换后才读取目标 session。

验收：

- 现有聊天 UI 行为不回退。（已完成）
- 分支编辑、assistant 重新生成、失败重试仍保留旧分支。（已完成）
- 会话列表在较多历史下不需要加载所有消息正文。（已完成）
- 相关 chat tests 通过。（已完成）

完成后回填：

- 更新 `docs/design/chat-window-ui-design.md` 中关于聊天历史 schema 非目标或引用说明。（已完成）

## 波次 5：搜索、诊断与后续扩展钩子

状态：done for current scope。搜索、低敏错误诊断、真实 pet suggestion event 摘要写入与 action event schema 切片已完成。聊天窗口会话栏已接入 `ConversationStore.searchMessages()`，可在不启动时加载所有会话正文的前提下搜索本机消息内容；底层当前使用 SQLite `LIKE` 查询。`ConversationStore.getAiFailureDiagnostics()` 已提供按低敏 `errorCode` / `providerId` / `modelId` / `apiFormat` 汇总最近 AI 失败消息的开发者诊断入口。`chat_action_events` schema 与最小 append/list typed API 已可记录真实 `pet-emotion-suggested` / `pet-action-suggested` 摘要；聊天数据库路线不再保留通用 tool-call / tool-result 事件记录。FTS、诊断产品化 UI、动作执行结果摘要、message blocks、附件 metadata 和记忆摘要不属于本底座收口范围，后续按独立产品 / 可信度 / 能力路线重启。

目标：

- 利用数据库补齐成熟聊天应用的基础体验。
- 为后续消息块、附件 metadata 和记忆摘要留接口。

建议改动：

- 实现本地消息搜索，先基于 `LIKE` 或简单 FTS，后续再优化。
- 扩展低敏错误 metadata 查询，服务产品可信度路线。
- 增加 action event 表或先定义预留 migration。

当前进展：

- `src/chat/pet-chat-app.ts` 的会话搜索输入会先保留当前已加载会话的标题 / preview 过滤，再通过 `ConversationStore.searchMessages({ query })` 查询未 hydrate 的历史消息命中；搜索结果只改变会话列表命中和预览，不提前加载整段会话正文。
- 搜索状态包含 loading / ready / recoverable failure；数据库搜索失败时仍显示当前窗口已加载会话的本地匹配，不阻断聊天。
- `src/chat/pet-chat-app.test.ts` 已覆盖数据库消息搜索能命中未 hydrate 会话，且不会额外调用 `getSession()` 加载所有消息正文。
- `src/styles/chat.css` 已补充搜索结果状态文案样式。
- 已新增 `ConversationStore.getAiFailureDiagnostics()` typed API；memory store、localStorage fallback adapter 和 Tauri SQLite adapter 均通过同形接口返回低敏聚合摘要，不返回消息正文、SQL、数据库路径、provider raw payload、Authorization 或 API key。
- 已扩展 `src-tauri/src/commands/chat_database.rs`，新增 `chat_get_ai_failure_diagnostics` native command，按 `error_code` / `provider_id` / `model_id` / `api_format` 聚合失败计数和最近发生时间；`include_in_ai_history = false` 的错误消息也会统计，普通无 `error_code` 消息不会统计。
- 已将 SQLite schema 提升到 v2，新增 `chat_action_events` 表和 `ConversationStore.appendActionEvent()` / `listActionEvents()` typed API，用于保存受控 pet suggestion event kind、action token、emotion、status、error code 与时间摘要；schema 和 sanitizer 明确不保存 provider raw tool payload、raw stream chunk、完整请求 / 响应 payload、Authorization 或 API key，也不再承接通用 tool-call / tool-result 事件记录。
- memory store、localStorage fallback adapter、Tauri SQLite adapter 与 native command 已覆盖 action event append/list、按 session / message / event kind 过滤，以及 session 删除后的 cascade 清理。
- `src/chat/pet-chat-app.ts` 已在真实聊天生命周期接收 `pet-emotion-suggested` / `pet-action-suggested` 时，通过 `ConversationStore.appendActionEvent()` 写入脱敏 action event 摘要；有 assistant 消息时关联 message，没有 assistant 消息时保存 session-level event。该写入不新增聊天消息，不保存完整 `PetActionIntent`、source、confidence、duration hint、interrupt policy、provider raw payload、Authorization 或 API key，且写入失败不阻断聊天 UI 或桌宠动作转发回调。

验收：

- 用户可以按关键词搜索本机聊天历史。（已完成：消息内容搜索已接入聊天窗口会话栏）
- 开发者可以从本机脱敏 metadata 判断常见 AI 失败原因。（已完成：低敏错误诊断聚合已落地）
- 数据库 schema migration 可连续升级。（已完成：schema v1 -> v2 action event 预留迁移已落地）
- 真实聊天生命周期中的 pet emotion/action suggested 事件会保存为脱敏 action event 摘要，持久化失败不阻断聊天或桌宠动作转发。（已完成）

完成后回填：

- 已更新 `docs/architecture/ai/ai-chat-runtime-events.done.md` 和 `docs/architecture/ai/ai-pet-action-intents.done.md` 中关于 action event 摘要与动作建议审计的当前事实。

后续评估：

- FTS 搜索优化：暂缓。当前 `LIKE` 已满足本机少量历史的关键词搜索；只有在真实历史量较大、中文分词命中质量明显不足或搜索延迟可感知时，再单独引入 FTS / tokenizer 方案。
- 诊断能力产品化 UI：建议保留但放入产品可信度路线，不继续放在数据库底座内推进。底层 `getAiFailureDiagnostics()` 已够用，是否做 UI 取决于后续是否需要给用户或开发者展示“最近失败原因 / provider 配置问题”。
- 动作执行结果摘要：建议保留为小切片。当前已记录“模型建议了什么”，但还不能回答“主桌宠窗口最终接受、fallback、拒绝还是失败”。这和产品可信度、动作调试直接相关，价值高于通用 tool event。
- message blocks：暂缓。当前 UI 还是单段文本消息；只有当 reasoning、代码块、引用、图片/附件预览或多 modal 输出真正进入产品形态时再拆表。
- 附件 metadata：暂缓到出现明确文件/图片输入需求。数据库只应保存 app data 引用和低敏 metadata，原文件仍归文件系统。
- 记忆摘要：暂缓到人格/长期记忆产品定义稳定后再做。不能在数据库底座里先落 schema，否则容易把不可分享的私密上下文边界做错。

## 风险与注意事项

- SQLite 引入 native 依赖后，测试要区分纯 TS contract tests 和 Tauri 集成验证。
- 多窗口同时写入需要明确事务和刷新策略，避免 UI 看到旧 session summary。
- 数据库路径必须在 app data 范围内，不能泄漏到可分享套组包。
- 迁移过程中不能把旧 snapshot 中已被 sanitize 排除的数据重新写回。
- 搜索索引后续可能涉及用户隐私，应提供清理数据库或删除会话的可靠路径。
