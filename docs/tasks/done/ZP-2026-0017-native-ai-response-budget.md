ID: ZP-2026-0017
Kind: security
Priority: P1
Title: Native AI provider response body budget
Owner: qzq
Created: 2026-09-10
Updated: 2026-09-26
Scope: tauri-native-ai-transport
Source: follow-up from ZP-2026-0016
Parent: -
Children: -
External-Issue: -
Severity: medium
Depends-On: -
Related: ZP-2026-0016; ZP-2026-0019; docs/architecture/ai/ai-provider-integration.done.md

# 目标

为 Tauri native AI provider 请求建立统一的响应体字节预算，避免异常的大响应或持续 SSE 流在桌面进程中被无界读取、拼接和保留。

# 已确认事实

- 原 `src-tauri/src/commands/ai/routing.rs` 对非事件流响应直接调用 `response.text().await`，并在读取 OpenAI Responses SSE 时向 `String` 无上限追加内容。
- 原 `providers/openai_chat_completions.rs`、`anthropic_messages.rs`、`gemini_generate_content.rs` 对 native provider 响应直接调用 `response.text().await`；`providers/openai_responses.rs` 的错误响应同样无界。
- 原 `connection_tests.rs` 与 `discovery.rs` 存在无界错误响应读取；连接测试只有 `AI_CONNECTION_TEST_TIMEOUT` 时间约束。
- `@ai-sdk/provider-utils` 的升级只覆盖浏览器 SDK fallback 路径，不能覆盖 Rust native 路径。
- 流式主链路（`streaming/mod.rs` 的 `bounded_text` 与 `parse_sse`）在本任务实施前已有 4 MiB 预算；本任务将其常量并入共享预算模块。

# 实施结果（2026-09-26）

- 新增 `src-tauri/src/commands/ai/response_budget.rs` 作为唯一预算事实源：`MAX_RESPONSE_BODY_BYTES = 4 MiB`，与 Pi transport 的原始 body 预算和 genai 层解析内容预算一致。
- `read_bounded_response_body`：先校验 `Content-Length`，再按 chunk 累计字节；超限返回 `response-byte-limit` / `response-read`，不保留响应内容。
- `read_provider_response_body`：供 read-then-classify 的 native adapter 使用；错误状态码 + 超限响应体时退回基于状态码的分类（不带 body），错误类别保持可识别。
- 接入点：`routing.rs` `read_openai_responses_body`（非事件流走有界读取；SSE 累积加 4 MiB 上限，未完成前超限即失败）、四个 native provider 的成功 / 错误 body 读取、`connection_tests.rs` 四条连接测试错误响应、`discovery.rs` 模型发现响应。流式主链路改用共享常量。
- 诊断不新增内容采集：超限错误只保留 causeCode / 阶段 / 状态码，不记录完整 body。

# 验收标准

- [x] native AI 主请求、错误响应、连接测试、模型发现和 SSE 累积路径均不再使用无界 `response.text().await` 或无上限的 body 拼接。
- [x] 超过预算的非流式响应和 SSE 响应会稳定失败（`response-byte-limit` causeCode 或状态码分类），错误分类保持可识别，且不会保留完整响应内容。
- [x] 正常大小的 OpenAI、Anthropic、Gemini、OpenAI Responses 响应行为不变（既有回归全部通过）。
- [x] 新增 Rust 测试覆盖 `Content-Length` 超限、分块读取超限、SSE 未完成前超限、超限错误响应的状态分类退化和正常 UTF-8 响应。
- [x] `cargo test`（339 通过 / 7 个 live 用例默认忽略）、`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。

# 风险与回滚

响应预算过小可能截断合法 provider 错误或长响应；已使用集中常量（4 MiB）并在测试中覆盖边界。若兼容性回归，回滚 `response_budget.rs`、各调用点和测试即可；不涉及 npm 生产依赖变化。

# 收尾记录（2026-09-26）

验收证据：在 ZP-2026-0019 工作分支 `zp-2026-0019-genai-followup` 完成实施与验证——`cargo test --manifest-path src-tauri/Cargo.toml` 339 通过（7 个真实服务用例默认忽略），新增 6 项预算回归；`npm test` 268 文件 / 2,922 测试通过；`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 通过。长期结论已回填 [AI Provider Integration](../../architecture/ai/ai-provider-integration.done.md) 的 rust-genai transport 预算段落。

# 遗留边界

rust-genai SDK 内部的原始 HTTP / 错误 body 读取不由本任务的 helper 约束，仍属 [ZP-2026-0019](./ZP-2026-0019-rust-genai-chat-transport.md) 的已记录风险；扩大 genai 路由范围前需继续评估。

2026-09-26 补记：[ZP-2026-0019](./ZP-2026-0019-rust-genai-chat-transport.md) 已收口——四条 native 聊天格式的纯文本请求全部经 genai，本任务加固的 legacy adapter 仅余三类残余流量，去留由 [ZP-2026-0080](../proposed/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 裁决；连接测试与模型发现继续使用本任务的 `response_budget.rs` 有界读取。当前事实以 [ai-provider-integration.done.md](../../architecture/ai/ai-provider-integration.done.md) 为准。
