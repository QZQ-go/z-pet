# AI Provider Integration

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-20（ZP-2026-0129：显式 Pi Responses 文本切片与 operation 详细诊断）
> 更新触发：新增或移除 LLM provider、切换 AI SDK / provider SDK、模型元数据结构变化、聊天流式协议、emoji 情绪路由或工具调用能力变化

## 职责

`AI Provider Integration` 定义 `z-pet` 第一阶段 LLM 聊天如何接入各家模型服务。

它的核心结论是：**provider 品牌和请求格式要拆开；z-pet 拥有应用契约与连接边界，已验收的模型执行优先交给 Pi，native / genai 与 AI SDK fallback 按能力保持兼容。** 长期职责以 [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md) 为准，不再扩大自有 provider wire adapter。

这篇文档只定义 provider 接入路线。AI persona 与 prompt assembly 边界由 `docs/architecture/ai/ai-pet-persona.done.md` 定义；API key 与敏感凭据边界由 `docs/architecture/ai/ai-credential-boundary.done.md` 定义；聊天结果如何变成桌宠情绪和动作事件由 `docs/architecture/ai/ai-chat-runtime-events.done.md` 定义；模型 tool/function calling、structured JSON 和外部 agent payload 如何收口成受控动作意图由 `docs/architecture/ai/ai-pet-action-intents.done.md` 定义。

## Route Decision

第一阶段采用下面的技术路线：

1. `AI Gateway` 是唯一能直接理解 provider 的模块。
2. Provider 请求优先通过成熟 SDK 统一发起，前端和运行时不直接拼接各家 HTTP payload。
3. 默认 provider 集合至少覆盖：OpenAI、Anthropic、Google Gemini、OpenRouter、OpenAI-compatible endpoint。
4. 模型、上下文长度、输出长度、是否支持 tool call / reasoning / vision 等能力通过 metadata 进入 gateway，而不是散落在 UI 判断里。
5. Provider-specific 差异只允许存在于 gateway 内部的 adapter / transform 层。
6. Provider / model 路由必须显式解析出 `apiFormat`，当前稳定格式为 `openai-responses`、`openai-chat-completions`、`anthropic-messages`、`gemini-generate-content` 和 `ai-sdk-adapter-fallback`；请求构造、stream 解析、tool schema 与连接诊断应优先基于 `apiFormat` 判断，而不是继续把协议差异隐含在 provider id、model id 或 API 根路径特例中。

第一阶段默认仍以 text streaming chat 为基础能力，并已落地图片输入 MVP。OpenAI-compatible Responses API、OpenAI-compatible chat-completions、Anthropic Messages API 与 Gemini GenerateContent 路径保留低风险 `suggest_pet_action` tool calling 切片和 parser，但 MVP 前产品运行时默认不向 provider 发送该 tool schema，也默认不消费 provider 返回的 pet action tool-call suggestion。MVP 前普通聊天的基础表情反馈优先通过 assistant emoji 情绪路由推进，因此“不支持 tool-call”或“结构化动作建议暂未启用”不等于“完全没有桌宠表情反馈”；但系统仍不能通过扫描 assistant 普通文本关键词生成情绪或动作建议。tool call、reasoning、vision、audio、PDF 等更完整模型能力可以进入 metadata，但不能让下游依赖 provider 私有工具协议；图片输入只能通过 Gateway 的 provider-neutral image part 进入 native adapter，未来显式启用的 tool call 也只能在 AI Gateway 内部转换为 provider-neutral 的应用级事件或 `PetActionIntent`。

长期上可以参考 OpenCode 的分层方式：Models.dev 或同类模型元数据提供 provider / model 信息，AI SDK provider 包负责主流请求和流式协议，应用自己维护本地 provider / model 连接设置、凭据和兼容转换。

## 默认 Provider 与 OpenAI-compatible 配置

当前默认聊天连接使用 OpenAI 官方 provider，默认模型是 `gpt-4o-mini`。Provider catalog 仍只表达底层 provider preset：`openai`、`anthropic`、`gemini`、`openrouter` 和 `openai-compatible`。OpenCode Go 不作为 provider id；它作为用户可见的 service preset 映射到 `openai-compatible + https://opencode.ai/zen/go/v1 + openai-chat-completions`，2026-09-27 起内置默认与推荐 `deepseek-v4-flash`（官方模型表 ID）、`deepseek-v4.1-flash`、`deepseek-v4-flash-vision-exp`（官方标注的视觉实验模型）、`kimi-k3` 与 `glm-5.3-flash`；订阅清单随官方文档更新，旧别名 `deepseek-flash` 已不在官方模型表中、仅由 `/models` 保留，因此不再作为默认或推荐项（2026-09-27 实测该别名会间歇性返回不带原因的 HTTP 400）。OpenCode Go 的原生请求、连接测试和模型发现还会附带固定的 `x-opencode-session: z-pet` 会话头，这是该订阅入口要求的非敏感协议兼容字段。远端 `/models` 可能返回订阅范围外的更宽模型目录，设置界面因此只把供应商事实源明确列出的订阅模型作为内置推荐。智谱 GLM 同样不新增 provider id（ZP-2026-0090）：BigModel 通用（`https://open.bigmodel.cn/api/paas/v4`）、BigModel Coding Plan（`https://open.bigmodel.cn/api/coding/paas/v4`）、Z.ai 通用（`https://api.z.ai/api/paas/v4`）与 Z.ai Coding Plan（`https://api.z.ai/api/coding/paas/v4`）四个 service preset 全部落到 `openai-compatible + 各自官方根地址 + openai-chat-completions`，复用既有 genai / native transport、连接测试与 `/models` 发现（端点存在性经 2026-09-28 无凭据探测确认，证据见 [material 报告](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)）；z-pet 不实现 ZCode 式账号登录，也不读取 ZCode 本地配置。Ollama、LM Studio、llama.cpp 和 vLLM 这类本地服务也不新增 provider id，而是作为用户可见 service preset 映射到 `openai-compatible + localhost API 根路径 + openai-chat-completions`，并由 service preset catalog 的 credential policy 表达无需或可选 API key。自定义兼容服务继续走 `custom-openai-compatible` service preset，允许高级用户手动填写任意兼容 endpoint；用户粘贴完整 `/chat/completions`、`/messages`、`/responses` 或 `/models` 时会规整为 API 根路径。`resolveAiModelRoute` 会把 `openai-compatible` 的默认路线解析为 `apiFormat: openai-responses`，显式选择 `openai-chat-completions` 时走通用 chat-completions 路线；连接内单个模型也可以通过 `AiConnectionModel.apiFormat` 覆盖连接默认，而 OpenCode Go 的推荐模型都继承 `openai-chat-completions`。

凭据仍走 `AI Credential Boundary`：默认 Tauri 原生聊天路径优先从本机 `~/.zpet/credentials.json` 读取用户在应用内保存的凭据。服务预设的 credential policy 只决定当前连接是否必须有 key；`none` 的本地兼容路线不读取本机凭据，也不发送 Authorization header，`optional` 的路线有 key 则使用、无 key 也允许继续。OpenCode 本机配置文件和 auth store 不作为 z-pet 运行时依赖；OpenCode Go service preset 只提供 z-pet 自己保存的默认 base URL、请求格式和模型推荐。

## 核心模块

当前 provider 接入层已经拆成下面几个稳定职责。

### Execution Location

OpenAI-compatible、Anthropic Messages 与 Gemini GenerateContent 等 native 聊天请求执行位置是 Tauri-side `ai_stream_text_chat`（流式 Channel）与 `ai_complete_text_chat`（非流式）命令。

原因是桌面端真实运行时需要避开 WebView/CORS 差异，并把 API key 的读取收口到 Rust/local credentials 边界。TypeScript AI Gateway 仍是应用级入口：它校验 provider、解析 credential 状态、调用 runner，并把结果转成 `ai-chat-runtime-events.done.md` 定义的事件；Rust command 只处理 provider 请求、模型兼容转换和脱敏错误类别。

这意味着：

- UI 可以提交聊天意图，但不能读取 provider key
- Credential store 可以给 AI Gateway 提供连接状态，但 Tauri 原生聊天 command 自行从 `~/.zpet/credentials.json` 读取 key
- Provider adapter / native command 可以在发起请求时短暂持有 key
- Provider 原始响应只能在 AI Gateway runner / native command transform 内解析
- executor 对外只输出 `ai-chat-runtime-events.done.md` 定义的应用级事件

如果后续引入 Node sidecar、其他 Rust provider client 或系统级安全存储，迁移目标是移动 executor 的执行位置，而不是改变 UI / runtime / suite 看到的契约。

当前代码位置：

- `src/ai/ai-gateway.ts`
- `src/ai/ai-gateway-service.ts`
- `src/ai/ai-sdk-text-stream-runner.ts`
- `src/ai/ai-tauri-text-chat-runner.ts`
- `src/chat/pet-chat-ai-responder.ts`
- `src-tauri/src/commands/ai.rs`
- `src-tauri/src/commands/ai/`

### Pi Execution Layer

macOS Apple Silicon / Windows x64 的受支持 Chat Completions 纯文本助理请求在 auto 配置与运行资源自检通过后优先进入 Pi；显式 `ZPET_AI_BACKEND=pi` 可选择匹配的文本路线，`native` 可回滚到现有 native / genai。开发入口为 `npm run dev:pet:pi`。安装包包含独立执行资源与固定版本私有 Node 24；用户无需准备运行时。文件助理在受支持的兼容 Chat Completions 纯文本路线自动启用，完整配置、能力矩阵、打包与生命周期见 [Pi 执行层](./pi-execution-layer.done.md)。

显式 Pi 还支持 OpenAI / xAI / 自定义兼容连接的 Responses 纯文本路线；该切片不把 Responses 改为 auto 默认，OpenAI 原有默认 SDK 路线、OpenRouter 默认 Chat 和显式模型级 Chat 覆盖不变。聊天、标题、auth-status 与固定 16-token probe 共用连接 resolver 与临时凭据 store。模型 ID、协议和规整后的显式 endpoint 保真；Responses 执行元数据另要求精确 catalog endpoint 匹配，不能让同名代理模型继承官方 compat / reasoning 策略。`required` / `optional` / `none` 沿用连接策略，无密钥请求不发送 Authorization，也不读取环境凭据。

Pi 使用 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 1.3.0，Agent 管理本次请求生命周期，模型 SDK 执行 HTTP / SSE。每次调用新建 Node 进程，借用既有本机凭据、persona / 历史投影和 Channel 事件；不读取 Pi / OpenCode 配置、不保存额外会话。图片按路线分流：Anthropic / Gemini 预设经 Pi worker 契约携带 `parts`，其余路线在请求前选择既有 native / genai。assistant emoji 仍进入 Gateway 的受控表情反馈；结构化 `suggest_pet_action` 保留 debug、当前桌宠窗口、显式 Pi 和 `ZPET_PI_PET_FEEDBACK=1` 门控、参数校验与一次调用预算。已选择 Pi 的文本请求失败不会自动重放到其他后端。标题等非流式请求收集同一 Pi 流，标题与 probe 均关闭文件、搜索、应用和桌宠动作工具。

当前正式文件 / 终端工具由 native assistant broker 负责作用域、审批、取消与记录，协议 v6 同时承载搜索、应用工具及独立桌宠建议预算；旧 `--pi-file-tools` 和固定测试目录实验已经被替代。现行权限与工具契约见 [助理工作空间架构](./companion-assistant-workspace.done.md) 与 [Pi 执行层](./pi-execution-layer.done.md)；[ZP-2026-0021](../../tasks/done/ZP-2026-0021-pi-file-tool-experiment.md) 仅保存早期实验历史。

Pi npm 包是构建输入，打包后的 JavaScript 与完整第三方许可作为 Tauri 资源交付，不进入 WebView bundle。当前支持 macOS Apple Silicon 与 Windows x64，Linux 尚不选择 Pi。auto 只接管满足助理前提的请求，其余仍按 native / genai 能力分工；具体选择条件以 Pi 执行层为准。许可边界、安装包与验收记录见 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)，早期真实聊天证据见 [ZP-2026-0020](../../tasks/done/ZP-2026-0020-pi-chat-experiment.md)。

### rust-genai Native Transport

自 2026-09-13 起，native transport 开始迁移到稳定版 `genai = 0.6.5`（MIT OR Apache-2.0）。第一切片见 [ZP-2026-0019](../../tasks/done/ZP-2026-0019-rust-genai-chat-transport.md)，代码位于 `src-tauri/src/commands/ai/genai_transport/`。

- 路由匹配 `openai-compatible + openai-chat-completions` 的任意用户显式配置根地址（含无密钥本地服务预设）、`openai-compatible + openai-responses` 的显式根地址、`anthropic + anthropic-messages`（含 `openai-compatible` 的单模型 Anthropic 覆盖路线）与 `gemini + gemini-generate-content`（含 `openai-compatible` 的单模型 Gemini 覆盖路线，09-27 增加 transport 支持，09-28 补齐 Rust command resolver、非流式 fallback 与连接测试分派）；OpenAI 家族路线没有隐式默认 endpoint，未配置根地址的请求在路由前以 `missing-base-url` 显式失败（[ZP-2026-0080](../../tasks/done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 裁决，2026-09-26 起生效，同样覆盖连接测试、模型发现与 Pi 路线选择；Anthropic / Gemini / openai / openrouter 官方默认不受影响）。OpenCode Go 根地址延续完整 endpoint 规整规则并使用上游 Go adapter，`deepseek-v4-flash`、`kimi-k3` 等推荐模型进入新 transport。Responses 路线把 system 消息提升为顶层 `instructions`（无 system 时回填旧默认指令），始终携带 `reasoning.effort: high` 与 `store: false`，并保留 `gpt-5.5` ↔ `openai/gpt-5.5` 的模型名重试。
- 使用显式 `ServiceTarget` 提供 adapter、endpoint 和已有凭据，避免通过环境变量或模型名推断供应商。OpenCode Go 根地址由本项目通过 `ChatOptions.extra_headers` 附带 `x-opencode-session: z-pet`（上游内置 Go adapter 本身不补此 header）；其他根地址不带该 header。无密钥请求通过 `AuthData::RequestOverride` 替换 adapter 的 url / header，完全省略 Authorization header，本地服务不会收到空 `Bearer`。Anthropic / Gemini 路线沿用旧实现的 1024 输出 token 上限，避免 SDK 按模型名猜测更大的默认值。
- 沿用现有文本优先级、角色过滤、图片 metadata 和 data URL 校验，再生成 SDK 的 `ChatRequest` / `ContentPart`。图片能力是否对用户开放仍由 Gateway 的模型 metadata 决定，SDK 支持不等于模型支持。
- `ai_stream_text_chat` 继续通过 Tauri Channel 发出 `started`、`text-delta`、`completed` / `cancelled`。原生 registry 管理身份和取消；等待首包或后续数据时也响应取消。流必须收到 SDK 终态且有可见文本；空响应、截断、解析失败不会被当作成功。
- `ai_complete_text_chat` 也使用 SDK，保留旧非流式路径的 reasoning-only 文本 fallback 和凭据轮换行为。新 transport 的单次请求总时限为 120 秒，流式路径使用原有外层总超时。
- SDK 的 HTTP 状态（包括流式嵌套错误）映射到既有错误种类与状态码。普通错误摘要不格式化或保存 SDK 原始错误；debug 流式请求的独立详细日志提取可识别的 HTTP status / body 及 SDK 错误详情，并经过凭据脱敏、图片省略和限额处理。
- 工具开启与含 `::` namespace 的模型不进入 genai。Chat Completions 排除 `none/low/medium/high/xhigh/max/minimal` 后缀；Gemini 额外排除 `zero`；Anthropic 排除 `minimal/low/medium/high/xhigh/max/None`（大写 N，小写 `none` 与 `zero` 可保留）。这些字面后缀会被 genai 0.6.5 裁剪并注入 reasoning / thinking。Responses 已显式传 `High`，不会推断后缀，因此无需排除。只有 Go 根地址的 Chat Completions 额外排除大小写不敏感的 `minimax-*`，避免 SDK 改用 Anthropic 协议；普通兼容端点的 MiniMax 可使用 genai。所有排除均由 `fallback_reason` 统一判定，流式 / 非流式共享 eligibility。
- [ZP-2026-0080](../../tasks/done/ZP-2026-0080-native-ai-legacy-adapter-retirement.md) 于 2026-09-28 裁决旧 native HTTP adapter 作为迁移期兼容层暂留：仅承接默认关闭的非流式桌宠动作工具和上述模型保真缺口，冻结新增 wire adapter，后续按 Pi / SDK 能力验收逐项退出。隐式默认 endpoint（wecodemaster 兜底）已于 09-26 删除，不再是残余流量。未选择 Pi 的连接测试与连接级远程模型发现保留原有最小请求实现；选中 Pi 的连接测试复用共享 resolver 与无工具 runTurn，但通过独立 protocol 7 probe worker 执行，仍独立于实际会话。Pi 公共随包目录由独立 protocol 7 catalog worker 提供，不携带连接凭据，也不把目录候选当作连接可用性证据。legacy 流式网络 future 已接入取消，覆盖首包、SSE、JSON 与错误正文静默等待。

自 2026-09-26 起，z-pet 自有的全部 native HTTP 响应读取由 `src-tauri/src/commands/ai/response_budget.rs` 统一限制（`MAX_RESPONSE_BODY_BYTES = 4 MiB`）：native provider 成功 / 错误响应、Responses SSE 累积、连接测试与模型发现先校验 `Content-Length` 再按 chunk 累计，超限返回 `response-byte-limit` causeCode 或退回状态码分类，不保留完整响应内容（见 [ZP-2026-0017](../../tasks/done/ZP-2026-0017-native-ai-response-budget.md)）。genai 层的解析内容预算仍为 4 MiB；但 `genai` SDK 内部原始 HTTP body、错误 body 的读取仍缺乏前置字节上限。SDK 使用 `reqwest 0.13`，现有 native adapter 仍使用 `0.12`，暂时共存；新增 TLS / 压缩依赖需纳入后续打包验证。

### 开发环境请求证据

`ai_stream_text_chat` 的 Pi、rust-genai 和 legacy HTTP 三条路线共享独立 requestId、请求阶段与终态。前端 `diagnosticContext` 将 trace / conversation / message 身份带入 native；未知内部错误保留 causeCode 和失败阶段，用户可见类别为 `unknown`。debug 默认创建受限详细 JSONL，`ZPET_CHAT_DIAGNOSTICS=off`、`0` 或 `false` 关闭，release 不能开启正文采集。

三条路线都记录凭据解析后的 `request-assembled` 和归一化回复。`backend-selected` 表达请求前后端选择；`native-http` 附带固定 `fallbackReason`，CLI 默认汇总后端与原因计数，缺失原因标记为 `unrecorded`（非流式不在此采集范围）。legacy HTTP 额外记录实际 `request-body`、HTTP 错误和非流式响应正文；Pi 的 `worker-diagnostic` 包含 `provider.request` 实际 SDK 请求以及 HTTP 错误预览。genai 提供应用组装输入、可提取的 HTTP / SDK 错误详情与归一化回复，不承诺最终 wire request。原始 SSE 不逐 token 保存，回复先合并再脱敏。诊断文件的限额不替代上游 SDK 网络读取预算。

连接测试与 auth-status 现有独立 requestId 和请求终态；选中 Pi 时 operation worker 的实际 SDK 请求、HTTP 错误、reasoning 选择、终态与可见文本是否存在进入相同私有 stderr 通道。stdout 仍只有业务协议，取消与错误路径回收 worker 并有界排空 stderr。固定 16-token probe 不因推理预算耗尽而增加上限或把空文本视为成功；目录声明 reasoning off 不受支持时使用 provider default，并记录这一事实，不冒充已关闭推理。

正文与工具上下文属于私人开发证据，凭据脱敏、图片省略，普通低敏 SQLite 和剪贴板导出不读取它们。浏览器 / SDK fallback、非流式 `ai_complete_text_chat` 不在本次详细日志范围内；旧 native 连接测试仅有外层阶段，不具有 Pi worker 的最终 wire 证据。文件位置、7 天 / 200 请求 / 64 MiB / 单请求 4 MiB 预算、截断解释与 `npm run ops:chat-diagnostics -- --latest` 用法统一见 [本机诊断架构](../local-diagnostics.done.md)。

### Provider Registry

负责整理当前应用可用的 provider 列表。

它应记录：

- provider id，例如 `openai`、`anthropic`、`gemini`、`openrouter`、`openai-compatible`
- provider 展示名
- 需要的 credential 类型和配置项
- 默认 base URL 或用户可配置 base URL
- 支持的模型列表或模型发现方式
- provider 是否支持流式输出、工具调用、图片输入等能力

Registry 不负责保存 API key，也不负责控制 UI。它只回答“这个 provider 如何被 gateway 识别和初始化”。

OpenAI-compatible endpoint 应作为通用 provider 分类进入 registry；WeCode、OpenCode Go 这类服务品牌不进入 provider registry。需要面向用户暴露的服务模板由 `src/ai/ai-service-preset-catalog.ts` 承接，并在保存后落回 provider/baseURL/apiFormat/modelId 这些运行时字段；其中 `baseURL` 的用户心智是 API 根路径。

当前代码位置：`src/ai/ai-provider-registry.ts`、`src/ai/ai-service-preset-catalog.ts`。

### Model Metadata

负责把 provider model 整理成应用内统一模型描述。

统一模型描述至少应包含：

- provider id
- model id
- 展示名
- context limit
- output limit
- 输入能力：text、image、audio、pdf 等
- 输出能力：text 等
- 是否支持 streaming
- 是否支持 tool call
- 是否支持 reasoning 或 provider-specific thinking 字段

桌宠聊天第一阶段以 text streaming 为基础能力；图片输入由 `resolveAiModelRoute(...).vision` 和连接 / 模型 metadata 中的 `supportsVision` 显式控制。OpenAI-compatible endpoint 不能只因为协议兼容就默认支持图片；只有当前 route 拥有 native image-part transform 且当前 model 明确 `supportsVision: true` 时，Gateway 才会允许 image parts 进入 native adapter。OpenAI Responses、OpenAI-compatible chat-completions、Anthropic Messages 和 Gemini GenerateContent 的低风险动作建议 tool calling 作为 advanced 能力切片保留，但由 `src/ai/ai-pet-action-tool-call-policy.ts` 控制，MVP 前默认 disabled。Provider-level metadata 只能表达 provider 默认路线的大致能力；用户可见的动作能力和 endpoint path 摘要必须同时区分 `resolveAiModelRoute(...).toolCalls` 能力与当前 product runtime policy，因为同一个 provider 可能同时提供 native tools 路线、`ai-sdk-adapter-fallback` 仅文本路线，或 OpenAI-compatible 下的模型级请求格式覆盖路线。

当前模型发现已经作为连接级能力进入 provider integration 边界：`src/ai/ai-tauri-model-discovery-runner.ts` 调用 Tauri `ai_discover_models` command，Rust 侧经 `src-tauri/src/commands/ai.rs` 命令入口进入 `src-tauri/src/commands/ai/discovery.rs`，使用当前连接的 provider、base URL、`apiFormat`、credential ref 和 credential policy 发起最小 `/models` 请求。第一阶段支持 OpenAI、OpenAI-compatible 和 OpenRouter；本地 OpenAI-compatible 服务在 credential policy 允许时可以无 key 发现模型，Anthropic 与 Gemini 仍依赖内置推荐与手动模型，后续按各自 API 能力补齐。Discovery 输出统一的 `AiDiscoveredModel[]`，只包含模型 ID、展示名和少量脱敏能力字段，不把 provider 原始响应、Authorization header 或包含 key 的 URL 返回给 UI。设置层会把这些脱敏字段合并进连接级 `AiConnectionModel[]` metadata，同时继续保留 `modelIds` 作为兼容模型 ID 列表；远端 `supportsToolCalls` / `supportsVision` 只表达发现结果，不能覆盖 route-level 动作能力判定。`AiConnectionModel.apiFormat` 是用户手动维护的运行路线覆盖，远端刷新不能删除或静默覆盖该字段。

公共 Pi 目录是另一条无凭据候选来源：`ops/pi/model-catalog-dev.mjs` 在构建期从已注册 provider factory 生成有界 `model-catalog-data.json`，生产只打包该快照和 `model-catalog-worker.mjs`，不把 `providers/all` 导入运行时。`src-tauri/src/commands/ai.rs` 的 `ai_get_model_catalog` 通过 `src-tauri/src/commands/ai/pi_transport.rs` 的 protocol 7 `catalog-list` 请求读取该快照；`src/ai/ai-tauri-model-catalog-runner.ts` 和 `src/ai/ai-model-catalog.ts` 校验并投影 `profileId`、`upstreamProviderId`、`catalogRevision`、binding 摘要、模型能力和分页 cursor。投影结果只作为 `source: "catalog"` 候选，保留用户已有成员，不能改写 added / enabled / default / 手工 apiFormat，也不能替代连接级 `/models`、连接测试或真实账号权限判断。

### Provider Adapter

负责把统一请求转换为 SDK 可接受的调用。

第一阶段 adapter 应优先使用 AI SDK 生态中的 provider 包：

- OpenAI：`@ai-sdk/openai`
- Anthropic：`@ai-sdk/anthropic`
- Gemini：`@ai-sdk/google`
- OpenRouter：`@openrouter/ai-sdk-provider`
- OpenAI-compatible：`@ai-sdk/openai-compatible`

如果某个 provider 不在内置集合中，优先让用户配置 OpenAI-compatible endpoint，而不是立即引入新的私有协议。

当前路由层已经把协议覆盖显式命名为 `AiApiFormat`。波次 3 后的稳定格式覆盖为：

- `openai-responses`：OpenAI-compatible Responses 路线，Tauri native command 请求 `/v1/responses`
- `openai-chat-completions`：OpenAI-compatible `chat/completions` 路线，Tauri native command 请求 `/chat/completions`
- `anthropic-messages`：Anthropic 官方 provider 默认路线，或 OpenAI-compatible 单模型覆盖路线；Tauri native command 请求当前 base URL 的 `/messages`；请求使用 `x-api-key`、`anthropic-version`、顶层 `system` 和 `messages`，仅在 `enablePetActionTools` 显式开启时携带 `tools[].input_schema` 并解析 `tool_use`
- `gemini-generate-content`：Gemini 官方 provider 默认路线，或 OpenAI-compatible 单模型覆盖路线；Tauri native command 请求 `/v1beta/models/{model}:streamGenerateContent?alt=sse`；请求使用 `x-goog-api-key`、`contents`、`systemInstruction` 和 `generationConfig`，仅在 `enablePetActionTools` 显式开启时携带 `tools[].functionDeclarations` 并解析 `functionCall.args`
- `ai-sdk-adapter-fallback`：OpenAI、OpenRouter 通过 AI SDK provider adapter 兼容发起；Anthropic 与 Gemini 也保留显式 fallback 作为兼容逃生路线。该格式按 route 保留动作能力矩阵，但只有 product runtime policy 显式开启时才会注入 `suggest_pet_action` tools 并解析 SDK `tool-call` part；Anthropic / Gemini 显式 fallback 仍保持仅文本兼容

`apiFormat` 是运行时协议选择依据；provider id 继续表达服务商或兼容入口，不能单独承担请求格式判断。

当前代码位置：`src/ai/ai-tauri-text-chat-runner.ts`、`src/ai/ai-sdk-text-stream-runner.ts`、`src/ai/ai-pet-action-tool-call-policy.ts`、`src-tauri/src/commands/ai.rs` 和 `src-tauri/src/commands/ai/`。默认 runner 根据 `resolveAiModelRoute` 返回的 `apiFormat` 选择 native endpoint 或 SDK fallback；OpenAI-compatible Responses 路线使用 OpenAI Responses API `/v1/responses`，请求体使用 `input`、`reasoning`、`store` 与 `stream`，text / image parts 分别转成 `input_text` / `input_image`，只有 `enablePetActionTools` 显式为 true 时才加入 `tools` 并在 endpoint 不支持时重试无工具请求；显式选择 `openai-chat-completions` 的 OpenAI-compatible 配置使用 `/chat/completions`，纯文本消息保持 string content，含图片时把 `content` 转成 text / `image_url` parts array，只有显式启用时才发送 function tool schema 并解析 `message.tool_calls` 为内部动作建议；Anthropic 官方 provider 默认使用 `/v1/messages`，把 system 消息提升为顶层 `system` 字段，并把 text / image parts 转成 text block / base64 image source block，只有显式启用时才把 `suggest_pet_action` 转成 Anthropic `input_schema` 工具；Gemini 官方 provider 默认使用 `streamGenerateContent`，把 system 消息映射为 `systemInstruction`，把 image part 转成 `inlineData`，只有显式启用时才把 `suggest_pet_action` 转成 Gemini function declaration。其他 provider 仍可通过 `src/ai/ai-sdk-text-stream-runner.ts` 作为兼容 fallback，按 provider 动态 import 对应 SDK 包；SDK fallback 当前通过 text-only adapter 保持纯文本兼容，不发送图片 parts；SDK fallback 也只在 route-level `toolCalls` 与 product runtime policy 同时允许时注入应用级 `suggest_pet_action` tool，并只把合法 `tool-call.input` 规范化成 `pet-action-suggestion` chunk。

### Tool Schema Adapter and Action Capability

`apiFormat` 决定当前 route 是否具备 AI 动作 tool-call 能力；是否真正请求工具还要叠加 `AI_PET_ACTION_TOOL_CALLS_ENABLED`。当前能力矩阵如下：

| `apiFormat` | tool schema adapter | action chunk | fallback 行为 |
| --- | --- | --- | --- |
| `openai-responses` | 显式启用时 `suggest_pet_action` -> `tools[].type/name/parameters` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `openai-chat-completions` | 显式启用时 `suggest_pet_action` -> `tools[].function` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `anthropic-messages` | 显式启用时 `suggest_pet_action` -> `tools[].input_schema` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `gemini-generate-content` | 显式启用时 `suggest_pet_action` -> `tools[].functionDeclarations` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `ai-sdk-adapter-fallback` | route-level `toolCalls: true` 且 runtime policy enabled 时注入 AI SDK `tools.suggest_pet_action` | OpenAI / OpenRouter fallback 能力保留；默认不消费 | 显式启用且 provider 拒绝 tools 时重试无工具文本请求 |

四条 native 路线共享同一套业务 schema，只在外层转换 provider 方言；当前 `actionToken.enum` 由 Rust 侧 `PET_ACTION_TOOL_ACTION_TOKENS` 统一生成。SDK fallback 路线在 TypeScript 侧通过 `src/ai/pet-action-tool-schema.ts` 复用同一批可建议动作 token，OpenAI 官方 provider 与 OpenRouter 的 route capability 仍为 `toolCalls: true`；Anthropic / Gemini 显式 fallback 仍保持 `toolCalls: false`，不应被 UI 或诊断表达成支持结构化动作建议。

结构化动作能力判断的事实来源是 route resolver 输出的 `AiModelRoute.toolCalls`，而运行时是否发送 / 消费 provider tool-call 的事实来源是 `AI_PET_ACTION_TOOL_CALLS_ENABLED`。设置页、连接诊断和 runner 都应消费同一条 route 结果并叠加 product runtime policy；用户可见诊断把 route endpoint kind 格式化为 `POST /responses`、`POST /chat/completions`、`POST /messages`、`POST /models/{model}:generateContent` 或 SDK adapter。基础表情反馈来自文本聊天通用的本地生命周期与 assistant emoji 情绪路由，不由 `toolCalls` 决定；诊断和设置 UI 不应把 native route 支持结构化动作但当前运行时暂未启用误导成普通聊天没有桌宠反馈。

### Provider Transform

负责处理 provider 或代理服务的兼容差异。

允许处理的内容包括：

- provider options key 映射
- base URL / header 注入
- reasoning 字段归一化
- tool call id 或 tool result 兼容
- 空内容、异常 finish reason、代理服务返回格式的安全处理

Transform 只能输出 gateway 内部统一事件，不应把 provider 原始响应暴露给 `Pet Runtime`、`Control Surface` 或桌宠套组。

## 请求流程

当前第一阶段聊天请求遵循下面的顺序：

1. 聊天入口提交用户消息、可选图片附件 parts、provider id、model id、suite id 和可选 API 根路径。
2. AI Gateway 按当前连接的 credential policy 从本机 credential 边界读取 provider key 或连接信息；无需 key 的本地 OpenAI-compatible 路线可以跳过读取。
3. Provider Registry 校验 provider，并把 provider / model / API 根路径交给 route resolver。
4. Route resolver 返回包含 `apiFormat` 的 model route；Provider Adapter 或 Tauri native command 根据 `apiFormat` 选择 `/v1/responses`、`/chat/completions`、`/v1/messages`、Gemini `streamGenerateContent` 或 SDK fallback，并把诊断路径脱敏收口为 `POST /...` 摘要。
5. Provider Transform 把 provider-neutral text / image parts 转成当前 `apiFormat` 的请求体；图片 data URL 只在 Gateway/native adapter 内部用于 provider 请求，不进入诊断、action event 或套组导出。
6. Provider Transform 把 Tauri command / SDK / provider 响应转成 gateway 内部统一 stream；tool call 会先按当前 `apiFormat` 解析，再规范化为动作建议 chunk。
7. AI Gateway 输出应用级 chat event，交给聊天 UI 消费。

接入 suite-scoped persona / prompt 时，应把它作为 Gateway 入参或上游上下文装配步骤加入，不应让 provider adapter 直接读取套组数据；具体 provider / model / API 根路径仍来自 app-scoped settings。

这个流程中，运行时只看到“正在思考、文本增量、建议情绪、建议动作、结束或错误”等应用级信号，不应知道 OpenAI、Anthropic 或 Gemini 的私有字段。

## 配置来源

Provider 接入允许三类配置来源，但必须保持数据归属清晰：

### Suite-scoped Persona Context

可以随桌宠套组保存和导出的非敏感偏好，例如：

- 这只桌宠的回复风格
- 这只桌宠偏好的能力，例如更快回复或更强推理

这些字段只能描述“如何回应”，不能指定具体 provider、model 或 API 根路径。导入别人分享的套组后，如果本机没有可用 AI 连接设置，AI Gateway 应返回需要补充连接设置的状态。

### App-scoped Provider Settings

留在本机应用配置中的连接设置，例如：

- 当前用户启用了哪些 provider
- OpenAI-compatible endpoint 的 API 根路径
- provider 展示排序
- 最近使用的 provider / model

这些设置可以影响本机体验，但不应跟随套组分享。

### Credential-scoped Secrets

API key、access token、refresh token、账号凭据和私有代理认证必须走 `AI Credential Boundary`，不得进入 provider registry JSON、suite export 或普通 UI 状态。

## Error Handling

Provider Integration 层应把错误分成应用可理解的类别：

- `missing-credential`：当前 provider 或 service preset 需要本机凭据，但当前连接缺少可用 key
- `invalid-credential`：key 存在但 provider 拒绝；账号被服务商拒绝的计费类错误（余额不足 / 402 / insufficient balance body，ZP-2026-0090）也归入此类
- `provider-unavailable`：provider 或网络不可用
- `model-unavailable`：模型不存在、下线或当前账号不可用
- `rate-limited`：provider 返回限流
- `request-timeout`：请求或流式响应超时
- `unsupported-capability`：当前模型不支持请求所需能力
- `unknown`：本地执行或未分类错误；已知 native 原因以受限 causeCode 和 failureStage 保留

聊天 UI 可以展示这些类别；桌宠运行时可以把失败转成困惑、委屈或回到 idle。UI 不应直接展示 provider 原始错误中的敏感 header、key 片段或完整请求 payload。

## Current Scope and Non-goals

本文档不定义：

- 聊天窗口 UI 布局
- 桌宠情绪和动作的具体素材映射
- API key 的具体本机凭据文件与 legacy keychain 命令实现由 `docs/architecture/ai/ai-credential-boundary.done.md` 和 `src/ai/ai-tauri-credential-persistence.ts` 承接
- OpenClaw / MCP / 外部 agent gateway 的完整协议
- `PetActionIntent` / dispatcher 的内部动作意图链路；该边界由 `docs/architecture/ai/ai-pet-action-intents.done.md` 定义
- 云端账号体系或远程同步
- 让 LLM 任意执行本机命令或修改套组配置

## Invariants

长期维护时必须守住以下规则：

- Provider 私有协议只能存在于 AI Gateway 内部
- UI、运行时和套组数据不能依赖 provider 原始响应结构
- Provider-native tool/function calling 只能作为 AI Gateway 内部结构化输出手段；下游只能消费规范化后的应用级事件或动作意图
- 第一阶段优先支持 text streaming chat 与受控图片输入 MVP，不用为了未来 agent 能力扩大默认权限
- 图片输入必须由 route transport / model 的 vision capability 显式放行；AI SDK fallback 保持 text-only adapter，OpenAI-compatible endpoint 默认不因协议兼容开放图片
- 新 provider 默认先评估是否可通过 AI SDK 或 OpenAI-compatible adapter 接入
- Provider metadata 可以描述高级能力，但不能让未实现能力阻塞基础聊天
- API key 与 access token 永远不属于可分享套组

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/architecture/state/pet-suite-profile-boundary.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
