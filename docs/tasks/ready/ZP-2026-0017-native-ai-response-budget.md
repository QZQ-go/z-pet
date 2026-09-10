ID: ZP-2026-0017
Kind: security
Priority: P1
Title: Native AI provider response body budget
Owner: qzq
Created: 2026-09-10
Updated: 2026-09-10
Scope: tauri-native-ai-transport
Source: follow-up from ZP-2026-0016
Parent: -
Children: -
External-Issue: -
Severity: medium
Depends-On: -
Related: ZP-2026-0016; docs/architecture/ai/ai-provider-integration.done.md

# 目标

为 Tauri native AI provider 请求建立统一的响应体字节预算，避免异常的大响应或持续 SSE 流在桌面进程中被无界读取、拼接和保留。

# 已确认事实

- `src-tauri/src/commands/ai/routing.rs`（第 307 行）对非事件流响应直接调用 `response.text().await`；同文件（第 310-321 行）在读取 OpenAI Responses SSE 时持续向 `String` 追加内容，当前没有累计字节上限。
- `src-tauri/src/commands/ai/providers/openai_chat_completions.rs`（第 90-94 行）、`anthropic_messages.rs`（第 93-97 行）和 `gemini_generate_content.rs`（第 95-99 行）对 native provider 响应直接调用 `response.text().await`。
- `src-tauri/src/commands/ai/connection_tests.rs` 与 `src-tauri/src/commands/ai/discovery.rs`（第 159 行）也存在无界错误响应读取；现有 `AI_CONNECTION_TEST_TIMEOUT` 只有时间约束，没有响应体大小约束。
- `@ai-sdk/provider-utils` 的本次升级只覆盖浏览器 SDK fallback 路径，不能覆盖上述 Rust native 路径。

# 实施方向

- 增加可复用的、有明确上限的 reqwest 响应体读取 helper；成功响应、错误响应和连接测试使用同一套字节预算策略。
- 对 SSE 读取同时限制累计字节数，在达到完成事件前超过预算时返回可诊断但不携带完整原始 body 的错误。
- 保留现有状态码和脱敏错误分类，不把 provider 返回的大段原文写入日志、诊断结果或前端事件。

# 验收标准

- native AI 主请求、错误响应、连接测试、模型发现和 SSE 累积路径均不再使用无界 `response.text().await` 或无上限的 body 拼接。
- 超过预算的非流式响应和 SSE 响应会稳定失败，错误分类保持可识别，且不会保留完整响应内容。
- 正常大小的 OpenAI、Anthropic、Gemini、OpenAI Responses 响应行为不变。
- 增加覆盖 `Content-Length` 超限、分块读取超限、SSE 未完成前超限和正常响应的 Rust 测试。
- `cargo test`、`npm test`、`npm run build`、`npm run docs:check` 和 `npm run check:submodules` 通过。

# 风险与回滚

响应预算过小可能截断合法 provider 错误或长响应；应使用集中常量并在测试中覆盖边界。若兼容性回归，回滚本任务涉及的 Rust helper、调用点和测试，不回滚已完成的 npm 生产依赖升级。
