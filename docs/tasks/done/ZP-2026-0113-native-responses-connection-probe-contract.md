ID: ZP-2026-0113
Kind: bug
Priority: P1
Title: 原生 Responses 连接探测的生成终态与输出预算
Owner: qzq
Created: 2026-10-10
Updated: 2026-10-10
Scope: ai, tauri, connection-test, diagnostics
Source: docs/material/reports/zpet-live-provider-page-chat-experiment-2026-10-09.md
Depends-On: -
Related: ZP-2026-0089, ZP-2026-0093, ZP-2026-0017, ZP-2026-0114

# 原生 Responses 连接探测的生成终态与输出预算

## 当前交接摘要

2026-10-10 已完成非流式 Responses probe 的 16 token 请求预算、有界正文读取、合法终态与非空 assistant 文本判定。Rust loopback、fixture、真实卡片状态测试和 macOS 隔离 WebView 发行 E2E 全部通过；架构、前端语义注释与 0089 / 0093 边界已回填。持久脱敏证据见 [验收报告](../../material/reports/native-responses-probe-acceptance-2026-10-10.md)。本切片仅证明预算内最小文本生成，流式 probe、其他 native 协议与真实服务商补充验证属于范围外。

## 问题与证据（修复前基线）

- [2026-10-09 页面实验](../../material/reports/zpet-live-provider-page-chat-experiment-2026-10-09.md) 的 ICU 连接页面测试与真实聊天均成功，但报告明确页面测试当时只证明 HTTP 2xx，未修改后端契约。这不等于生成终态已获验证。
- [Responses 探测](../../../src-tauri/src/commands/ai/connection_tests.rs) 的 `test_openai_compatible_connection` 构造 `stream: false` 的请求（调查基线第 563 行），收到 2xx 立即返回 `ok: true`（第 602 行），不读取成功响应正文。
- [probe 专用请求类型](../../../src-tauri/src/commands/ai/types.rs) `OpenAiConnectionTestResponsesRequest` 没有 `max_output_tokens`；前端 [风险披露](../../../src/ai/ai-connection-test-semantics.ts) 却声明 16 token 上限。现有 10s `AI_CONNECTION_TEST_TIMEOUT` 配在每个 HTTP 请求上；当前成功路径未读 body，不能据此声称已等待生成结束或整个候选重试只花 10s。
- [最小请求测试](../../../src-tauri/src/commands/ai/tests.rs) `openai_compatible_connection_test_uses_minimal_responses_payload` 的成功样本只有 `output_text: "ok"`，没有 `status`，也没有预算断言。现有聊天响应类型只含文本 / output，不足以验证 probe 的 `status`、`error` 和 `incomplete_details`。
- [ZP-2026-0089](../verifying/ZP-2026-0089-ai-connection-test-semantics-and-recovery.md) 的生成终态、`maxOutputTokens: 16` 和 30s 排空修复属于 SDK fallback runner；本任务承接独立的 Rust 原生 Responses 缺口，不重开或重复该切片。

## 目标与实施契约

让“已验证”表示所选 Responses 模型在有界最小请求内返回了有效文本生成证据；HTTP 可达、请求已受理和首块到达均不足以判成功。

1. probe 请求明确发送 `max_output_tokens: 16`，与前端常量 / 披露保持一致，保留最小固定合成输入、`store: false`；不带用户聊天、工具或附件。Responses 的该预算包含可见输出和 reasoning token，不能解释为保证 16 个可见 token，也不是服务商实际账单的绝对上限。
2. 成功路径复用 [有界响应读取](../../../src-tauri/src/commands/ai/response_budget.rs)，读完并结构化解析响应，核对生成状态与非空 assistant 文本。预算不被支持时明确失败，不能去掉预算后重试。
3. `completed` 且有非空 assistant `output_text` 是成功；`incomplete` 仅在 `incomplete_details.reason == "max_output_tokens"` 且已有非空 assistant 文本时，可作为预算受限 probe 的有效生成证据。这只证明最小文本生成，不承诺完整回答或其他模型能力。
4. `failed`、`cancelled`、`queued`、`in_progress`、缺失 / 未知终态、生成错误、`content_filter`、空文本、只有 reasoning 或 refusal、坏 JSON 与提前断开均不得记录为已验证。特别是 reasoning 用尽预算而没有文本时，本次探测失败不等于模型永久不可聊天。
5. body 读取与解析必须在有界时限内完成；复用 native 10s 请求超时并验证收到 headers 后挂起的情形。保留 HTTP 状态和既有错误映射；读 body 的超时 / 字节预算错误不得被 `unwrap_or_default` 吞成成功。若需要扩展脱敏错误类别，同时更新 Rust / TS、恢复建议与契约测试。
6. 保留无 Key / 可选 Key、连接级 credential ref、URL 规整和既有模型候选兼容逻辑；每次实际候选请求都带相同输出预算。候选重试仅沿用明确的模型不可用规则，不因空正文或未完成状态无限重试。

官方协议依据（2026-10-10 核对）：[Responses create](https://developers.openai.com/api/reference/resources/responses/methods/create)、[reasoning 输出预算](https://developers.openai.com/api/docs/guides/reasoning#allocating-space-for-reasoning)、[Responses 流事件](https://developers.openai.com/api/reference/resources/responses/streaming-events)。预算耗尽可以进入 `incomplete` 终态，且可能没有可见文本；上述判定是本项目最小文本 probe 的验收选择。

## 计划与验收

| 场景 | 验收结果 |
| --- | --- |
| 真实 wire 请求 / 每个候选 | `/responses`、选定模型、16 token 预算、无用户内容；认证与 `store: false` 保持 |
| 200 + completed + assistant 文本 | 通过；支持标准 `output` 中的文本，以及明确终态下既有兼容文本字段 |
| 200 + incomplete / max_output_tokens + 文本 | 通过；reasoning-only / 空正文失败；其他 incomplete 原因失败 |
| 200 + failed / cancelled / queued / in_progress / 无 status | 失败，即使存在部分文本也不能冒充合法成功终态 |
| 空 / 错误 / 超限 body、headers 后挂起、提前 EOF | 可恢复失败；超时为 `request-timeout`，释放请求与测试中状态 |
| 401 / 403 / 429 / 5xx、无鉴权、本地兼容地址 | 保持既有脱敏诊断和认证行为；不输出 provider 原始 body 或 Key |
| 页面测试后编辑 / 删除连接 | 既有 `testRevision` 过期结果丢弃，不覆盖新配置；测试失败不禁用连接 |

- [x] 实现 request budget、终态 / 文本判定、有界 body 读取；Rust loopback 覆盖标准 / 兼容文本、所有不合格终态、错误 body、提前 EOF、声明 / chunked 超限、200 / 401 headers 后 10s 超时与 socket 释放、每候选预算、连接凭据与可选 / 无 Key。最小 wire 请求断言无 tools / 用户内容。
- [x] 更新 [loopback fixture](../../../ops/ai-loopback-provider-fixture.mjs) 及其 [测试](../../../ops/ai-loopback-provider-fixture.test.mjs)，新增 2xx 假成功、预算拒绝、headers 后挂起与截断场景；观察只含预算 / store / stream / 固定合成输入匹配布尔值，不保留正文或 Key。fixture 45 例通过。
- [x] [发行 E2E 入口](../../../src/bootstrap/e2e-ai-persistence-view.ts) / [编排](../../../ops/run-ai-release-e2e.mjs) 增加 Responses 专用矩阵、verification / readiness、编辑 / 删除后在途结果拒绝、冷启动验证状态。`npm run ops:ai-release-e2e` 在 macOS arm64 隔离 WebView 上全量通过：六动作 283/283 检查 + 编排 23/23；脱敏报告与覆盖结论见验收报告。卡片测试覆盖超时 / 无有效生成证据后解锁、recent-failure 与恢复 verified，失败不禁用模型。
- [x] `cargo test --manifest-path src-tauri/Cargo.toml --lib`（505 passed / 13 ignored）、`npm test`（323 文件 / 4041 passed / 1 skipped）、`npm run build`、`npm run docs:check` 通过；基线 `dev` / `834064f2` 加本任务工作区改动，命令与局限见验收报告。

## 实现与收尾记录（2026-10-10）

- probe 使用独立请求 / 响应类型，正式聊天预算与解析保持原契约。标准 `output` 要求 `type: message`、`role: assistant`、`content.type: output_text`；顶层兼容 `output_text` 也需合法终态且无 `error`。completed 携带非空 incomplete reason 时拒绝矛盾状态。
- `response_budget` 仍在底层产生字节超限原因；probe 使用已有脱敏 `provider-unavailable` 表达成功正文超限与无有效生成证据，无需扩展 Rust / TS 错误枚举。非 2xx 超限正文保留 HTTP 分类与明确模型不可用的候选兼容重试，读取超时则保留状态码并返回 `request-timeout`。
- 400 / 422 明确拒绝 `max_output_tokens` 时归 `unsupported-capability`，不会去预算或改候选来伪造成功；每个实际候选有独立 10s 请求时限，并非整次探测共用 10s。
- [AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md)、[0089 边界](../verifying/ZP-2026-0089-ai-connection-test-semantics-and-recovery.md)、[0093 补充证据](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) 已同步；0093 原有维护者验收和跨平台范围继续由其任务承接。

## 范围与收尾

- 不修改正式聊天的输出预算、SDK fallback、会话选模或其他 native 协议探测；本任务不据此宣称其他路线已校验生成终态。Responses 优先保持非流式；若实施中确需流式，则必须消费至有效 `response.completed` / 合格 `response.incomplete`，覆盖首块后失败 / 中断 / 无终态 / 超时，不能把 EOF 或 `[DONE]` 单独当生成成功。
- 不承诺服务商遵守请求预算；不提高预算、不自动降为无上限请求来获得通过。ICU 当前是否强制流式需新的复验依据，不能使用旧实验推断。
- 收尾回填 [AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md)、前端 probe 语义注释与 ZP-2026-0089 的边界；为 ZP-2026-0093 补充本切片验收证据。普通本机截图不入 Git，历史报告保留原结论。
- 回滚限于本任务 probe 类型、判定和测试接线，不涉及凭据迁移、数据库 schema 或正式发布。
