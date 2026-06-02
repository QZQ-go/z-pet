# AI Chat Image Request Route Diagnostics Gap

> 状态：closed
> 首次记录：2026-06-02
> 关闭时间：2026-06-02
> 触发场景：聊天窗口发送图片附件后，图片预览正常，但 assistant 返回“当前模型还不支持这类聊天请求。”

## 现象

用户在聊天窗口通过 ICU 这类自定义 OpenAI-compatible 连接发送图片附件，消息气泡已经能正常展示图片预览、文件名、大小和尺寸，但随后 assistant 失败消息显示：

```text
当前模型还不支持这类聊天请求。
```

这说明 UI 附件选择和即时预览链路已经至少部分可用，但当前日志无法判断失败来自哪一跳：

- Chat UI 是否向 responder 传入了 image part；
- image part 是否带有合法 `dataUrl`；
- AI Gateway 解析出的 route 是否 `vision: true`；
- Gateway 是否在本地 preflight 阶段返回 `unsupported-capability`；
- native text chat runner 是否收到图片 part 后返回 `unsupported-capability`；
- provider 是否拒绝多模态 payload 后被映射为 `unsupported-capability`。

## 当前事实

- `src/chat/pet-chat-app.ts` 的 `toAiMessages()` 只给当前用户消息附带 image parts，且只使用 `attachment.aiDataUrl`。
- `src/ai/ai-gateway.ts` 会在包含 image part 且 `resolveAiModelRoute(...).vision === false` 或 image part 不合法时，直接返回 `unsupported-capability`。
- 当前 `chat-failed` 事件的低敏 metadata 不足以定位失败层级；尤其 Gateway preflight 返回失败时，事件不携带完整 route / image part 摘要。
- `src/chat/pet-chat-observability.ts` 已有 trace store，但当前 trace 主要记录 chat lifecycle / presence routing，不记录本轮请求 assembly、route vision gate、native runner request summary 或 failed source。
- OpenAI-compatible endpoint 不能只因为协议兼容或模型名相似就默认支持 vision；图片能力仍应由 route + model metadata 显式控制。

## 已做的局部缓解

- 发送后的图片消息优先使用本轮 draft `dataUrl` 做即时预览，避免刚发送时因本地文件协议或存储路径解析失败出现破图。

该缓解只处理 UI 预览，不证明 provider 请求已经携带图片，也不证明当前模型支持 vision。

## 不应继续盲修的方向

- 不应仅凭 `gpt-5.x`、`gpt-4o` 等模型 ID 自动标记 OpenAI-compatible 自定义 endpoint 支持 vision。
- 不应在没有 trace 证明的情况下，把失败直接归因于 Chat UI、Gateway gate、native adapter 或 provider。
- 不应把 base64 图片、API key、Authorization header、本机完整路径或 provider 原始响应写入普通日志。

## 建议下一步

优先补一轮低敏传参链路 trace，而不是继续修改业务判断。

最小 trace 字段建议：

- `request-assembly`：conversation / message id、visible message count、user image part count、每个 image part 的 media type / size / dimensions / hasDataUrl。
- `route-resolution`：provider id、model id、api format、transport、endpoint kind、route `vision`、model metadata `supportsVision`。
- `gateway-preflight`：includesImages、invalidImageParts、failed source 是否为 `gateway-preflight`。
- `runner-dispatch`：native / sdk runner、是否发送 image parts、endpoint kind。
- `chat-failed`：失败层级，如 `ui-blocked`、`gateway-preflight`、`native-runner`、`provider-response`，以及脱敏 error kind。

所有字段必须继续保持低敏：只记录是否存在 data URL 和附件摘要，不记录 base64 内容。

## 已完成修复

- `src/chat/pet-chat-app.ts` 在本轮请求进入 responder 前记录 `request-assembly` trace，包含会话 / 消息 id、可见消息数、用户图片 part 数量、媒体类型、大小、尺寸和是否存在 data URL。
- `src/chat/pet-chat-ai-responder.ts` 与 `src/ai/ai-gateway-service.ts` 透传同一个 trace id 和低敏 trace appender 到 AI Gateway。
- `src/ai/ai-gateway.ts` 记录 `route-resolution`、`gateway-preflight` 和 Gateway 层 `runner-dispatch` trace；Gateway preflight 的 `unsupported-capability` 现在继续携带已有低敏 route 字段 `messageId/providerId/modelId/apiFormat`。
- `src/ai/ai-tauri-text-chat-runner.ts` 在 native command dispatch 前记录 native runner request summary，并在 native / provider 错误映射时记录 `native-runner` 或 `provider-response` 失败来源。
- `src/chat/pet-chat-observability.ts` 支持低敏短数组 payload，并把 `request-assembly`、`route-resolution`、`gateway-preflight`、`runner-dispatch` 纳入诊断导出的 missing step 提示。

## 验证结果

- `npx vitest run src/chat/pet-chat-observability.test.ts src/chat/pet-chat-app.test.ts src/ai/ai-gateway.test.ts src/ai/ai-tauri-text-chat-runner.test.ts`
- `npm test`
- `npm run build`

## 代码入口

- `src/chat/pet-chat-app.ts`：附件 draft、消息组装、`toAiMessages()`、chat lifecycle trace。
- `src/chat/pet-chat-ai-responder.ts`：settings snapshot / model metadata 到 AI Gateway request 的桥接。
- `src/ai/ai-gateway.ts`：route resolution、vision preflight、provider-neutral request。
- `src/ai/ai-tauri-text-chat-runner.ts`：native command request summary。
- `src-tauri/src/commands/ai.rs`：provider payload transform 与 native error mapping。
- `src/chat/pet-chat-observability.ts`：低敏 trace store 与诊断复制。

## 验收标准

- 复现同一张图片请求后，不打开 DevTools 也能导出最近一次请求的低敏 trace。
- trace 能明确显示 image part 是否进入 responder / Gateway。
- trace 能明确显示 route `vision` 和 model metadata `supportsVision`。
- trace 能区分 `unsupported-capability` 是 Gateway preflight、native adapter 还是 provider response。
- trace 不包含 base64、secret、本机完整路径或 provider 原始响应。
