# AI API 格式扩展路线

> 类型：development task plan
> 创建日期：2026-05-14
> 状态：wave 0 done; wave 1 done; wave 2 done; wave 3 done; wave 4 done; wave 5 deferred / post-MVP; productization cleanup done 2026-05-15
> 参考项目：`/Users/qzq/Project/BitFun`

## 背景

`z-pet` 当前 AI 设置和聊天运行时已经有第一阶段接入，但它仍以文本聊天为核心，底层协议覆盖不完整。

当前事实是：

- 默认新建 AI 配置使用 OpenAI 官方 provider；`openai-compatible` 只作为高级用户手动填写兼容 endpoint 的通用入口
- `openai-compatible` 可显式选择 OpenAI Responses API：`POST {baseURL}/responses`，或 OpenAI-compatible `chat/completions`
- OpenAI、OpenRouter 与部分兼容 provider 仍可通过 AI SDK fallback 发起请求；Anthropic 和 Gemini 已有 native format 路线，后续仍需继续收口设置体验和高级方言边界
- WeCode、OpenCode Go 这类测试期/小众服务商已经从内置 provider catalog、默认配置和设置页移除；历史 superpowers 计划只保留为追溯资料

BitFun 的 AI adapter 已经把 provider 品牌和 API 请求格式拆开。它明面上支持 5 种请求格式：

- OpenAI `chat/completions`
- OpenAI Responses API
- Anthropic Messages API
- Gemini GenerateContent API
- Gemini Code Assist

另外它还有一个隐藏在 Responses 路线下的 Codex ChatGPT backend 方言。

这份文档用于把 z-pet 追平路线拆成可控波次。它不是长期架构事实来源；某一波次落地后，需要同步更新 `docs/architecture/ai/` 下对应长期文档。

## 目标

- 把 AI API 格式变成一等概念，而不是隐含在 provider id 或 model id 里
- 让 provider preset 只负责帮助用户填默认 base URL、推荐模型和默认格式
- 让运行时根据 API 格式选择请求构造、stream parser、tool schema 和连接测试
- 保持 Chat UI、Pet Runtime、Pet Suite 只消费 provider-neutral 的应用级事件和动作意图
- 分阶段扩展，不一次性重写 AI Gateway

## 非目标

- 不在第一波引入完整 agent 平台或任意本机执行能力
- 不把 API key、access token 或 provider 原始响应暴露给控制台、桌宠套组或运行时
- 不要求所有 provider 都立即支持 vision、audio、PDF、embedding 或 rerank
- 不把 BitFun 的 adapter 直接复制进 z-pet；只借鉴分层和格式覆盖

## 推荐目录与概念

建议后续逐步引入这些概念，而不是一次性大迁移：

- `apiFormat`：请求格式，例如 `openai-chat-completions`、`openai-responses`、`anthropic-messages`、`gemini-generate-content`
- `providerPreset`：用户可选服务商模板，例如 OpenAI、OpenRouter、Anthropic、Gemini、OpenAI-compatible endpoint
- `modelRoute`：由 provider、model、baseURL、apiFormat 推导出来的运行时执行路线
- `streamParser`：把 provider SSE / JSON response 转成统一 `AiTextStreamChunk`
- `toolSchemaAdapter`：把内部 `suggest_pet_action` 描述转换成各格式的 tool/function schema

## 波次 0：现状盘点与格式抽象

状态：已完成（2026-05-14）。

目标：

- 保留现有行为不变
- 把当前 provider/model 路由中的协议判断显式命名为 API format
- 明确 settings、credential、route、diagnostic 的数据归属

建议改动：

- 在 AI routing 层新增统一 `AiApiFormat` 类型
- 让 `resolveAiModelRoute` 返回 `apiFormat`，不要只返回 `endpointKind`
- 文档化当前格式覆盖：Responses、chat-completions、SDK adapter fallback
- 增加测试固定 OpenAI-compatible 默认 route 仍走 `/responses`

落地结果：

- `src/ai/ai-model-routing.ts` 已新增 `AiApiFormat`
- 当前稳定覆盖为 `openai-responses`、`openai-chat-completions`、`ai-sdk-adapter-fallback`
- `AiModelRoute` 和 `AiConnectionDiagnostic` 都显式携带 `apiFormat`
- OpenAI-compatible 默认仍解析为 `openai-responses` 并走 `/responses`
- OpenAI-compatible 显式 chat-completions 配置解析为 `openai-chat-completions` 并走 `/chat/completions`
- 连接测试分派以 `apiFormat` 为依据；`endpointKind` 保留为 UI / 诊断中的 endpoint 摘要

验收：

- `npm test` 已通过（2026-05-14）
- `npm run build` 已通过（2026-05-14）
- `cargo test` 已通过（2026-05-14，覆盖本轮 Rust diagnostic 字段更新）
- 默认 AI 设置和连接测试行为保持不变

完成后回填：

- `docs/architecture/ai/ai-provider-integration.done.md` 已回填
- `docs/architecture/ai/ai-provider-configuration.done.md` 已回填

## 波次 1：把 chat-completions 正式化

状态：已完成（2026-05-14）。

目标：

- 将 OpenAI-compatible `chat/completions` 提升为一等格式
- 允许 provider preset 或高级设置显式选择 chat-completions
- 统一文本、tool call、错误诊断和连接测试行为

建议改动：

- 新增 `openai-chat-completions` route 分支
- 抽出通用 chat-completions request builder
- 抽出通用 chat-completions response/tool parser
- 让通用 OpenAI-compatible endpoint 复用同一套 builder，不再把某个小众服务商作为协议特例
- 连接测试按 `apiFormat` 判断 endpoint，而不是硬编码 provider id

验收：

- OpenAI-compatible Responses 路线不回退
- OpenAI-compatible chat-completions endpoint 继续可用
- 新增一个自定义 OpenAI-compatible chat-completions 配置可通过连接测试
- 不支持 tools 的 endpoint 能降级为纯文本聊天

落地结果：

- `AiApiFormat` 已把 chat-completions 提升为通用 `openai-chat-completions`
- `AiSettingsSnapshot` / 保存配置 / 聊天入口 / 连接测试请求已支持非敏感 `apiFormat` 字段；OpenAI-compatible 默认配置继续推导为 `openai-responses`
- AI 设置表单允许 OpenAI-compatible 在 `openai-responses` 与 `openai-chat-completions` 间显式切换；OpenCode Go 已从内置 provider preset 移除
- Tauri text chat 与 connection test command 已接收 `apiFormat`，按格式选择 `/responses` 或 `/chat/completions`
- Rust 侧 chat-completions builder、URL builder、response parser 和 tool parser 已变为通用 OpenAI chat-completions helper；产品配置不再保留 OpenCode Go 专属 base URL、推荐模型和 credential provider 差异
- chat-completions 路线连接测试使用最小无工具 payload；聊天请求在 endpoint / model 拒绝 `tools` 时重试无工具请求并保留纯文本聊天

验收记录：

- `npm test` 已通过（2026-05-14）
- `npm run build` 已通过（2026-05-14）
- `cargo test` 已通过（2026-05-14）

完成后回填：

- `docs/architecture/ai/ai-provider-integration.done.md` 已回填
- `docs/architecture/ai/ai-provider-configuration.done.md` 已回填

## 波次 2：Anthropic Messages API

状态：已完成（2026-05-14）。

目标：

- 原生支持 Anthropic `/v1/messages`
- 不再只依赖 AI SDK fallback
- 支持 Anthropic 风格 tools、system、thinking/extended thinking 的最小安全子集

建议改动：

- 新增 `anthropic-messages` request builder
- 新增 Anthropic SSE parser，输出统一文本 delta、reasoning delta、tool call chunk
- 新增 Anthropic tool schema adapter
- 连接测试支持 `/v1/messages`
- UI provider preset 支持 Anthropic 官方 endpoint，也允许兼容 Anthropic 格式的第三方 endpoint

验收：

- 纯文本聊天可流式返回
- tool call 不把 provider 原始 payload 泄漏给 runtime
- 缺 key、无效 key、模型不可用和限流能映射到现有错误类别

落地结果：

- `AiApiFormat` 已新增 `anthropic-messages`，Anthropic 官方 provider 默认解析为 `native-anthropic-messages` / `messages`
- Anthropic 设置允许保存 `anthropic-messages` 或显式回退 `ai-sdk-adapter-fallback`
- Anthropic provider catalog 已有默认 base URL `https://api.anthropic.com/v1`，控制台表单允许配置 Anthropic-compatible endpoint
- Tauri `ai_complete_text_chat` 已支持 Anthropic `/v1/messages`，请求使用 `x-api-key`、`anthropic-version`、顶层 `system`、`messages` 与 Anthropic `tools[].input_schema`
- Anthropic SSE parser 已收集 text delta，并把 `tool_use` / `input_json_delta` 转成统一 `PetActionIntent` 路线，不向 runtime 泄漏 provider tool id 或 raw payload
- Anthropic 连接测试使用最小 `/v1/messages` payload，并继续输出脱敏 `AiConnectionDiagnostic`

验收记录：

- `npm test` 已通过（2026-05-14）
- `npm run build` 已通过（2026-05-14）
- `cargo test` 已通过（2026-05-14）

完成后回填：

- `docs/architecture/ai/ai-provider-integration.done.md` 已回填
- `docs/architecture/ai/ai-provider-configuration.done.md` 已回填
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已回填
- `docs/architecture/ai/ai-pet-action-intents.done.md` 已回填

## 波次 3：Gemini GenerateContent API

状态：已完成（2026-05-14）。

目标：

- 原生支持 Gemini `streamGenerateContent`
- 支持 Gemini `contents`、`systemInstruction`、`generationConfig` 和 function declarations 的最小子集

建议改动：

- 新增 `gemini-generate-content` request builder
- 新增 Gemini SSE parser
- 新增 Gemini function declaration adapter
- 处理 Gemini endpoint URL 拼接：`/v1beta/models/{model}:streamGenerateContent?alt=sse`
- 连接测试支持 Gemini API key

验收：

- Gemini 文本聊天可用
- 连接测试能脱敏展示 base URL / endpoint kind
- tool call 解析进入统一 `PetActionIntent` 路线

落地结果：

- `AiApiFormat` 已新增 `gemini-generate-content`，Gemini 官方 provider 默认解析为 `native-gemini-generate-content` / `generate-content`
- Gemini 设置允许保存 `gemini-generate-content` 或显式回退 `ai-sdk-adapter-fallback`
- Tauri `ai_complete_text_chat` 已支持 Gemini `streamGenerateContent`，请求使用 `x-goog-api-key`、`contents`、`systemInstruction`、`generationConfig` 与 Gemini `tools[].functionDeclarations`
- Gemini endpoint 由 native command 拼接为 `/models/{model}:streamGenerateContent?alt=sse`，默认 base URL 为 `https://generativelanguage.googleapis.com/v1beta`
- Gemini SSE parser 已收集 text parts，并把 `functionCall.args` 转成统一 `PetActionIntent` 路线，不向 runtime 泄漏 provider raw payload
- Gemini 连接测试使用最小 GenerateContent payload，并继续输出脱敏 `AiConnectionDiagnostic`

验收记录：

- 定向 `npm test` 已通过（2026-05-14，覆盖 routing / settings / Tauri runner / connection runner / console AI settings）
- `cargo test` 已通过（2026-05-14，覆盖 Gemini request builder、SSE parser、tool parser、连接测试）

完成后回填：

- `docs/architecture/ai/ai-provider-integration.done.md` 已回填
- `docs/architecture/ai/ai-provider-configuration.done.md` 已回填
- `docs/architecture/ai/ai-chat-runtime-events.done.md` 已回填
- `docs/architecture/ai/ai-pet-action-intents.done.md` 已回填
- `docs/architecture/ai/ai-gateway.done.md` 已回填
- `docs/architecture/ai/ai-credential-boundary.done.md` 已回填

## 波次 4：设置界面重构

状态：已完成（2026-05-14）。

目标：

- 把“服务商 provider”和“请求格式 apiFormat”在 UI / state 中拆开
- provider preset 负责填默认项，apiFormat 负责决定协议

建议改动：

- AI 设置表单增加或内部保存 `apiFormat`
- provider 下拉改为 preset 语义：OpenAI、OpenRouter、Anthropic、Gemini、OpenAI-compatible endpoint 等
- 高级设置允许切换请求格式
- 模型推荐根据 preset + apiFormat 生成
- 迁移旧配置：没有 `apiFormat` 的配置按 provider/model/baseURL 推断

验收：

- 旧配置可读、可保存、可测试
- 默认用户仍看到低复杂度表单
- 高级用户可以配置同一 provider 的不同格式 endpoint

已落地：

- Provider catalog 已新增 `defaultApiFormat` 与 `supportedApiFormats`，把 provider preset 的默认请求格式和高级可选格式收口到内置 catalog
- `AiSettingsStore` 保存配置时改为按 provider catalog 的 `supportedApiFormats` 校验 `apiFormat`，不再在 settings store 内重复维护 provider-format allowlist
- 控制台 AI 设置表单的请求格式选项改为读取 provider catalog；切换 provider preset 时会重置到新 provider 的 `defaultApiFormat`
- 控制台 AI 设置表单已把“请求格式”从基础参数区移入高级设置区，默认用户的基础表单只保留 provider、凭据、base URL 和模型
- 模型推荐已开始按 provider preset + apiFormat 分层；OpenAI-compatible Responses 与 chat-completions 会展示不同推荐模型和 datalist
- 路由测试已增加 catalog 默认格式与 `resolveAiModelRoute` 默认解析结果的对齐断言
- Rust native resolver 已增加 provider preset 默认格式对照测试，降低 TS catalog 与 Tauri command 默认分派漂移风险

验收记录：

- `npm test` 已通过（2026-05-14，覆盖 settings store、routing、console AI settings 和全量前端测试）
- `npm run build` 已通过（2026-05-14）
- `cargo test` 已通过（2026-05-14，覆盖 native api format resolver 默认分派）

完成后回填：

- `docs/architecture/ai/ai-provider-configuration.done.md` 已回填 provider catalog 格式归属、高级请求格式入口和按格式推荐模型

## 波次 5：可选高级方言

状态：暂缓 / post-MVP（2026-05-14）。

结论：

- 产品早期不纳入实现范围
- 仅保留为后续候选能力和准入条件记录
- 若未来出现明确用户需求，再按独立开发任务重新评估、拆分和验收

原因：

- 波次 0 到 4 已覆盖当前产品早期所需的主流公开 API 格式与兼容 fallback
- `gemini-code-assist` 牵涉 Gemini CLI OAuth、token refresh、Code Assist project 发现 / onboard，凭据边界和失败诊断复杂度明显高于早期收益
- `codex-chatgpt-responses` 依赖 ChatGPT backend 方言，不属于普通公开 API，维护风险不适合进入早期产品主线

若后续重启，目标是：

- 评估是否接入 Gemini Code Assist、Codex ChatGPT backend 等非普通公开 API 方言
- 避免把这些特殊规则污染基础格式 adapter

候选：

- `gemini-code-assist`：Google Cloud Code Assist / Gemini CLI OAuth 场景
- `codex-chatgpt-responses`：ChatGPT backend 的 Responses 方言

准入条件：

- 有明确用户价值
- 凭据来源和刷新机制能安全收口
- 失败诊断可脱敏
- 方言规则放在单独 adapter 中，不进入普通 Responses 或 Gemini builder

## 长期架构收口

当波次 1 到 3 稳定后，`docs/architecture/ai/` 应更新为新的长期事实：

- `ai-provider-integration.done.md`：补充 API format registry、request builder、stream parser、tool schema adapter
- `ai-provider-configuration.done.md`：补充 provider preset 与 apiFormat 的归属差异
- `ai-chat-runtime-events.done.md`：确认新增 parser 仍输出统一事件
- `ai-pet-action-intents.done.md`：确认不同 tool schema 都只转换为内部 `PetActionIntent`

## 风险

- 多格式 tool calling 很容易把 provider 原始结构漏到 runtime
- 连接测试如果按 provider 特例堆叠，会再次变成难维护分支
- UI 如果同时暴露 provider、format、baseURL、model、credential，默认用户会被复杂度淹没
- SDK fallback 与原生 adapter 共存期间，必须清楚说明哪条路线拥有诊断与 tool calling

## 建议优先级

优先顺序建议为：

1. 波次 0
2. 波次 1
3. 波次 2
4. 波次 3
5. 波次 4 的剩余设置界面重构
6. 波次 5（已暂缓到 post-MVP，仅在出现明确用户需求时重启）

原因是 chat-completions 正式化已经复用了现有代码，并把 provider 和 apiFormat 的边界打出来；Anthropic 和 Gemini 接入时已经沿用这条格式分派路线，后续设置重构也应继续避免扩散临时判断。
