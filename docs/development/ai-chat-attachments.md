# AI Chat Attachments Roadmap

> 类型：development task plan
> 创建日期：2026-06-01
> 状态：done for current image-attachment scope（2026-06-02）
> 关联调研：`docs/navigation/2026-06-01-ai-chat-attachments-research.md`
> 关联长期文档：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-gateway.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/design/chat-window-ui-design.md`

## 背景

本路线启动时，AI 聊天输入框里的 `+` 附件按钮只是 disabled 占位。用户对这个入口的自然预期是：可以给 LLM 发送图片、文件或其他多模态上下文。

2026-06-01 的调研结论是：成熟 AI 聊天产品不会把附件当作“解禁按钮 + 文件选择器”处理，而是按文件类型、模型能力、上下文注入策略和隐私边界分流。对 `z-pet` 来说，第一版更适合先做图片附件：它最贴近“桌宠看见用户给它的图”的陪伴体验，也能在 OpenAI / Anthropic / Gemini 的稳定多模态输入能力上闭环。

路线完成后的当前代码事实：

- `src/chat/pet-chat-app.ts` 的 `data-chat-attach` 已成为图片选择入口。
- `PetChatMessage` / `ConversationMessage` 支持图片附件 metadata；Gateway 输入支持 provider-neutral text / image parts，同时保留 text-only adapter。
- `chat_messages.content TEXT` 仍只保存文本正文 / 搜索预览；图片 metadata 存在 `chat_attachments`，文件保存在 app local data 的聊天附件目录。
- `src/ai/ai-gateway.ts` 会按 native vision route 与 model `supportsVision` gate 图片输入；`src-tauri/src/commands/ai.rs` 会把 image parts 转成 OpenAI Responses、OpenAI chat-completions、Anthropic Messages 和 Gemini GenerateContent 的 provider payload。
- OpenAI-compatible endpoint 默认保守关闭图片，只有连接 / 模型 metadata 明确 `supportsVision` 时才允许发送。

因此，本路线目标不是一次性做通用文件系统，而是把图片附件从 UI、历史存储、provider-neutral Gateway contract 到 native provider transform 逐层打通，并为后续文档 / RAG 能力留下边界。

## 目标

- 让聊天 composer 的 `+` 成为可用的图片附件入口。
- 支持用户选择、预览、移除 PNG / JPEG / WebP 图片附件。
- 将图片附件作为聊天消息的一部分保存到本机聊天域，而不是塞进消息正文或桌宠素材库。
- 建立 provider-neutral message parts，使 UI 不拼各家 provider payload。
- 在支持 vision 的 route / model 上，把图片附件发送给模型。
- 在不支持 vision 的 route / model 上阻止发送并给出可恢复提示。
- 保持 AI Gateway、凭据边界、聊天历史和桌宠 runtime 的现有安全边界。

## 非目标

- 不在第一版支持 PDF、Word、Excel、PPT、音频、视频或任意二进制文件。
- 不在第一版实现 RAG、embedding、knowledge base、OCR 或文档全文检索。
- 不接入 provider Files API 或远端文件生命周期。
- 不抓取远端 URL，也不让模型访问用户本机路径。
- 不把聊天附件写入桌宠素材 asset store。
- 不让附件随 `.zpet` 套组导出。
- 不改变 AI 输出事件的下游 contract；附件是输入能力，`chat-started` / `chat-text-delta` / `chat-completed` 等事件可以保持现状。

## 设计原则

### 图片先行，文件后置

第一版只做图片附件。文档和代码文件看似也能“上传”，但背后需要文本抽取、截断、引用、索引、token budget 和隐私提示。它应作为后续文档/RAG路线，不塞进本次 MVP。

### Provider-neutral parts

聊天 UI 只产生应用级 message parts，例如 `text` 和 `image`。OpenAI Responses 的 `input_image`、Anthropic 的 image content block、Gemini 的 `inlineData` 都只能在 AI Gateway / native adapter 内部生成。

### 附件属于聊天域

聊天附件是用户对话上下文，不是桌宠套组素材。它应保存在 app local data 的聊天附件空间，由聊天数据库保存 metadata 和相对引用。数据库和诊断都不能保存用户选择文件的绝对路径。

### 能力驱动 UI

是否可发送图片必须由 route transport 与 model 的 vision capability 共同决定。OpenAI-compatible endpoint 尤其不能只因接口兼容就默认放开图片；AI SDK fallback 在第一版仍是 text-only adapter，不能因为模型 metadata 标记 vision 就放行图片。

### 低敏持久化

聊天数据库可以保存文件名、mime type、大小、尺寸和 app-local storage ref。禁止保存 API key、Authorization header、provider raw payload、本机绝对路径或可分享套组不应携带的私密上下文。

## 建议数据模型

Gateway 层建议新增或逐步替换为：

```ts
type AiChatMessagePart =
  | { type: "text"; text: string }
  | {
      type: "image";
      attachmentId: string;
      mediaType: "image/png" | "image/jpeg" | "image/webp";
      name: string;
      sizeBytes: number;
      width?: number;
      height?: number;
      dataUrl?: string;
    };

type AiChatMessage = {
  role: "system" | "user" | "assistant";
  parts: readonly AiChatMessagePart[];
};
```

聊天存储层建议保留 `chat_messages.content` 作为文本正文 / 搜索预览，并新增附件表：

```sql
CREATE TABLE chat_attachments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  media_type TEXT NOT NULL,
  display_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  storage_ref TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY(message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
);

CREATE INDEX idx_chat_attachments_message_id
  ON chat_attachments(message_id);
```

附件文件建议保存到 app local data：

```text
chat/attachments/<session-id>/<attachment-id>.<ext>
```

第一版可以保存压缩后的发送版本和小预览复用同一文件；如果后续需要原图保留，再扩展 `variant` 或 `original_storage_ref`。

## 限制建议

第一版默认限制：

- 支持类型：`image/png`、`image/jpeg`、`image/webp`
- 单条消息最多 4 张
- 单张原始文件最大 5 MB
- 压缩后最长边不超过 1600 或 2048 px
- 附件总大小超过限制时阻止发送
- 不保存用户选择文件的原始绝对路径
- 仅当前用户消息的图片默认进入 AI 请求；历史图片上下文是否重放由后续策略再扩展

## 波次 0：计划入轨与边界固定

状态：done（2026-06-01）。

目标：

- 将 AI chat attachments 从 navigation research 提升为 development 路线。
- 明确第一版只做图片附件。
- 明确聊天附件、桌宠素材 asset store、provider raw payload 和套组导出之间的边界。

验收：

- [x] 本文档进入 `docs/development/README.md` 的 Active 列表。
- [x] 调研来源保留在 `docs/navigation/2026-06-01-ai-chat-attachments-research.md`。

完成后回填：

- 暂不回填长期文档；等图片附件行为和数据 contract 落地后再同步 product / architecture / design。

## 波次 1：Composer 图片附件 Draft

状态：done（2026-06-01）。

目标：

- 解禁聊天 composer 的 `+`，先作为图片选择入口。
- 在发送前完成本地验证、预览、移除和 draft 状态管理。
- 暂不发送给 AI，也暂不持久化到 SQLite，以降低第一波风险。

建议改动：

- 在 `src/chat/pet-chat-app.ts` 增加 attachment draft state。
- 将 disabled `data-chat-attach` 改为可点击按钮；点击后打开隐藏 `<input type="file" accept="image/png,image/jpeg,image/webp" multiple>` 或小菜单后打开 picker。
- 新增图片读取 / 尺寸识别 / 压缩 helper，优先放在 `src/chat/` 下，不复用桌宠素材 asset store。
- composer 内显示缩略图 chips：预览、文件名、大小、移除按钮。
- 发送按钮启用条件从“文本非空”改为“文本非空或附件非空”；纯图片消息可自动补默认 prompt，或第一版要求输入文本。
- 不支持当前模型 vision 时，选择图片后显示轻量提示，并阻止发送。

代码入口：

- `src/chat/pet-chat-app.ts`
- `src/styles/chat.css`
- `src/ai/ai-settings-store.ts`
- `src/ai/ai-model-routing.ts`

验收：

- [x] 可以选择 1-4 张 PNG / JPEG / WebP 并看到预览。
- [x] 可以移除单张附件，draft 与 UI 同步。
- [x] 超类型、超数量、超大小会给出可恢复提示。
- [x] 当前模型不支持 vision 时不能发送图片，但不会丢失输入草稿。
- [x] Enter / submit / click send 行为不破坏现有纯文本聊天。
- [x] 单测覆盖 draft 验证和发送按钮启用规则。

完成说明：

- 已新增聊天专用图片附件 draft helper；第一波仅维护 composer draft，不写入 SQLite，不写入桌宠素材 asset store，不进入 AI Gateway payload。
- route / model vision gate 已接入模型 metadata 的 `supportsVision`，默认保守关闭；只有已拥有 image part provider transform 的 native route 才能放行图片，OpenAI-compatible 不因协议兼容自动放开图片。
- 纯图片发送在第一波仍落为默认文本提示；真实图片随消息发送、历史渲染与 provider transform 留给波次 2-4。

建议验证：

```bash
npx vitest run src/chat/pet-chat-app.test.ts
npm run build
```

## 波次 2：聊天附件持久化

状态：done（2026-06-02）。

目标：

- 新增聊天附件 metadata 与 app-local 文件存储。
- 让发送后的用户消息能在历史中渲染图片附件。
- 为重试、分支、搜索和后续 Gateway 发送提供稳定本机引用。

建议改动：

- 扩展 `ConversationStore` typed API：追加消息时可携带 attachment metadata，读取 session 时返回消息附件。
- 新增 SQLite migration：`chat_attachments` 表与索引。
- 在 Rust `chat_database` command 中实现附件 metadata CRUD，并严格 sanitize。
- 新增 native command 或聊天专用 app data driver 保存附件文件；数据库只保存相对 `storage_ref`。
- `hydrateConversationSession()` / `renderMessage()` 支持渲染用户消息附件。
- 删除会话 / 删除消息时清理附件文件；如果第一版清理失败，至少记录低敏诊断并不阻断 UI。

代码入口：

- `src/chat/conversation-store.ts`
- `src/chat/conversation-memory-store.ts`
- `src/chat/conversation-tauri-sqlite-store.ts`
- `src/chat/conversation-sqlite-schema.ts`
- `src-tauri/src/commands/chat_database.rs`
- 新增聊天附件文件 driver / command

验收：

- [x] 发送带图片的消息后，重开聊天窗口仍能看到附件。
- [x] `chat_messages.content` 仍只保存文本，不保存 base64 图片。
- [x] `chat_attachments.storage_ref` 是 app-local 相对引用，不是用户原始绝对路径。
- [x] 删除会话时附件 metadata 被清理，附件文件有清理策略。
- [x] localStorage v1 迁移不受新 schema 影响。
- [x] Memory store 和 SQLite store 通过同一组 conversation contract tests。

当前完成说明（2026-06-01）：

- 已扩展 `ConversationMessage.attachments` 与 `AppendMessageInput.attachments`，Memory store、localStorage history adapter 与 Tauri SQLite adapter 共享同一组 contract tests。
- SQLite schema 已升到 v3，新增 `chat_attachments` 表；Rust command 会在追加消息时同事务写入附件 metadata，并在读取 session / message 时返回附件列表。
- 原生 SQLite 侧会 sanitize 附件类型、尺寸、显示名和 `storage_ref`；`chat_messages.content` 不保存 base64，`chat_attachments.storage_ref` 不保存用户原始绝对路径。
- 聊天窗口发送图片后会把 draft 转成用户消息附件并在当前消息历史中渲染缩略图；纯文本 AI payload 仍保持现状。

补充完成说明（2026-06-02）：

- 已新增聊天专用 app-local 文件写入 / 读取 driver 与 Tauri command，把发送版图片从 draft data URL 落到 `chat/attachments/<session-id>/<attachment-id>.<ext>`；数据库追加消息时只接收相对 `storage_ref`，不再持久化 `dataUrl`。
- `mountDefaultPetChatApp()` 在 Tauri 环境中自动接入聊天附件 storage，`hydrateConversationSession()` 路径会按 `storage_ref` 解析可显示图片 src，重开聊天窗口后仍能渲染附件。
- 删除会话时会先清理 SQLite metadata，再尝试删除该会话的 app-local 附件目录；清理失败不阻断 UI。当前尚未实现独立“删除单条消息”表面，若后续新增该能力，需要同步补消息级附件文件清理。

建议验证：

```bash
npx vitest run src/chat/conversation-store.contract.test.ts src/chat/conversation-tauri-sqlite-store.test.ts src/chat/pet-chat-app.test.ts
npm run build
```

## 波次 3：Provider-neutral Message Parts

状态：done（2026-06-02）。

目标：

- 将 AI Gateway 输入从 text-only 扩展到 provider-neutral parts。
- 保留纯文本路径兼容，避免一次性改穿所有 provider runner。
- 当前波次只完成 contract 和转换，不要求真实 provider vision 请求全部打通。

建议改动：

- 新增 `AiChatMessage` / `AiChatMessagePart`，或将 `AiTextOnlyChatMessage` 迁移为兼容 wrapper。
- `toAiMessages()` 根据可见消息和附件 metadata 构造 parts。
- `pet-chat-ai-responder.ts` 继续负责追加 system prompt；system prompt 只含 text part。
- `streamAiTextChat()` 或新增 `streamAiChat()` 接收 parts，并在 route 不支持 vision 时返回 `unsupported-capability`。
- 保留 `AiTextOnlyChatMessage` adapter，供未迁移测试和纯文本 runner 使用。
- 更新 model routing，明确 vision capability 的事实来源。

代码入口：

- `src/ai/ai-gateway.ts`
- `src/ai/ai-gateway-service.ts`
- `src/chat/pet-chat-ai-responder.ts`
- `src/chat/pet-chat-app.ts`
- `src/ai/ai-model-routing.ts`
- `src/ai/ai-provider-catalog.ts`

验收：

- [x] 纯文本聊天仍走原路径，行为不变。
- [x] 带图片消息能进入 Gateway 的 provider-neutral parts。
- [x] route / model 不支持 vision 时，Gateway 返回脱敏 `unsupported-capability`，UI 显示可恢复提示。
- [x] 单测覆盖 text-only compatibility、image parts validation、vision capability gate。

完成说明：

- 已新增 `AiChatMessagePart` / `AiChatMessage` provider-neutral contract，并保留 `AiTextOnlyChatMessage` 与 text-only adapter 供 SDK fallback 和旧测试继续使用。
- 聊天窗口会把当前可见链路中当前用户消息的图片附件转成 image parts；历史图片默认不重放进模型上下文，避免第一版扩大 token 与隐私边界。
- Gateway 会在 route transport / model 不支持 vision 或 image part 不合法时，在 provider 调用前返回脱敏 `unsupported-capability`；事件本身不携带 base64、provider payload 或本机路径。

建议验证：

```bash
npx vitest run src/ai/ai-gateway.test.ts src/ai/ai-gateway-service.test.ts src/chat/pet-chat-ai-responder.test.ts src/chat/pet-chat-app.test.ts
npm run build
```

## 波次 4：Native Provider 图片输入

状态：done（2026-06-02）。

目标：

- 在 Tauri native adapter 中把 provider-neutral image parts 转成各 provider payload。
- 第一版优先打通 OpenAI Responses、Anthropic Messages、Gemini GenerateContent。
- OpenAI-compatible 继续默认关闭图片，除非 route / model 显式支持。

建议改动：

- Rust 侧新增 `AiChatMessage` / `AiChatMessagePart` 反序列化结构。
- OpenAI Responses：`text` -> `input_text`，`image` -> `input_image` data URL。
- Anthropic Messages：`text` -> text content block，`image` -> base64 image source block。
- Gemini：`text` -> text part，`image` -> inlineData part。
- Chat Completions：仅在明确 vision support 时把 `content` 从 string 改为 parts array。
- 请求前按 provider 限制再次校验 mime、大小、数量，避免只依赖 UI。
- provider 拒绝多模态时映射为 `unsupported-capability` 或更具体的脱敏错误类别。

代码入口：

- `src/ai/ai-tauri-text-chat-runner.ts`
- `src-tauri/src/commands/ai.rs`
- `src/ai/ai-sdk-text-stream-runner.ts`（如果 SDK fallback 同步支持）
- `src/ai/ai-model-routing.ts`

验收：

- [x] 支持 vision 的 OpenAI Responses route 能收到图片并返回文本。
- [x] 支持 vision 的 Anthropic route 能收到图片并返回文本。
- [x] 支持 vision 的 Gemini route 能收到图片并返回文本。
- [x] 不支持 vision 的 route 不会发出含图片 provider payload。
- [x] provider raw payload、base64 图片和本机路径不进入聊天诊断、action event 或普通错误消息。
- [x] Rust 单测覆盖各 provider payload transform。

完成说明：

- Rust native command 已扩展反序列化 provider-neutral text / image parts，并在请求前二次校验图片 mime、data URL、附件 id、显示名和大小。
- OpenAI Responses 输出 `input_text` / `input_image`；OpenAI chat-completions 在含图片时输出 content parts array；Anthropic Messages 输出 text / image content blocks；Gemini GenerateContent 输出 text / `inlineData` parts。
- TypeScript Tauri runner 会把 provider-neutral parts 原样传给 `ai_complete_text_chat`，仍不通过 command args 传 API key。
- AI SDK fallback 仍保持 text-only adapter，不声明 vision capability，避免图片 part 被降级为纯文本后静默丢失。

建议验证：

```bash
npx vitest run src/ai/ai-tauri-text-chat-runner.test.ts src/ai/ai-model-routing.test.ts
npm test
npm run build
```

## 波次 5：端到端 UX 与回填

状态：done（2026-06-02）。

目标：

- 将图片附件从“工程可用”收口为“产品可用”。
- 完成 Playwright / in-app browser 视觉验证和文档回填。
- 明确后续文档 / RAG 附件路线是否另开 development 文档。

建议改动：

- 完善 composer 空间、缩略图尺寸、错误提示、模型切换后的附件状态。
- 增加用户可理解的模型能力提示：当前模型能不能看图。
- 增加最小端到端测试或手动验证脚本：选择图片 -> 发送 -> 模型回复 -> 历史可见。
- 根据实现事实更新长期文档。

验收：

- [x] 图片附件在桌面和窄窗口下不遮挡输入框、发送按钮或 provider/model chip。
- [x] 模型不支持 vision、附件读取失败、provider 拒绝图片时都有清楚恢复路径。
- [x] 历史消息、重试、分支切换不丢附件 UI。
- [x] `npm test` 与 `npm run build` 通过。
- [x] 长期 product / architecture / design 文档已回填。

完成后回填：

- `docs/product/AI桌宠聊天产品说明.md`：新增图片附件用户能力与非范围。
- `docs/architecture/ai/ai-provider-integration.done.md`：新增 vision input route / provider transform 边界。
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：更新 text-only 当前事实与附件存储边界。
- `docs/architecture/ai/ai-gateway.done.md`：更新 Gateway 输入 contract。
- `docs/design/chat-window-ui-design.md`：把 `+` 从 disabled 占位更新为图片附件入口。
- 本文档状态改为 done for current scope；后续文档 / RAG 附件路线另开 development 文档。

## 风险与后续问题

- **历史图片重放策略**：第一版建议只把当前用户消息图片发给模型；后续再决定是否把最近 N 张历史图加入上下文。
- **模型能力来源**：`supportsVision` 必须从 provider / route / model metadata 稳定获得，不能只靠 provider id。
- **OpenAI-compatible 差异**：兼容 endpoint 的 vision 支持差异很大，默认关闭更稳。
- **附件清理**：SQLite metadata 与 app data 文件清理要一致；失败时需要可诊断但不阻断用户。
- **隐私边界**：聊天附件不随套组导出，不进入 provider 之外的日志、诊断或 action events。
- **后续文档附件**：文档附件应另开“文本抽取 / RAG / 引用”路线，而不是追加到图片 MVP 里膨胀。
