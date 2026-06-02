# AI Chat Conversation Auto Title Roadmap

> 类型：development task plan
> 创建日期：2026-06-02
> 状态：done（2026-06-02）
> 关联调研：`docs/navigation/2026-06-02-ai-chat-auto-title-research.md`
> 关联长期文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/design/chat-window-ui-design.md`

## 背景

当前聊天窗口已经具备会话列表、SQLite 聊天数据库、手动重命名、搜索和消息分支能力，但聊天记录自动命名链路仍然缺失。

现有标题逻辑主要依赖 fallback：

- `src/chat/pet-chat-app.ts` 展示会话标题时，优先读 `session.title`，否则用首条用户消息截断；
- 创建空会话并持久化时，如果没有首条用户消息，会把标题写成 `未命名会话`；
- 后续首条用户消息追加到这个会话时，只调用消息追加路径，不会自动 `renameSession()`。

这会导致一个很显眼的产品问题：用户多次新建或进入空会话后，左侧历史栏容易堆出一串 `未命名会话`。从用户心智看，聊天记录已经存在内容，却不能被标题识别；从工程事实看，不是缺少 `title` 字段，而是缺少“默认标题 -> 首条消息标题 -> AI 生成标题 -> 用户标题”的状态机。

2026-06-02 的调研结论是：成熟 AI 聊天产品通常把自动标题当作低优先级、可失败、可重试的后台 task，而不是聊天主回复的一部分。对 `z-pet` 来说，自动命名应服务于“陪伴记录容易找回”，并保持手动重命名的用户权威。

## 目标

- 消除空会话先落库后长期显示 `未命名会话` 的问题。
- 让首条用户消息可以形成稳定、可搜索、可持久化的兜底标题。
- 第一波即增加会话标题来源状态，避免自动逻辑覆盖用户手动标题。
- 在用户显式指定 title task 小模型后，首轮聊天完成时异步生成更自然的短标题。
- 让标题生成失败不阻断聊天、不弹出打扰性错误、不污染消息历史。
- 保持标题 task 只保存低敏结果，不保存 provider raw payload、完整请求响应或本机敏感路径。

## 非目标

- 不把聊天窗口升级成完整知识管理或归档系统。
- 不在本路线内实现 pin、archive、标签、多文件夹或高级历史整理。
- 不让自动标题覆盖用户手动重命名。
- 不要求所有 provider / model 都必须支持标题生成。
- 不在用户未指定 title task 模型时隐式复用主聊天模型发起 LLM 标题调用。
- 不把标题生成 prompt、原始模型响应、trace raw payload 写入聊天数据库。
- 不把图片附件原始路径、base64 或 provider 私有 payload 注入标题 task。
- 不改变 `ConversationStore` 对 UI 隐藏 SQL 的边界。

## 设计原则

### 先确定性兜底，再 LLM 优化

第一波先用首条用户消息截断修掉 `未命名会话` 堆积。这一步不依赖模型，风险小，收益直接。

LLM 自动标题应作为第二阶段增强：它生成的是更自然的短标题，而不是会话能否被识别的唯一来源。

### 显式配置 task 模型

LLM 标题 task 对齐 OpenCode 的思路：它可以使用用户指定的小模型 / task 模型，但不能在用户未指定时偷偷复用主聊天模型。

如果没有配置 title task 模型，系统只保留确定性兜底标题，不进行 LLM 调用，也不把 `first-user-message` 标题升级为 `ai-generated`。

### 用户标题权威

只要用户手动重命名过会话，后续任何自动标题结果都不能覆盖它。即使 title task 已经在后台运行，完成时也必须再次检查标题来源或版本。

### 后台任务可失败

标题生成失败不应阻塞主聊天、不应生成一条错误消息、不应触发桌宠动作或错误气泡。最多记录低敏诊断，UI 保留兜底标题。

### 低敏输入与输出

标题 task 的输入只使用当前可见链路中的少量用户可见文本。图片附件只可转成低敏描述，例如 `[图片: 2 张]`。禁止输入 API key、Authorization、provider raw request / response、完整 trace、附件原始绝对路径或 data URL。

### ConversationStore 仍是标题写回边界

自动标题和手动重命名都应通过 typed store 写回。UI、title task 或 AI Gateway 不直接访问 SQL，也不绕过 `ConversationStore.renameSession()` 或后续新增的 title-specific API。

## 建议数据模型

当前 `ConversationSession.title` 已存在，但缺少标题来源。第一波应在 store / SQLite 中补充 session-level metadata：

```ts
type ConversationSessionTitleSource =
  | "default"
  | "first-user-message"
  | "ai-generated"
  | "user-renamed";
```

建议字段：

```ts
type ConversationSessionTitleMetadata = {
  titleSource: ConversationSessionTitleSource;
  titleGeneratedAt?: string;
  titleGenerationModelId?: string;
  titleGenerationErrorCode?: string;
};
```

SQLite 可以先增加轻量列，也可以引入 session metadata JSON。若选择 JSON，必须保持 typed sanitizer，避免成为任意 payload 收纳处。

建议优先增加轻量列，而不是把 title source 混进任意 metadata blob：

```sql
ALTER TABLE chat_sessions ADD COLUMN title_source TEXT NOT NULL DEFAULT 'default';
ALTER TABLE chat_sessions ADD COLUMN title_generated_at TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_model_id TEXT;
ALTER TABLE chat_sessions ADD COLUMN title_generation_error_code TEXT;
```

如果旧数据库缺失 title source，迁移时按可判定事实推断：

- 空标题或 `未命名会话`：`default`；
- 标题等于“首条用户消息按当前确定性规则派生出的短标题”：`first-user-message`，允许后续在用户显式配置 title task 模型后升级为 `ai-generated`；
- 有标题但无法判断来源：`user-renamed`，避免未来自动逻辑覆盖用户可能手动设置的标题；
- localStorage v1 迁移同样按保守策略补齐 title source。

不建议第一波继续依赖字符串 helper 判断默认标题；它只能作为读取旧内存态的临时兼容：

```ts
function canAutoReplaceSessionTitle(session: PetChatSession): boolean {
  return !session.title?.trim() || session.title.trim() === "未命名会话";
}
```

该 helper 不能用于持久化后的长期判定，因为用户可能手动把标题改成同名，且未来存在多语言问题。

## 标题生成策略

### 确定性兜底标题

建议规则：

- 输入来自首条用户消息文本；
- 去除前后空白，合并换行和连续空白；
- 中文 / 英文都限制为短标题；
- 当前 UI 已有 18 字截断经验，可第一波沿用；
- 空文本但有图片附件时，可使用 `图片对话` 或 `关于图片的对话` 作为兜底；
- 不把 provider / model / route chip 文案拼进标题。

### LLM 标题

建议触发时机：

- 新会话首轮 assistant 回复完成后，如果用户已配置 title task 模型，则触发；
- 如果用户未配置 title task 模型，直接跳过 LLM 标题生成，保留确定性兜底；
- 如果首轮 assistant 失败，可以跳过，或只基于首条用户消息生成；
- 如果会话在生成期间被删除、切换、手动重命名或已有更新版本，丢弃结果；
- 同一会话同一阶段只允许一个 title task 在跑。

建议 prompt 约束：

```text
请为下面这段聊天生成一个短标题。
要求：
- 中文优先 4-12 个汉字，英文优先 3-6 个词
- 一行输出
- 不要引号、冒号、Markdown 或解释
- 不要使用“和桌宠聊天”“主人你好”等泛化寒暄
- 如果内容过少，概括用户真正想做的事
```

建议输出处理：

- trim；
- 移除换行、引号、Markdown 标题符号；
- 超长截断；
- 空结果或解析异常时回退到确定性兜底；
- 输出包含明显本机路径、data URL、Authorization / API key 形态或 URL 时丢弃；
- 写回前再次确认标题来源仍允许自动覆盖。

## 波次 0：计划入轨

状态：done（2026-06-02）。

目标：

- 将自动命名从 navigation research 提升为 development 路线。
- 明确当前问题不是 title 字段缺失，而是自动标题状态机缺失。
- 明确先做确定性兜底，再做异步 LLM title task。

验收：

- [x] 本文档进入 `docs/development/README.md` 的 Active 列表。
- [x] 调研来源保留在 `docs/navigation/2026-06-02-ai-chat-auto-title-research.md`。

完成后回填：

- 暂不回填长期文档；等 Wave 1 / Wave 2 落地后再同步 product / design / architecture。

## 波次 1：标题来源持久化与首条消息兜底

状态：done（2026-06-02）。

目标：

- 修复空会话已持久化后不会根据首条用户消息更新标题的问题。
- 让侧栏尽快从 `未命名会话` 变成用户可识别的短标题。
- 在第一波即落地 `titleSource`，可靠保护用户手动标题。
- 不引入额外 LLM 调用。

建议改动：

- 扩展 `ConversationSession` / `SessionSummary`，增加标题来源 metadata。
- 扩展 memory store、SQLite schema / migration、Tauri command 和 localStorage v1 migration sanitizer。
- 新建空会话默认写入 `default`。
- 首条用户消息 fallback 写入 `first-user-message`。
- 手动重命名写入 `user-renamed`。
- 在 `src/chat/pet-chat-app.ts` 中提取统一 helper，例如 `deriveFallbackSessionTitleFromFirstUserMessage()`。
- 在用户消息成功进入当前会话内存态后，如果 `titleSource` 仍允许自动替换标题，则同步更新内存标题并调用 store 的 title-specific 写回 API。
- 保持写入失败可恢复：UI 可以先显示内存标题，持久化失败不阻断本轮聊天。
- 新增 title-specific 写回 API，必须支持条件写回，例如 `expectedTitleSources` / `expectedUpdatedAt`，避免后台结果覆盖用户重命名；返回值应能表达本次写回是否实际生效，例如 `{ applied: boolean }`。
- 显式 id `createSession()` / SQLite upsert 路径不能把已有 `user-renamed` 标题来源降级为 `default`、`first-user-message` 或 `ai-generated`；队列重试、重复导入和旧数据迁移都必须保持用户标题权威。
- 对图片-only 消息给出非空兜底标题。
- 搜索和会话列表仍只展示 `title`，不把 title source 暴露成普通用户 UI。

代码入口：

- `src/chat/pet-chat-app.ts`
- `src/chat/pet-chat-app.test.ts`
- `src/chat/conversation-store.ts`
- `src/chat/conversation-memory-store.ts`
- `src/chat/conversation-tauri-sqlite-store.ts`
- `src/chat/conversation-sqlite-schema.ts`
- `src-tauri/src/commands/chat_database.rs`
- `src/chat/conversation-local-storage-v1-migration.ts`
- `src/chat/conversation-store.contract.test.ts`
- `src/chat/conversation-tauri-sqlite-store.test.ts`
- `src/chat/conversation-local-storage-v1-migration.test.ts`

验收：

- [x] 新建空会话后发送第一条文本消息，侧栏标题立即更新为首条用户消息短标题。
- [x] 会话已落库为 `未命名会话` 时，首条用户消息会触发条件式 title 写回。
- [x] 用户手动重命名后继续发送消息，不会被首条消息 fallback 覆盖。
- [x] memory store 和 SQLite adapter 均能保存 / 读取 title source。
- [x] 旧数据库 / 旧 localStorage 历史可迁移，缺失 title source 时保守推断为不会被自动覆盖。
- [x] contract tests 覆盖 create / rename / list summary / get session 的 title metadata。
- [x] 显式 id `createSession()` 重放或 SQLite upsert 不会把已有 `user-renamed` 标题来源降级。
- [x] 标题持久化失败不阻断消息发送和 assistant 回复。
- [x] 历史重新打开后能看到更新后的标题。
- [x] schema 仍不包含 API key、Authorization、provider raw payload 或完整请求响应字段。
- [x] 相关单测通过：`npx vitest run src/chat/pet-chat-app.test.ts src/chat/conversation-store.contract.test.ts src/chat/conversation-tauri-sqlite-store.test.ts src/chat/conversation-local-storage-v1-migration.test.ts`。

建议验证：

```bash
npx vitest run src/chat/pet-chat-app.test.ts src/chat/conversation-store.contract.test.ts src/chat/conversation-tauri-sqlite-store.test.ts src/chat/conversation-local-storage-v1-migration.test.ts
npm run build
```

## 波次 2：标题 task 模型配置

状态：done（2026-06-02）。

目标：

- 增加 title task 模型配置，让用户可以指定更轻量的小模型负责自动命名。
- 明确未配置 title task 模型时不进行 LLM 调用。
- 为 Wave 3 的后台 title task 提供稳定配置来源。

建议改动：

- 在 AI 设置状态中增加可选的 title task 模型配置；建议引用现有连接配置和模型，例如 `titleTaskConfigurationId` / `titleTaskModelId`，而不是另存一组脱离连接上下文的 provider / model / apiFormat 字段。
- title task 路由解析必须使用被引用 configuration 的 `credentialRef`、`baseURL`、连接级 `apiFormat`、模型级 `apiFormat` / `upstreamModelId` 等事实，避免绕过现有多连接与凭据边界。
- 默认值为空；为空时 UI 文案表达为“不使用 AI 自动优化标题”或等价语义。
- 如果配置了 title task 模型，优先使用该模型；不隐式回退到主聊天模型。
- 如果配置的 task 模型不可用、被删除或 provider 缺失，Wave 3 应静默跳过 LLM 标题生成并保留 fallback。
- 配置只保存连接 / 模型引用和必要的低敏路由信息，不保存 API key、provider raw payload 或 title prompt。

代码入口：

- `src/ai/ai-settings-store.ts`
- `src/ai/ai-settings-persistence.ts`
- `src/ai/ai-model-routing.ts`
- `src/ui` 或当前 AI 设置页相关入口
- `src/chat/pet-chat-bootstrap.ts`

验收：

- [x] 默认设置下不会发起 LLM 标题生成调用。
- [x] 用户指定 title task 模型后，设置可保存、读取和恢复。
- [x] title task 模型配置不会改变主聊天模型。
- [x] title task 配置解析能正确继承所引用连接的凭据引用、base URL、连接级格式和模型级格式覆盖。
- [x] 配置失效时不弹出打扰性错误，仍保留首条消息 fallback 标题。
- [x] 设置持久化不包含 API key 或 provider raw payload。

完成回填：

- AI 设置 store / Tauri 持久化新增 `titleTaskModel`，仅保存 `{ configurationId, modelId }` 引用，并清洗掉 API key、provider raw payload、baseURL 等外部注入字段。
- AI 设置页新增“标题优化模型”选择器；默认文案为“不使用 AI 自动优化标题”，没有可用连接模型时禁用。
- title task 路由解析新增 `resolveAiTitleTaskModelRoute()`，通过引用的连接继承 `credentialRef`、`baseURL`、连接级 `apiFormat`，并支持模型级 `apiFormat` / `upstreamModelId` 覆盖。
- 当前波次仍不实现 LLM 标题生成；Wave 3 会消费该配置来源并保持未配置时 skipped。

建议验证：

```bash
npx vitest run src/ai/ai-settings-store.test.ts src/ai/ai-settings-persistence.test.ts src/ai/ai-model-routing.test.ts src/console/app-render-model.test.ts src/console/ai-settings-panel.test.ts
npm run build
```

## 波次 3：异步 LLM 标题生成任务

状态：done（2026-06-02）。

目标：

- 在首轮 assistant 回复完成后生成更自然的短标题。
- 仅在用户已指定 title task 模型时运行 LLM 标题生成。
- 让自动标题作为后台 task 运行，不干扰主聊天流。

建议改动：

- 新增 title task 模块，例如 `src/chat/conversation-title-generator.ts`。
- 定义 provider-neutral title generation input，只包含低敏可见文本摘要。
- 使用 Wave 2 的 title task 模型配置；未配置时直接返回 skipped，不调用 provider。
- 复用 AI Gateway 能力时，不把 title task 伪装成用户消息，也不写入聊天消息历史。
- 不隐式复用主聊天模型；如果用户想用同一个模型，需要显式把它选为 title task 模型。
- 增加并发和过期保护：同一 session 同一阶段最多一个 task，完成写回前检查 session 仍存在、title source 仍允许自动覆盖。
- 对不支持或不可用的 provider 静默回退到确定性标题。
- title task 失败只记录低敏 error code，不产生错误气泡。

代码入口：

- `src/chat/pet-chat-app.ts`
- `src/chat/conversation-title-generator.ts`
- `src/chat/pet-chat-ai-responder.ts` 或 AI Gateway 相邻 task runner
- `src/ai/ai-gateway.ts`
- `src/ai/ai-settings-store.ts`
- `src-tauri/src/commands/ai.rs`（如需要 native title request path）

验收：

- [x] 未配置 title task 模型时，新会话首轮 assistant 完成后不会触发 LLM 标题调用。
- [x] 已配置 title task 模型时，新会话首轮 assistant 完成后会触发一次标题生成。
- [x] 生成成功后，`first-user-message` 标题可升级为 `ai-generated`。
- [x] 用户手动重命名、删除会话或切换分支后，过期 title result 不写回。
- [x] provider 失败、模型不可用或输出为空时，保留兜底标题。
- [x] title task 不新增聊天消息，不触发桌宠动作，不保存 provider raw payload。
- [x] 单测覆盖成功、失败、过期、手动重命名保护和低敏输入。

完成回填：

- 新增 `src/chat/conversation-title-generator.ts`，通过 Wave 2 的 `titleTaskModel` 引用解析路由，复用 AI text stream runner，但只收集纯文本标题结果，不产生聊天事件 UI。
- title task prompt 只包含首条用户消息、首轮 assistant 回复和图片数量摘要，例如 `[图片: 1 张]`；不会传附件 data URL、storageRef、本机路径、provider raw payload 或 trace raw payload。
- `src/chat/pet-chat-app.ts` 在首轮 assistant 完成后异步触发 title task；只有当前会话仍是 `first-user-message` 且 updatedAt 未变化时才写回。
- 生成成功时通过 `ConversationStore.updateSessionTitle()` 条件写回为 `ai-generated`，并保存 `titleGenerationModelId` / `titleGeneratedAt`。
- 生成失败时保留 fallback 标题，只保存低敏 `titleGenerationErrorCode` / `titleGenerationModelId`；不弹出错误、不新增聊天消息、不触发桌宠动作。
- `src/chat/pet-chat-bootstrap.ts` 默认装配 title generator；凭据读取或 runner 创建失败会静默跳过该后台增强，不影响聊天窗口启动。

建议验证：

```bash
npx vitest run src/chat/conversation-title-generator.test.ts src/chat/pet-chat-app.test.ts src/chat/conversation-store.contract.test.ts src/chat/pet-chat-bootstrap.test.ts src/chat/conversation-tauri-sqlite-store.test.ts
npm run build
```

## 波次 4：产品收口与长期文档回填

状态：done（2026-06-02）。

目标：

- 将自动命名稳定为 AI 聊天产品能力。
- 把长期事实从 development 回填到 product / architecture / design。

建议改动：

- `docs/product/AI桌宠聊天产品说明.md`：补充聊天记录自动命名、手动重命名优先、失败 fallback 的产品语义。
- `docs/design/chat-window-ui-design.md`：补充会话栏标题状态、默认标题和自动标题的 UI 边界。
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 或后续聊天数据库边界文档：补充 title task 的低敏持久化和不进入 runtime event 的边界。
- `docs/architecture/ai/ai-provider-configuration.done.md` 或相关 AI 设置文档：补充 title task 模型配置为空时不运行 LLM 标题生成的边界。
- 如果 title source schema 已落地，更新 `docs/development/done/chat-database-foundation.md` 的后续能力说明。
- 本路线完成后移入 `docs/development/done/`，并更新 `docs/development/README.md`。

验收：

- [x] 长期产品、设计、架构文档均能解释自动标题当前事实。
- [x] development README 将本文从 Active 移入 Done。
- [x] 用户可见体验为：新会话先有可识别兜底标题；如果配置了 title task 模型，稍后可自动优化；手动标题不会被覆盖。

完成回填：

- `docs/product/AI桌宠聊天产品说明.md` 已补充会话自动命名的产品语义：首条消息 / 图片上下文兜底、可选 AI 标题优化、失败静默 fallback、手动标题权威。
- `docs/design/chat-window-ui-design.md` 已补充会话栏标题 UI 边界：只展示标题文本，不暴露 title source，不用徽标区分默认 / 兜底 / AI 标题，后台替换不弹 toast 或错误气泡。
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已补充 title task 不进入 runtime event stream、不新增聊天消息、不触发桌宠动作，并只保存低敏 session metadata。
- `docs/architecture/ai/ai-provider-configuration.done.md` 已补充 `titleTaskModel` 配置边界：默认不启用、不隐式复用主聊天模型、只保存连接 / 模型引用并继承被引用连接 route。
- `docs/development/done/chat-database-foundation.md` 已补充 title source schema 和 `ConversationStore.updateSessionTitle()` 条件写回事实。
- 本路线已移入 `docs/development/done/`，`docs/development/README.md` 已从 Active 移到 Done。

## 风险与注意事项

- 如果只做字符串判断 `未命名会话`，会误伤用户手动设置的同名标题；因此 Wave 1 必须落地标题来源状态。
- 标题 task 不能隐式复用当前聊天模型；必须由用户显式指定小模型 / task 模型，否则不发起 LLM 调用。
- 兼容 endpoint 可能不支持 JSON 或 system role；title prompt 和解析必须保守。
- 多窗口同时操作同一会话时，title result 写回需要以 updatedAt / title source / generation token 做最后确认。
- 图片附件和未来文档附件不能把原始路径或大 payload 输入标题 task。
- 自动标题不应成为聊天成功的依赖；即使完全关闭，也必须保留首条消息兜底和手动重命名。
