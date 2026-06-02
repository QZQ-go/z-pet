# AI Chat Conversation Auto Title Research

> 类型：navigation research report
> 调查日期：2026-06-02
> 适用范围：评估成熟 AI 聊天产品如何处理聊天记录自动命名，并判断 `z-pet` 当前缺口与后续路线
> 状态：research

## 结论摘要

`z-pet` 当前有会话标题字段、手动重命名、搜索与 SQLite 持久化，但没有真正的“聊天记录自动命名”链路。当前标题主要来自两层 fallback：

- UI 展示时，如果 `session.title` 为空，则用首条用户消息截断；
- 持久化创建会话时，如果没有用户消息，则写入 `未命名会话`。

这会形成截图里的典型问题：空会话先被创建并落库为 `未命名会话` 后，后续首条用户消息只追加消息，不会再触发 `renameSession()` 或 LLM title task，因此侧栏会堆出很多 `未命名会话`。

外部产品和开源客户端的共识是：会话标题不是聊天主回复的一部分，而是一个低优先级、可失败、可重试的后台任务。成熟形态通常包含：

- 新会话先显示临时标题或默认标题；
- 首轮用户消息和 assistant 回复完成后，异步生成短标题；
- 生成失败不阻断聊天，保留默认标题或用户可手动重命名；
- 一旦用户手动重命名，自动标题不应覆盖用户标题；
- 标题生成使用独立 prompt、独立 task model 或当前模型的轻量副任务；
- 标题参与会话搜索和历史列表排序，但不携带 provider 原始 payload 或敏感信息。

对 `z-pet` 来说，推荐分两步补齐：

1. 先补确定性兜底：当首条用户消息进入一个仍为 `未命名会话` 的会话时，把标题更新为首条用户消息截断，立即消除空标题堆积。
2. 再补异步 LLM 自动标题：在首轮 assistant 完成后，用独立 title task 生成更好的短标题；任务失败不影响聊天，且不覆盖手动标题。

## 调查来源

本次调查结合当前 `z-pet` 源码、既有 navigation 文档、本机参考项目与公开文档。

当前仓库：

- `src/chat/pet-chat-app.ts`
- `src/chat/conversation-store.ts`
- `src/chat/conversation-memory-store.ts`
- `src/chat/conversation-sqlite-schema.ts`
- `src-tauri/src/commands/chat_database.rs`
- `docs/development/done/chat-database-foundation.md`
- `docs/product/AI桌宠聊天产品说明.md`
- `docs/design/chat-window-ui-design.md`

外部公开资料：

- Open WebUI Environment Variable Configuration：`https://docs.openwebui.com/getting-started/env-configuration/`
- LibreChat Custom Endpoint Object Structure：`https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/custom_endpoint`
- LibreChat Azure OpenAI Configuration：`https://www.librechat.ai/docs/configuration/azure`
- LibreChat vLLM Configuration：`https://www.librechat.ai/docs/configuration/librechat_yaml/ai_endpoints/vllm`
- LobeChat / DeepWiki Session and Topic Management：`https://deepwiki.com/lobehub/lobe-chat/4.3-model-list-customization`
- LobeChat Topic Usage Guide：`https://lobehub.com/ko/docs/usage/agents/topics`
- ChatGPT Help：`https://help.openai.com/en/articles/10056348-how-do-i-search-my-chat-history-in-chatgpt`
- ChatGPT Delete / Archive Help：`https://help.openai.com/en/articles/8809935-how-to-delete-and-archive-chats-in-chatgpt`
- Anthropic Help：`https://support.anthropic.com/en/articles/8230524-how-can-i-delete-or-rename-a-conversation`
- Gemini Apps Help：`https://support.google.com/gemini/answer/13666746`

本机参考：

- `local/reference/opencode/internal/llm/prompt/title.go`
- `local/reference/opencode/internal/llm/agent/agent.go`

## 标的产品模式

### ChatGPT

OpenAI 公开帮助文档没有描述普通单人聊天的自动标题生成算法，但它把聊天历史的搜索范围明确为“conversation title and content”，说明标题是历史检索的一等字段。删除、归档文档也以 chat title 作为侧栏管理对象。

公开文档能确认的产品边界是：

- 会话标题进入历史搜索；
- 会话管理入口围绕标题展开；
- 群聊支持手动 rename，并会让参与者看到命名变化。

对 `z-pet` 的启发不是照搬 ChatGPT 的不可见算法，而是把“标题参与搜索与历史定位”当成正式产品能力。自动命名失败时，用户仍应能靠内容搜索找到会话。

### Claude

Anthropic 帮助文档说明 Claude 会话可以从聊天顶部的会话名称入口进行删除或重命名。公开文档同样没有描述自动标题算法。

对 `z-pet` 的启发是：手动重命名必须保留为稳定兜底，并且应在产品语义上高于自动标题。自动标题只是帮助整理历史，不是用户标题的最终权威。

### Gemini

Google Gemini Apps 帮助文档把最近聊天管理定义为 pin、rename、delete 和 search。用户可以在侧栏重命名聊天；搜索、置顶和删除都围绕近期聊天列表展开。

对 `z-pet` 的启发是：自动标题不应孤立存在。成熟聊天记录体验至少还需要：

- 搜索标题和内容；
- 手动重命名；
- 删除确认；
- 后续可考虑 pin / archive，但这不是本轮标题缺口的核心。

### Open WebUI

Open WebUI 公开配置直接包含标题生成开关和任务模型：

- `ENABLE_TITLE_GENERATION` 默认开启，用于启用或禁用 chat title generation；
- `TASK_MODEL` / `TASK_MODEL_EXTERNAL` 可作为 title 和 web search query generation 等任务的默认模型；
- `TITLE_GENERATION_PROMPT_TEMPLATE` 是独立 prompt，默认要求基于 chat history 生成简洁标题，并以 JSON `{ "title": "..." }` 输出。

这说明 Open WebUI 把标题生成视为一个可配置的 task，而不是把主聊天回复顺手截断成标题。它还把 title task 和 follow-up task 放在同一类后台任务体系里。

对 `z-pet` 的启发：

- 标题生成应有独立 prompt 和输出解析；
- task 可以使用当前连接，也可以后续支持独立轻量模型；
- 是否启用标题生成可以是产品/高级设置，但 MVP 可以默认启用；
- 标题 task 的输入应只包含必要的可见聊天文本，不应包含附件原始路径、provider raw payload 或凭据。

### LibreChat

LibreChat 的配置文档把自动标题做成 endpoint-level 能力。自定义 endpoint 可配置：

- `titleConvo`：是否启用 conversation title generation；
- `titleMethod`：使用普通 completion、structured output 或 legacy functions；
- `titleModel`：标题生成模型，可设为 `current_model`；
- `titlePrompt`：标题 prompt，要求包含 `{convo}`；
- `titlePromptTemplate`：格式化 conversation 内容。

Azure、Bedrock、vLLM 等文档也都把 `titleModel` / `titleMethod` / `titlePrompt` 作为共享或 endpoint 相关设置处理。部分本地模型场景还需要 `titleMessageRole`，因为某些本地模型不接受 system role。

对 `z-pet` 的启发：

- 标题生成可能受 provider / model 能力影响；
- structured output 可作为增强，但 completion 兜底更通用；
- 自定义 OpenAI-compatible endpoint 不一定支持默认标题模型，失败时应安静回退；
- 对本地或兼容模型，title request 的 role、prompt 和 JSON 解析都要保持保守。

### LobeChat

LobeChat 使用 Topic 管理一段会话上下文。公开用法文档说明用户可以保存 topic、从 topic list 切换、收藏、重命名或删除。DeepWiki 对源码的索引显示其 Topic 创建流程是：

1. 先用默认标题创建 topic；
2. 绑定当前 active messages；
3. 异步调用 AI-powered title generation；
4. 使用 `chainSummaryTitle()` prompt 生成标题；
5. 标题生成过程中可显示 loading state；
6. 完成后更新 topic title。

对 `z-pet` 的启发：

- 自动标题适合异步化，不阻塞保存消息；
- 默认标题和 loading title 是不同状态；
- 标题生成可以在消息已有稳定 id 后再执行；
- 自动生成的标题可以通过同一个 update/rename store API 写回。

### Cherry Studio

当前本机 Cherry Studio 调查副本没有直接命中“自动标题生成”的清晰链路。本轮不把它作为自动标题模式证据，只沿用已有 Cherry Studio 调查的更大结论：成熟桌面聊天应用会把会话、话题、消息块、搜索和数据库持久化作为一个系统来做。

对 `z-pet` 的启发是：自动命名不应绕过 `ConversationStore`，而应作为聊天域 typed API 上的一条领域操作。

### OpenCode 本机参考

本机 `local/reference/opencode` 中有一个很贴近 `z-pet` 可借鉴的实现：

- 只在 coder agent 上创建 title provider；
- 处理首条消息时，如果该 session 还没有消息，则异步启动 `generateTitle()`；
- title prompt 基于用户第一条消息生成不超过 50 字符的一行短标题；
- 生成失败只写日志，不影响主请求；
- 生成成功后保存 session title。

这条参考特别适合 `z-pet` 的第一版工程形态：首轮聊天继续走主 responder，标题生成作为旁路任务，失败不打扰用户。

## z-pet 当前状态

### 已有能力

`z-pet` 当前已经具备自动标题需要的基础设施：

- `ConversationSession.title` 是稳定字段；
- `ConversationStore.createSession()` 和 `ConversationStore.renameSession()` 已存在；
- SQLite `chat_sessions.title TEXT NOT NULL` 已落地；
- 手动重命名 UI 已存在；
- 会话搜索会覆盖标题、预览和消息文本；
- 历史列表按更新时间排序；
- 旧 localStorage 迁移会保留 session title。

### 缺失能力

当前缺失的是“标题生成/修正任务”本身：

- 没有 `generateConversationTitle` 或类似领域函数；
- 没有 title task prompt；
- 没有从首条用户消息或首轮 assistant 完成后触发 `renameSession()` 的自动路径；
- 没有区分 `user-renamed` 与 `auto-generated` 的标题来源；
- 没有标题生成失败、取消、过期、并发或幂等策略；
- 没有防止自动标题覆盖用户手动标题的状态标记。

### 现有问题路径

当前 `pet-chat-app.ts` 的标题逻辑大致是：

- `getSessionTitle()`：展示时优先 `session.title`，否则用首条用户消息截断，空会话显示 `当前会话` 或 `未命名会话`；
- `getPersistedSessionTitle()`：落库时优先 `session.title`，否则用首条用户消息截断，空会话写 `未命名会话`；
- `createSession()` 创建内存空会话时没有 title；
- 新建空会话如果立即被 `persistSessionCreated()` 写入 store，会固化为 `未命名会话`；
- 后续用户消息追加时，现有逻辑不会因为首条用户消息到来而自动 `renameSession()`。

所以当前不是“标题字段缺失”，而是“自动标题状态机缺失”。

## 路线判断

### Wave 1：确定性兜底

目标是先消除截图里一排 `未命名会话` 的产品尴尬。

建议规则：

- 当会话标题为空、`当前会话`、`未命名会话` 或仍处于系统默认标题状态；
- 且该会话收到首条用户消息；
- 且用户没有手动重命名；
- 则立刻把标题更新为首条用户消息的短截断。

这一步不需要额外 LLM 调用，能最快修掉当前体验缺口。

需要注意：如果只靠字符串判断 `未命名会话`，未来多语言和用户手动改成同名会有歧义。更稳妥的是后续给 session 增加标题来源 metadata。

### Wave 2：异步 LLM 自动标题

目标是从“首条消息截断”升级为真正的会话摘要标题。

建议触发时机：

- 新会话首条 assistant 回复完成后触发；
- 若 assistant 失败，可以只用首条用户消息生成，或跳过等待下一轮；
- 如果用户在生成完成前手动重命名，自动结果丢弃；
- 如果会话已经有自动标题，可在前 2-3 轮内允许再生成一次，之后不自动覆盖。

建议输入：

- 当前会话可见链路的最近 1-2 对 user / assistant 文本；
- 不输入 API key、provider raw payload、完整 trace、附件原始路径；
- 图片消息只输入用户文本和可选低敏附件描述，例如 `[图片: 2 张]`。

建议输出约束：

- 中文标题优先 4-12 个汉字，英文标题优先 3-6 words；
- 一行；
- 不要引号、换行、Markdown；
- 不要把“和桌宠聊天”“主人你好”等泛化寒暄作为标题；
- 解析失败时 fallback 到确定性截断标题。

### Wave 3：标题状态与配置

当自动标题成为稳定能力后，建议补 session-level 标题状态：

```ts
type ConversationSessionTitleSource =
  | "default"
  | "first-user-message"
  | "ai-generated"
  | "user-renamed";
```

可选字段：

- `titleGeneratedAt`
- `titleGenerationModelId`
- `titleGenerationFailedAt`
- `titleGenerationErrorCode`

这些字段应保持低敏，不记录完整 prompt 或 provider response。

## 对 z-pet 的推荐产品定义

自动命名在 `z-pet` 中应服务于“陪伴记录容易找回”，而不是把聊天窗口变成复杂知识管理系统。

推荐产品语义：

- 新建空会话可短暂显示 `当前会话`；
- 用户发送首条消息后，侧栏应尽快出现一个可识别标题；
- 首轮 AI 回复完成后，标题可以被 AI 优化为更自然的短标题；
- 用户手动重命名后，应用永远不再自动覆盖该标题；
- 标题生成失败时，不显示错误弹窗，只保留兜底标题；
- 搜索继续覆盖标题、预览和消息文本；
- 自动标题只保存脱敏短文本，不保存标题生成原始请求/响应。

## 后续建议

如果进入实现，建议先补 development 文档或直接开一个小切片：

1. 修复首条用户消息进入默认标题会话时不更新标题的问题；
2. 增加标题来源判断，避免覆盖用户手动标题；
3. 增加异步 `ConversationTitleGenerator`，从 AI Gateway 或 responder-adjacent task 调用；
4. 给 title task 增加 tests：空会话、首条消息、手动重命名保护、生成失败 fallback、切换会话后的过期写回防护；
5. 稳定后回填 `docs/product/AI桌宠聊天产品说明.md` 和 `docs/architecture/ai/ai-chat-runtime-events.done.md`。

