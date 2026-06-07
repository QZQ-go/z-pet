# Large Source File Decomposition Issue

> 状态：closed（第一梯队拆分当前 scope 已完成）
> 日期：2026-06-02
> 关联架构：`docs/architecture/ai/ai-gateway.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/state/preferences-state.done.md`
> 后续开发文档：`docs/development/deferred/large-source-file-parallel-decomposition.md`、`docs/development/done/2026-06-06-pet-chat-app-decomposition-roadmap.md`
> 触发场景：代码推进到 AI 聊天、原生 provider、聊天持久化和控制台设置后，部分核心文件明显膨胀，后续维护和局部修改成本开始升高

## 背景

2026-06-02 对仓库源码文件做了一次只读体积检查，排除了 `node_modules/`、`dist/`、`src-tauri/target/`、`.worktrees/` 和 `tools/z-pet-tool/` 等非运行时噪声。

当时 `src/` 与 `src-tauri/` 下 `.ts` / `.tsx` / `.rs` / `.css` 文件共 355 个，行数分布大致为：

- p50：181 行
- p75：389 行
- p90：707 行
- p95：1081 行
- p99：3094 行

超过 1000 行的源码 / 测试 / 样式文件共有 20 个。其中第一梯队已经明显高于仓库常态，应作为后续拆分专项入口。

## 第一梯队文件与当前状态

### `src-tauri/src/commands/ai.rs`

原约 5747 行，曾是全仓库最膨胀的源码文件。2026-06-03 复核时，该拆分线已经完成：入口文件约 117 行，主要实现已移入 `src-tauri/src/commands/ai/`。

主要混合职责：

- AI provider 请求 / 响应结构体；
- OpenAI compatible、Anthropic、Gemini 等 provider 的 native HTTP 组装；
- 本机凭据读取、写入、keychain 与 local file fallback；
- 连接测试、状态码映射、transport error 映射；
- 聊天请求、图片 attachment 校验、工具调用 / 桌宠动作建议解析；
- provider base URL normalization 与脱敏展示。

已完成拆分方向：

- 凭据边界已进入 `src-tauri/src/commands/ai/credentials.rs`；
- provider request / response schema、HTTP runner 和 provider-specific builder / parser 已进入 `src-tauri/src/commands/ai/` 与 `src-tauri/src/commands/ai/providers/`；
- connection test、chat request、model discovery 与 pet action parsing 已拆成独立子模块；
- 后续 provider 改动应继续落在这些子模块，不应重新堆回 `ai.rs`。

### `src-tauri/src/commands/chat_database.rs`

原约 3882-4012 行，曾是聊天持久化原生命令的主要膨胀点。2026-06-07 复核时，该拆分线已经完成：入口文件约 653 行，主要实现已移入 `src-tauri/src/commands/chat_database/`。

主要混合职责：

- SQLite schema 与 migrations；
- session / message / action event CRUD；
- active session 与 search；
- attachment metadata、data URL decode、文件路径安全校验、storage ref 生成；
- row mapper、sanitizer、pagination 与 metadata 清洗。

已完成拆分方向：

- `schema.rs` 承接 schema version、DDL migration registry、migration runner 与 chat meta 读写；
- `connection.rs` 承接 app data chat root、database path、SQLite open / initialize 与唯一 id helper；
- `sessions.rs`、`messages.rs`、`action_events.rs` 与 `attachments.rs` 分别承接 session、message/search/diagnostics、pet suggestion event 与 attachment repository / storage helper；
- `sanitize.rs` 与 `rows.rs` 承接共享清洗、pagination、metadata policy、path safety 与 row mapper；
- `tests.rs` 保留原聊天数据库行为覆盖；
- 后续聊天数据库改动应继续落在这些子模块，不应重新堆回 `chat_database.rs`。

### `src/chat/pet-chat-app.ts`

原约 3360 行，曾是前端聊天 UI 的主要膨胀点。2026-06-07 复核时，当前 scope 已完成：入口文件约 1995 行，稳定职责已移入 `src/chat/` 共置模块。

主要混合职责：

- 聊天窗口整体 mount 与局部状态；
- message / session / sidebar / context menu / rename / delete dialog 渲染；
- conversation store 持久化队列；
- session search；
- image attachment draft 与保存；
- AI responder streaming 状态、runtime status、presence feedback；
- companion stage 挂载与跨窗口 handoff。

已完成拆分方向：

- session / message model、可见分支、hydrate、标题 / 预览 / 搜索文本和顺序 id helper 已进入 `src/chat/pet-chat-session-state.ts`；
- `ConversationStore` persistence queue、session / message / title / current branch 写入已进入 `src/chat/pet-chat-persistence-controller.ts`；
- session search 状态、DB search、过滤、预览和 summary 已进入 `src/chat/pet-chat-session-search.ts`；
- companion stage mount / remount lifecycle、handoff request listener、presence command listener 和 runtime bridge 已进入 `src/chat/pet-chat-companion-stage-lifecycle.ts`；
- attachment conversion、AI history / image parts projection、session action helper、session dialog state、runtime status、reply message mutation、标题生成 task、lifecycle trace input、AI routing state 和 action event persistence 已进入对应 `src/chat/pet-chat-*.ts` 共置模块；
- `mountPetChatApp` 保留聊天窗口组合入口、render 输入组织、DOM 事件绑定、hydrate on demand、composer submit、AI responder loop 和 companion 页面级 glue code。

### `src/styles.test.ts`

原约 3094 行，是 CSS 契约测试的主要膨胀点。2026-06-03 复核时，该拆分线已经完成：入口文件约 33 行，域级契约已拆到 `src/styles-*.test.ts`。

主要混合职责：

- 全局 stylesheet entrypoint 检查；
- runtime animation / once preset CSS contract；
- console、chat、playground、action editor、UI primitive 等多个样式域的 selector / declaration contract；
- CSS rule parsing helper。

已完成拆分方向：

- `src/styles.test.ts` 保留 stylesheet entrypoint / import order 契约；
- chat、console、runtime motion、playground、action editor、gallery、pet surface、design drafts 与 shared UI primitive 等契约已拆为独立测试文件；
- 后续新增 CSS contract 应进入对应 domain test，避免重新集中到单一大文件。

## 风险

- 大文件让局部修改需要阅读过多无关上下文，容易误改相邻职责。
- AI native 命令与聊天 UI 是当前高频演进区域，继续堆叠会增加测试定位和 review 成本。
- Rust 原生命令文件过大后，provider 适配、凭据安全与聊天行为修复会相互牵连。
- CSS 契约测试集中在一个文件中，失败时定位变慢，也不利于按功能域增删样式规范。

## 当前收口状态

第一梯队文件的当前 scope 已完成。后续重点是避免已拆出的职责重新回流到 facade / app 入口；如果某条功能线再次膨胀，应按对应架构边界局部治理，而不是恢复单文件总账本。

维护策略：

- 后续改到聊天 UI 时，按 `docs/architecture/codebase-organization.done.md` 中的聊天模块落点维护；
- 后续改到聊天数据库时，按 `src-tauri/src/commands/chat_database/` 既有子模块维护；
- 后续改到 AI native command 时，按 `src-tauri/src/commands/ai/` provider / runner / parser 边界维护；
- 如果重新发现第一梯队文件无边界增长，应新开 issue 或 development 文档记录新的 scope。

## 建议拆分顺序

1. `src/chat/pet-chat-app.ts`：当前 scope 已完成；后续可在 AI responder loop 继续膨胀时单独评估 `pet-chat-reply-controller.ts`。
2. `src-tauri/src/commands/chat_database.rs`：已完成第一轮 repository / storage 拆分；后续只在重新膨胀时做局部治理。
3. `src-tauri/src/commands/ai.rs`：已完成第一轮拆分；后续只在重新膨胀时做局部治理。
4. `src/styles.test.ts`：已完成第一轮拆分；后续按 domain test 维护。

## 验收标准

- [x] 第一梯队任一文件拆分后，入口文件职责能用一段话说明，不再承载跨域 helper 堆叠。
- [x] 拆出的模块边界能对应现有 architecture / product 事实来源，而不是按偶然函数顺序拆文件。
- [x] 拆分不改变外部行为，现有测试通过。
- [x] 后续同类体积检查中，第一梯队文件不再继续无边界增长。
