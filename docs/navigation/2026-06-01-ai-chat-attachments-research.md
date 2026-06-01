# AI Chat Attachments Research

> 类型：navigation research report
> 调查日期：2026-06-01
> 适用范围：评估 `z-pet` AI 聊天输入框 `+` 附件能力的产品形态、外部项目处理方式与当前代码改造边界
> 状态：research

## 结论摘要

成熟 AI 聊天产品里的 `+` / paperclip 附件入口通常不是一个简单文件选择器，而是一组按文件类型、模型能力和上下文策略分流的输入能力。

对 `z-pet` 来说，推荐路线是：**先做图片附件的原生多模态 MVP，再把文档附件拆成后续的文本抽取 / RAG 能力；不要一次性把任意文件直塞进 LLM 请求。**

原因：

- 当前聊天链路从 UI 到 AI Gateway 到 Tauri native adapter 都是 text-only，直接解禁按钮会让 UI 表现和真实能力不一致。
- 图片附件更符合“桌宠看见用户给它的图”的陪伴心智，且 OpenAI / Anthropic / Gemini 都有稳定的图片输入形态。
- 文档、代码、PDF、音频这类附件需要抽取、截断、索引、引用和隐私策略，复杂度更接近聊天数据库 / RAG 子系统，而不是 composer 小交互。
- 第一版应保持 AI Gateway 是唯一 provider 协议边界：UI 只表达 provider-neutral attachment parts，不拼 OpenAI / Anthropic / Gemini 私有 payload。

## 外部项目模式

### AI SDK

AI SDK UI 的 `useChat` 已把附件当作 message parts 的一部分处理。它支持把 `FileList` 或文件对象随消息发送，并在客户端渲染；其文档说明当前自动转成多模态 content parts 的主要是 `image/*` 和 `text/*`，其他类型需要应用手动处理。

对 `z-pet` 的启发：

- 消息不应继续只有 `content: string`，而应升级为 `parts` 或 `attachments + text` 的结构。
- UI draft、历史消息渲染和 provider request transform 应围绕同一个 provider-neutral part 模型。
- 自动支持范围要保守，第一版可以只开放 `image/png`、`image/jpeg`、`image/webp`。

来源：<https://ai-sdk.dev/docs/ai-sdk-ui/chatbot#attachments>

### Open WebUI

Open WebUI 把聊天附件和 RAG 明确分开。它的 RAG 文档说明，本地文档可先上传到 Workspace Documents，再通过 `#` 在聊天里引用；也支持拖入 chat input 的 one-off attachments，文件会被分块、embedding，并在聊天时检索相关片段注入上下文。它还区分 File Context 和 builtin tools：启用 File Context 时会自动做 RAG 注入，关闭时模型不会收到文件内容，除非通过工具按需查询。

对 `z-pet` 的启发：

- 文档附件不是“把文件发给模型”这么简单，而是有 chunk、embedding、检索、注入和重建索引问题。
- one-off chat file 和可复用 knowledge base 是不同产品对象。
- 附件是否进入模型上下文应是显式策略，不能只由文件是否存在隐式决定。

来源：<https://docs.openwebui.com/features/chat-conversations/rag/>、<https://docs.openwebui.com/getting-started/essentials/>

### LibreChat

LibreChat 将附件分成至少三类：Upload as Text、File Search / RAG、Standard Upload。Upload as Text 会检测 MIME type、抽取文本、按 token limit 截断，再把文本注入对话上下文；RAG 适合大型文件集合；Standard Upload 用于视觉模型看图片或 code interpreter 运行脚本。

对 `z-pet` 的启发：

- 同一个 `+` 入口背后可以是菜单，而不是单一路径。
- 文本抽取是一种低门槛能力，但必须有 token limit 与截断提示。
- 图片直传、文本注入、RAG 检索应在产品上分名，避免用户误以为所有附件都被模型“完整阅读”。

来源：<https://www.librechat.ai/docs/features/upload_as_text>

### Cherry Studio

Cherry Studio 文档把 Files 页面定义为集中管理与对话、绘图、知识库等相关的文件。也就是说，附件不是只挂在单条消息上，还会进入一个可管理的文件空间。

对 `z-pet` 的启发：

- 即使第一版只做 one-off 图片，也应为后续集中管理预留 attachment metadata，而不是只把 base64 塞进消息正文。
- 聊天附件和桌宠素材 asset store 不能混用；前者是用户对话上下文，后者是桌宠套组素材。

来源：<https://docs.cherry-ai.com/docs/en-us/cherry-studio/preview/files>

### OpenClaw 本地参考

本机 `local/reference/openclaw` 中没有发现一个可直接照搬到 `z-pet` 聊天输入框的通用附件 UI，但它的 channel / provider 代码体现了两个有价值的边界：

- channel 层会把 Discord、LINE、Google Chat 等平台附件转成各自 delivery path，而不是让核心 agent 直接理解每个平台原始附件。
- image / video generation provider 对输入图片数量、mime type、下载大小、私网 URL 等做明确限制。

对 `z-pet` 的启发：

- 附件处理需要独立 attachment ingestion / validation 层。
- 即使只支持本地文件，也要设置大小、数量、mime、尺寸和敏感路径边界。

本地参考入口：`local/reference/openclaw/docs/channels/discord.md`、`local/reference/openclaw/extensions/fal/*`

## Provider 多模态形态

### OpenAI Responses

OpenAI Responses 的图片输入使用 content parts：用户消息 `content` 可以同时包含 `input_text` 和 `input_image`。图片可以是 URL、base64 data URL，也可以先上传到 Files API，再在请求里传 `file_id`。

对 `z-pet` 的落点：

- OpenAI Responses adapter 应把 provider-neutral `text` / `image` parts 转成 `input_text` / `input_image`。
- 本地图片 MVP 更适合用 base64 data URL 直传，后续再评估 provider Files API，避免第一版引入跨 provider 远端文件生命周期。

来源：<https://developers.openai.com/api/docs/guides/images-vision>

### Anthropic Messages

Anthropic Vision 支持在 Messages API 的 user content 中混合 `image` content block 和 `text` block。图片来源可以是 base64、URL 或 Files API。文档也提醒，多轮对话如果每轮都重发 base64 图片，会增加 payload 和延迟；可复用图片适合走 Files API。

对 `z-pet` 的落点：

- Anthropic adapter 不能继续使用 `content: string`；需要 `content: Vec<AnthropicContentBlock>`。
- 历史重放时要决定：过去的图片是否继续进入模型上下文，还是仅保留可见历史。

来源：<https://docs.anthropic.com/en/docs/build-with-claude/vision>

### Gemini GenerateContent

Gemini 支持上传文件引用和 inline data 两种方式；同一请求可以混合文本、上传文件 URI 和 inline image bytes。

对 `z-pet` 的落点：

- Gemini adapter 应把图片 part 转成 `inlineData` 或上传后的 `fileData`。
- 与 OpenAI / Anthropic 一样，第一版可先走 inline base64，后续再抽象 provider file upload。

来源：<https://ai.google.dev/gemini-api/docs/image-understanding>

### OpenAI-compatible

OpenAI-compatible endpoint 的风险最大：即使接口形似 `/chat/completions` 或 `/responses`，模型是否支持 vision、是否接受 data URL、字段名是否兼容，都不能只由 provider id 推断。

对 `z-pet` 的落点：

- `supportsVision` 应成为 route-level / model-level 能力，不能只靠 provider-level 默认值。
- 如果当前 route 没有 vision capability，UI 应阻止发送图片或给出清楚提示。
- 自定义 endpoint 第一版可以默认不启用图片，除非用户或模型 metadata 显式标记支持。

## z-pet 当前状态

### UI

当前聊天 composer 已有附件按钮，但它是 disabled 占位：

- `src/chat/pet-chat-app.ts` 渲染 composer：`data-chat-composer`
- `src/chat/pet-chat-app.ts` 附件按钮：`data-chat-attach`，`disabled`，`aria-label="添加附件"`
- `docs/design/chat-window-ui-design.md` 也把附件描述为 disabled 占位

### 消息提交

当前提交链路是纯文本：

```text
textarea
  -> submitMessage()
  -> PetChatMessage { role, text, includeInAiHistory }
  -> persistMessageAppended()
  -> startReplyForSession()
  -> toAiMessages()
  -> { role, content: message.text }
  -> responder / AI Gateway
```

关键代码：

- `src/chat/pet-chat-app.ts`：`submitMessage`
- `src/chat/pet-chat-app.ts`：`toAiMessages`
- `src/chat/pet-chat-ai-responder.ts`：组装 system prompt 并调用 Gateway service

### Gateway / native adapter

当前 Gateway contract 明确是 text-only：

- `src/ai/ai-gateway.ts`：`AiTextOnlyChatMessage { role, content: string }`
- `src/ai/ai-gateway.ts`：`AiTextStreamRequest.messages`
- `src-tauri/src/commands/ai.rs`：Rust `AiTextOnlyChatMessage { role, content }`

Rust native adapter 也按纯文本构造各 provider payload：

- OpenAI Responses：`instructions + input: Vec<AiTextOnlyChatMessage>`
- OpenAI-compatible Chat Completions：`messages: Vec<AiTextOnlyChatMessage>`
- Anthropic：`AnthropicMessage { role, content: string }`
- Gemini：`parts: [{ text }]`

### 历史存储

当前聊天数据库只保存消息正文：

- `src/chat/conversation-store.ts`：`ConversationMessage.content: string`
- `src/chat/conversation-sqlite-schema.ts`：`chat_messages.content TEXT`
- `src-tauri/src/commands/chat_database.rs`：metadata sanitizer 只允许 provider / model / apiFormat / errorCode 这类低敏字段

这意味着附件不能只存在 UI draft 里；如果要做到可见历史、重试、分支、搜索和诊断一致，需要新增 attachment metadata / parts 存储。

### 已有文件工具不能直接复用

现有图片文件读取主要服务于图库和个性设置：

- `src/console/gallery-panel.ts` 使用 `FileReader.readAsDataURL`
- `src/console/traits-panel.ts` 使用头像上传逻辑
- `src/asset-store/*` 与 `src-tauri/src/commands/app_data_assets.rs` 面向桌宠素材 asset store，只支持 PNG/WebP、尺寸/大小限制和 app data asset URL

聊天附件不应直接写入桌宠素材 asset store。两者的数据归属不同：

- 聊天附件：用户对话上下文，本机私密数据，可能只属于某条消息或会话。
- 桌宠素材：套组 authoring 资源，可能进入导入导出和分享链路。

## 推荐第一版范围

### MVP：图片附件

第一版建议只开放图片：

- 支持 `image/png`、`image/jpeg`、`image/webp`
- 单条消息最多 4 张
- 单张原始文件建议上限 5 MB
- 读取后生成本地预览，发送前可移除
- 发送时如果图片尺寸过大，前端压缩到最长边 1600 或 2048 px
- 只在 route / model `supportsVision === true` 时允许发送
- 如果当前模型不支持图片，保留 draft 并提示用户切换支持视觉的模型

这版不做：

- PDF / Word / Excel / PPT
- 音频 / 视频
- provider Files API
- RAG / embedding / knowledge base
- 远端 URL 抓取
- 把附件导入桌宠素材库

### 数据模型建议

建议引入 provider-neutral content parts：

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

UI / store 可保留 `content` 作为搜索和预览文本，但真正发给 Gateway 的应是 `parts`。第一版为了降低迁移成本，可以：

- `chat_messages.content` 继续保存文本正文；
- 新增 `chat_attachments` 表保存消息附件 metadata 和本机 blob / data reference；
- `toAiMessages()` 改为根据可见消息重建 `parts`；
- 重试 / 分支时只带当前可见分支的附件。

### 存储建议

推荐不要把 base64 大字段放进 `chat_messages.content`。

更稳妥的结构：

```text
chat_messages
  id
  session_id
  content
  ...

chat_attachments
  id
  session_id
  message_id
  kind            image
  media_type
  display_name
  size_bytes
  width
  height
  storage_ref     app-local relative path or blob id
  created_at
```

附件原文件/压缩后文件放到 app local data 的聊天附件目录，例如：

```text
chat/attachments/<session-id>/<attachment-id>.<ext>
```

注意：数据库只保存相对 storage ref，不保存用户选择文件的绝对路径。

### Gateway 改造建议

把 `AiTextOnlyChatMessage` 扩展或并行新增为 `AiChatMessage`：

```text
Chat UI
  -> provider-neutral message parts
  -> AI Gateway
  -> route resolver checks supportsVision
  -> native adapter maps parts to provider payload
  -> application-level chat events stay unchanged
```

应用级输出事件可以暂时不变。附件是输入能力，不要求修改 `chat-started` / `chat-text-delta` / `chat-completed` 的 downstream contract。

需要为各 native route 增加 transform：

- OpenAI Responses：`text` -> `input_text`，`image` -> `input_image` data URL
- OpenAI-compatible Chat Completions：如果显式支持 vision，`content` 从 string 改成 parts array
- Anthropic Messages：`text` -> text block，`image` -> image source block
- Gemini：`text` -> text part，`image` -> inlineData part

### UI 建议

`+` 点击后建议先做小菜单，而不是直接打开文件 picker：

- 图片
- 后续灰显：文档

图片选择后在 composer 里显示缩略图 chips：

- 文件名
- 大小
- 移除按钮
- 不支持当前模型时显示轻量提示

发送按钮启用规则应从“文本非空”改为“文本非空或附件非空”，但第一版仍建议要求至少有文本或自动补一段默认文本，例如“请看看这张图片”。否则纯图片消息在不同 provider 上提示词质量不稳定。

## 风险与开放问题

- **历史上下文成本**：多轮对话是否每轮都重发历史图片？如果重发，payload 会迅速变大；如果不重发，模型可能看不到上下文中的旧图片。第一版建议只把最近 N 条含图片消息纳入 AI history，或者只把当前用户消息附件发给模型。
- **模型能力识别**：当前 provider catalog phase one 主要是 text streaming，`supportsVision` 还不是可靠运行事实。需要把 vision 能力落到 route/model 层。
- **OpenAI-compatible 差异**：兼容 endpoint 对图片字段支持差异很大，第一版应默认关闭，避免“看似支持但请求失败”。
- **隐私与导出**：聊天附件是本机私密聊天数据，不应随桌宠套组导出，也不应进入诊断摘要。
- **搜索与预览**：图片没有文本内容。搜索可以先只搜 message content，附件文件名只作为低敏 metadata 搜索；图片 OCR 留给后续文档/文本抽取能力。
- **错误恢复**：附件读取、压缩、写入 app data、provider 拒绝多模态都需要可恢复错误，不应导致消息丢失。

## 建议下一步

如果进入实现，建议拆成四波：

1. **数据与 UI draft**：新增附件 draft state、图片 picker、预览 chips、大小/类型/数量限制；不发送给 AI。
2. **聊天历史存储**：新增 `chat_attachments` typed API 和 native SQLite migration；消息历史能渲染图片附件。
3. **Gateway provider-neutral parts**：新增 `AiChatMessage` / `AiChatMessagePart`，保留 text-only 兼容测试。
4. **Provider adapters**：先接 OpenAI Responses + Gemini + Anthropic 的图片直传；OpenAI-compatible 默认保持 disabled，等模型能力配置稳定后再放开。

实现稳定后，应同步回填：

- `docs/product/AI桌宠聊天产品说明.md`：新增用户可见附件能力范围
- `docs/architecture/ai/ai-provider-integration.done.md`：新增 vision input route / provider transform 边界
- `docs/architecture/ai/ai-chat-runtime-events.done.md`：更新 text-only 当前事实和 Chat History Persistence 附件存储边界
- `docs/design/chat-window-ui-design.md`：把 `+` 从 disabled 占位更新为图片附件入口

