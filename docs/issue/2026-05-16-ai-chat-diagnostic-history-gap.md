# AI Chat Diagnostic History Gap Issue

> 状态：done（2026-06-02：Phase 1/2/3 已完成）
> 日期：2026-05-16
> 关联架构：`docs/architecture/ai/ai-gateway.done.md`、`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md`
> 触发场景：ICU / OpenAI-compatible 配置在聊天窗口失败时，历史记录只显示“当前 AI 连接设置没有通过验证”，无法从本机聊天历史判断真实失败原因

## 背景

排查 ICU OpenAI-compatible endpoint 时，控制台 AI 设置、`~/.zpet/credentials.json`、WebKit `localStorage` 中的 AI settings 以及实际 `/v1/responses` 请求形态都可能参与问题。

当前聊天窗口失败后，用户只能看到面向产品的错误文案：

```text
当前 AI 连接设置没有通过验证，请检查后再试。
```

这条文案来自 `invalid-credential` 的用户可见映射，但它不足以区分：

- 聊天窗口是否读取到了最新 `z-pet.ai-settings.v1`；
- 本机 credential store 是否读取到了 `~/.zpet/credentials.json`；
- 实际 provider / model / baseURL / apiFormat 是什么；
- native command 返回的是 `invalid-credential`、`model-unavailable`、`unsupported-capability` 还是其他错误；
- 失败发生在连接测试、聊天请求构造、provider HTTP 状态映射，还是 stream 解析。

## 当前观察

2026-06-02 回填：当前 `chat-failed` event 已能携带 `messageId`、`providerId`、`modelId`、`apiFormat`、`error` 与 `diagnosticSummary` 低敏字段。聊天 UI 在持久化 assistant failure message 时会写入 `{ errorCode, providerId, modelId, apiFormat, endpointKind, baseURLOrigin, credentialSource, statusCode, failureStage }` metadata，`ConversationStore.getAiFailureDiagnostics()` 与 native `chat_get_ai_failure_diagnostics` 可按这些字段聚合失败摘要。失败消息仍标记为 `includeInAiHistory: false`，不会进入后续模型上下文。

本机聊天历史保存在 WebKit localStorage：

```text
z-pet.chat-history.v1
```

读取最近失败会话时可以看到：

- 用户消息：`你好`
- assistant 失败消息：`当前 AI 连接设置没有通过验证，请检查后再试。`
- `includeInAiHistory: false`
- `metadata: null`

这曾说明产品聊天记录只保留了用户可见的失败文案，没有保留可排障的脱敏诊断。Phase 1 落地后，新失败消息会进入 SQLite / ConversationStore 的低敏 metadata；旧 localStorage 历史仍可能没有这些字段，迁移逻辑保持兼容。

代码层已经有一层 metadata 结构：

```ts
type PetChatHistoryMessageMetadata = {
  provider?: string;
  model?: string;
  errorCode?: string;
};
```

但当前 `chat-failed` 分支只调用：

```ts
pushAssistantMessage(session, ERROR_MESSAGES[event.error], false)
```

没有把 provider、model、apiFormat、baseURL、statusCode 或 credential source 写入历史。

## 影响

当用户报告“配置绝对可用但聊天失败”时，开发者无法直接从聊天历史判断：

- 是不是使用了旧的 provider setting；
- 是不是 active configuration 与聊天窗口读到的 snapshot 不一致；
- 是不是凭据文件存在但 renderer credential store 没加载到；
- 是不是 native command 的 HTTP 状态分类把 400/401/403 归到了不准确的错误类别；
- 是不是 provider 要求某个请求字段，例如 Responses API 的顶层 `instructions`。

这会导致排查依赖临时脚本、手动读取 WebKit SQLite、手动复现 provider 请求，且每次失败后都缺少稳定证据链。

## 正确目标

聊天失败仍应展示面向用户的简洁文案，但历史记录或本机诊断记录应保留脱敏排障信息。

建议至少记录：

- `providerId`
- `modelId`
- `apiFormat`
- redacted `baseURL` 或 origin
- `errorKind`
- `statusCode`
- `credentialSource`
- `endpointKind`
- 失败发生阶段，例如 `connection-test`、`chat-request`、`stream-parse`

禁止记录：

- API key、token 或 Authorization header
- provider 原始 response body
- 完整请求 payload
- 用户未发送给模型的本机私密数据
- 包含 secret 的 URL

## 建议修复方向

### Phase 1：把 chat-failed 元数据写入聊天历史

状态：done（2026-06-01）。

扩展 `AiChatFailedEvent` 或在 `PetChatResponder` 层补齐当前连接上下文，让 `chat-failed` 分支写入脱敏 metadata。

最小可行字段：

```ts
metadata: {
  provider: providerId,
  model: modelId,
  errorCode: event.error,
}
```

如果能安全传递更多诊断，继续增加：

```ts
metadata: {
  provider,
  model,
  apiFormat,
  baseURL,
  errorCode,
  statusCode,
  credentialSource,
  endpointKind,
}
```

### Phase 2：让 native chat failure 返回统一诊断摘要

状态：done（2026-06-02）。

native text chat runner 在失败时会返回 provider-neutral diagnostic summary，再由 AI Gateway 转成 `chat-failed` event 和聊天历史低敏 metadata。

这份 summary 应与连接测试诊断共享字段和脱敏规则，避免聊天和连接测试各自发明一套错误信息。

### Phase 3：提供本机诊断查看入口

状态：done（2026-06-02）。

控制台 AI 设置页会展示“最近聊天失败诊断”，内容来自本机聊天失败 metadata 聚合。入口支持复制脱敏 JSON；暂无失败时显示空态，旧历史或 metadata 不完整时显示“缺少详细诊断”的兼容提示。

诊断导出 JSON 的 `chatFailures` 分组继续复用同一批低敏字段。

这个入口只面向排障，不应把原始 provider body 暴露到普通聊天 UI。

## 验收标准

- [x] 聊天失败后，`ConversationStore` 中对应 assistant failure message 至少包含 provider、model、apiFormat 和 errorCode。
- [x] 如果失败来自 native provider route，metadata 能表达 apiFormat、endpointKind、credentialSource、statusCode、failureStage 和 redacted baseURL origin。
- [x] 历史记录和 UI 中不出现 API key、Authorization header 或 provider 原始 body。
- [x] 现有聊天历史迁移保持兼容；旧消息没有 metadata 时仍能正常渲染。
- [x] 测试覆盖 `chat-failed` 写入 metadata，且失败消息不进入后续 AI history。
- [x] native provider route 的 endpointKind、credentialSource 和 redacted baseURL origin 已由 provider-neutral diagnostic summary 支持。
- [x] 控制台 AI 设置页能展示并复制最近失败诊断；复制内容不包含 key、Authorization、完整 URL query 或 provider 原始 body。

## 排查提示

在该问题修复前，排查 AI 聊天失败需要分别检查：

1. `~/.zpet/credentials.json` 中 provider key 是否存在且字段为 `type: "apiKey"`。
2. WebKit localStorage 的 `z-pet.ai-settings.v1` 是否包含当前 active configuration。
3. 聊天窗口是否重启并重新读取 localStorage。
4. native command 的 provider route 是否与设置页一致。
5. 实际 endpoint 是否需要额外请求字段，例如 Responses API 顶层 `instructions`。
