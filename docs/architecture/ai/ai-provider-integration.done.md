# AI Provider Integration

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-30（ZP-2026-0188 模型思考能力与端点映射）
> 更新触发：新增或移除 LLM provider、切换 AI SDK / provider SDK、模型元数据结构变化、聊天流式协议、emoji 情绪路由或工具调用能力变化

## 职责

`AI Provider Integration` 定义 `z-pet` 第一阶段 LLM 聊天如何接入各家模型服务。

它的核心结论是：**provider 品牌和请求格式要拆开；z-pet 拥有应用契约与连接边界，模型执行统一交给 Pi 私有 Node worker，自有 native wire adapter、rust-genai 适配层与 WebView AI SDK fallback 已随 ZP-2026-0129 退役删除。** 长期职责以 [ADR 0003](../../KB/decisions/0003-pi-provider-and-credential-ownership.md) 为准，不再扩大自有 provider wire adapter。

这篇文档只定义 provider 接入路线。AI persona 与 prompt assembly 边界由 `docs/architecture/ai/ai-pet-persona.done.md` 定义；API key 与敏感凭据边界由 `docs/architecture/ai/ai-credential-boundary.done.md` 定义；聊天结果如何变成桌宠情绪和动作事件由 `docs/architecture/ai/ai-chat-runtime-events.done.md` 定义；模型 tool/function calling、structured JSON 和外部 agent payload 如何收口成受控动作意图由 `docs/architecture/ai/ai-pet-action-intents.done.md` 定义。

## Route Decision

第一阶段采用下面的技术路线：

1. `AI Gateway` 是唯一能直接理解 provider 的模块。
2. Provider 请求优先通过成熟 SDK 统一发起，前端和运行时不直接拼接各家 HTTP payload。
3. 默认 provider 集合至少覆盖：OpenAI、Anthropic、Google Gemini、OpenRouter、OpenAI-compatible endpoint。
4. 模型、上下文长度、输出长度、是否支持 tool call / reasoning / vision 等能力通过 metadata 进入 gateway，而不是散落在 UI 判断里。
5. Provider-specific 差异只允许存在于 gateway 内部的 adapter / transform 层。
6. Provider / model 路由必须显式解析出 `apiFormat`，当前稳定格式为 `openai-responses`、`openai-chat-completions`、`anthropic-messages` 与 `gemini-generate-content`；请求构造、stream 解析、tool schema 与连接诊断应优先基于 `apiFormat` 判断，而不是继续把协议差异隐含在 provider id、model id 或 API 根路径特例中。

第一阶段默认仍以 text streaming chat 为基础能力，并已落地图片输入 MVP。OpenAI-compatible Responses API、OpenAI-compatible chat-completions、Anthropic Messages API 与 Gemini GenerateContent 路径保留低风险 `suggest_pet_action` tool calling 切片和 parser，但 MVP 前产品运行时默认不向 provider 发送该 tool schema，也默认不消费 provider 返回的 pet action tool-call suggestion。MVP 前普通聊天的基础表情反馈优先通过 assistant emoji 情绪路由推进，因此“不支持 tool-call”或“结构化动作建议暂未启用”不等于“完全没有桌宠表情反馈”；但系统仍不能通过扫描 assistant 普通文本关键词生成情绪或动作建议。tool call、reasoning、vision、audio、PDF 等更完整模型能力可以进入 metadata，但不能让下游依赖 provider 私有工具协议；图片输入只能通过 Gateway 的 provider-neutral image part 进入 native adapter，未来显式启用的 tool call 也只能在 AI Gateway 内部转换为 provider-neutral 的应用级事件或 `PetActionIntent`。

长期上可以参考 OpenCode 的分层方式：Models.dev 或同类模型元数据提供 provider / model 信息（z-pet 经 Pi 官方生成目录消费），模型请求和流式协议由锁定的 Pi SDK 负责，应用自己维护本地 provider / model 连接设置、凭据和兼容转换。

## 默认 Provider 与 OpenAI-compatible 配置

截至 2026-12-06，默认聊天连接使用 OpenAI 官方 provider 与 `gpt-6.2-sol`。Provider catalog 仍只表达底层 provider preset：`openai`、`anthropic`、`gemini`、`openrouter` 和 `openai-compatible`。随包推荐快照的本轮核对与变更见 [AI 模型推荐目录审计](../../material/reports/ai-model-recommendation-catalog-audit-2026-12-06.md)。

OpenCode Go 不作为 provider id；它作为用户可见的 service preset 映射到 `openai-compatible + https://opencode.ai/inference/go/openai/v1 + openai-chat-completions`，当前默认 `kimi-k3.1-pro`，推荐模型还包括 `kimi-k3`、`kimi-k2.7-code`、`deepseek-v4.1-flash`、`deepseek-v4-pro` 与 `glm-5.3-flash`。该订阅目录随官方文档更新，远端 `/models` 可能返回订阅范围外的更宽目录，设置界面仍只把供应商事实源明确列出的订阅模型作为内置推荐。OpenCode Go 的 Pi 请求还会附带固定的 `x-opencode-session: z-pet` 会话头。旧 `/zen/go/v1` 地址已由上游停用；Console 按量 `/inference/openai/v1` 与 Go 订阅 `/inference/go/openai/v1` 是不同路由，Go 额外用量需单独启用。

智谱 GLM 同样不新增 provider id（ZP-2026-0090）：BigModel 通用（`https://open.bigmodel.cn/api/paas/v4`）、BigModel Coding Plan（`https://open.bigmodel.cn/api/coding/paas/v4`）、Z.ai 通用（`https://api.z.ai/api/paas/v4`）与 Z.ai Coding Plan（`https://api.z.ai/api/coding/paas/v4`）四个 service preset 全部落到 `openai-compatible + 各自官方根地址 + openai-chat-completions`，复用统一 Pi transport、连接测试与 `/models` 发现。服务选择器把四条路线放在同一 GLM 家族组中；模型候选合并显示其推荐 ID，并标明通用 API / Coding Plan 与 BigModel / Z.ai 适用范围，不会因展示合并而更改 endpoint、套餐、Key 或账号可用性。z-pet 不实现 ZCode 式账号登录，也不读取 ZCode 本地配置；原端点调研见 [material 报告](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)。

Ollama、LM Studio、llama.cpp 和 vLLM 这类本地服务也不新增 provider id，而是作为用户可见 service preset 映射到 `openai-compatible + localhost API 根路径 + openai-chat-completions`，并由 service preset catalog 的 credential policy 表达无需或可选 API key。自定义兼容服务继续走 `custom-openai-compatible` service preset，允许高级用户手动填写任意兼容 endpoint；用户粘贴完整 `/chat/completions`、`/messages`、`/responses` 或 `/models` 时会规整为 API 根路径。`resolveAiModelRoute` 会把 `openai-compatible` 的默认路线解析为 `apiFormat: openai-responses`，显式选择 `openai-chat-completions` 时走通用 chat-completions 路线；连接内单个模型也可以通过 `AiConnectionModel.apiFormat` 覆盖连接默认，而 OpenCode Go 的推荐模型都继承 `openai-chat-completions`。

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
- `src/ai/ai-model-routing.ts`
- `src/ai/ai-tauri-text-chat-runner.ts`
- `src/chat/pet-chat-ai-responder.ts`
- `src-tauri/src/commands/ai.rs`
- `src-tauri/src/commands/ai/`

### Pi Execution Layer

macOS Apple Silicon / Windows x64 的全部受支持聊天、标题、图片、连接 probe 与 auth-status 请求统一路由到 Pi 私有 Node worker 执行；自有 native wire adapter、rust-genai 适配层与 WebView AI SDK fallback 已随 ZP-2026-0129 删除，不再保留 `ZPET_AI_BACKEND` / `backend` 回滚开关，某路线出问题时通过回退整个已验收应用版本处理。安装包包含独立执行资源与固定版本私有 Node 24；用户无需准备运行时。文件助理在完整聊天窗口的受支持 Pi 路线自动启用，图片 parts 与受控工具可在同轮共存，完整配置、能力矩阵、打包与生命周期见 [Pi 执行层](./pi-execution-layer.done.md)。

OpenAI 官方默认 Responses、OpenRouter 默认 Chat、显式模型级 Chat 覆盖与 openai-compatible 单模型 A/G 协议覆盖均按各自 `apiFormat` 进入同一 Pi transport。聊天、标题、auth-status 与连接 probe 共用连接 resolver 与临时凭据 store。模型 ID、协议和规整后的显式 endpoint 保真；四种协议的可执行目录元数据均要求服务预设、目录 provider、上游模型 ID、协议和实际根地址精确匹配。`required` / `optional` / `none` 沿用连接策略，无密钥请求不发送 Authorization，也不读取环境凭据。

Pi 使用 `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 1.5.2，Agent 管理本次请求生命周期，模型 SDK 执行 HTTP / SSE。每次调用新建 Node 进程，借用既有本机凭据、persona / 历史投影和 Channel 事件；不读取 Pi / OpenCode 配置、不保存额外会话。图片经 v7 worker 契约以 user 消息 `parts` 携带（全部受支持格式），由 Pi 适配器转为各家图片 payload。assistant emoji 仍进入 Gateway 的受控表情反馈；结构化 `suggest_pet_action` 保留 debug、当前桌宠窗口与 `ZPET_PI_PET_FEEDBACK=1` 门控、参数校验与一次调用预算。Pi 工具参数 schema 使用 JSON Schema 与 pi-schema coercion；z-pet 在 Pi 解析后继续逐项比较原始 JSON 并运行 host 白名单校验。Pi 1.5.1 在含工具调用历史的无工具轮次省略 Chat Completions 空 `tools` 字段；可受理旧网关要求空列表的模型级兼容元数据。请求失败不会自动重放到其他后端。标题等非流式请求收集同一 Pi 流，标题与 probe 均关闭文件、搜索、应用和桌宠动作工具。

当前正式文件 / 终端工具由 native assistant broker 负责作用域、审批、取消与记录，协议 v7 同时承载搜索、应用工具、图片工具及独立桌宠建议预算；旧 `--pi-file-tools` 和固定测试目录实验已经被替代。现行权限与工具契约见 [助理工作空间架构](./companion-assistant-workspace.done.md) 与 [Pi 执行层](./pi-execution-layer.done.md)；[ZP-2026-0021](../../tasks/done/ZP-2026-0021-pi-file-tool-experiment.md) 仅保存早期实验历史。

Pi npm 包是构建输入，打包后的 JavaScript 与完整第三方许可作为 Tauri 资源交付，不进入 WebView bundle。当前支持 macOS Apple Silicon 与 Windows x64，Linux 尚不选择 Pi。许可边界、安装包与验收记录见 [ZP-2026-0022](../../tasks/done/ZP-2026-0022-pi-integration-readiness.md)，早期真实聊天证据见 [ZP-2026-0020](../../tasks/done/ZP-2026-0020-pi-chat-experiment.md)。

聊天与标题共用 protocol 11 的思考选择。Pi SDK 序列化匹配目录的 effort 和开关，worker 在请求发出前按当前随包清单复核。目录中的旧选择失效时，该次请求使用自动。自定义思考映射经 `reasoning-request.mjs` 校验绑定与字段路径后，在最终 JSON 请求体中写入声明的一个标量字段。模型配置和编辑规则见 [AI Provider Configuration](./ai-provider-configuration.done.md)。

### rust-genai Native Transport（已退役）

native transport 曾于 2026-09-13 起迁移到稳定版 `genai = 0.6.5`（第一切片见 [ZP-2026-0019](../../tasks/done/ZP-2026-0019-rust-genai-chat-transport.md)），承接四格式流式 / 非流式文本与图片输入。随着 ZP-2026-0129 完成全路线 Pi 迁移，`genai_transport/` 目录、`genai` crate 依赖与相关 fallback 路由已于 2026-10-22 删除；当时迁移范围、模型保真排除规则与端点规整细节见该任务历史记录，其中仍有效的不变量（显式根地址、无密钥不发 Authorization、流式终态判定、响应预算）已由 Pi transport 与 Gateway 边界继承。

### 开发环境请求证据

`ai_stream_text_chat` 的 Pi 路线使用独立 requestId、请求阶段与终态。前端 `diagnosticContext` 将 trace / conversation / message 身份带入 native；未知内部错误保留 causeCode 和失败阶段，用户可见类别为 `unknown`。debug 默认创建受限详细 JSONL，`ZPET_CHAT_DIAGNOSTICS=off`、`0` 或 `false` 关闭，release 不能开启正文采集。

Pi 路线记录凭据解析后的 `request-assembled` 和归一化回复；`worker-diagnostic` 包含 `provider.request` 实际 SDK 请求以及 HTTP 错误预览。原始 SSE 不逐 token 保存，回复先合并再脱敏。诊断文件的限额不替代上游 SDK 网络读取预算。

连接测试与 auth-status 现有独立 requestId 和请求终态；operation worker 的实际 SDK 请求、HTTP 错误、reasoning 选择、终态与可见文本是否存在进入相同私有 stderr 通道。stdout 仍只有业务协议，取消与错误路径回收 worker 并有界排空 stderr。probe 在请求前按 [Pi 输出预算规则](./pi-execution-layer.done.md) 选定上限，使用服务端默认思考行为，并以非空助手文本作为生成验证证据。

正文与工具上下文属于私人开发证据，凭据脱敏、图片省略，普通低敏 SQLite 和剪贴板导出不读取它们；非流式 `ai_complete_text_chat` 不在详细日志范围内。文件位置、7 天 / 200 请求 / 64 MiB / 单请求 4 MiB 预算、截断解释与 `npm run ops:chat-diagnostics -- --latest` 用法统一见 [本机诊断架构](../local-diagnostics.done.md)。

z-pet 自有的 native HTTP 响应读取（当前为连接级 `/models` 模型发现的最小请求）仍由 `src-tauri/src/commands/ai/response_budget.rs` 统一限制（`MAX_RESPONSE_BODY_BYTES = 4 MiB`，见 [ZP-2026-0017](../../tasks/done/ZP-2026-0017-native-ai-response-budget.md)）：先校验 `Content-Length` 再按 chunk 累计，超限返回 `response-byte-limit` causeCode，不保留完整响应内容。模型聊天请求的响应预算由 Pi worker 协议帧上限承担。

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

当前模型发现已经作为连接级能力进入 provider integration 边界：`src/ai/ai-tauri-model-discovery-runner.ts` 调用 Tauri `ai_discover_models` command，Rust 侧经 `src-tauri/src/commands/ai.rs` 命令入口进入 `src-tauri/src/commands/ai/discovery.rs`，使用当前连接的 provider、base URL、`apiFormat`、credential ref 和 credential policy 发起最小 `/models` 请求。第一阶段支持 OpenAI、OpenAI-compatible 和 OpenRouter；本地 OpenAI-compatible 服务在 credential policy 允许时可以无 key 发现模型，Anthropic 与 Gemini 仍依赖内置推荐与手动模型，后续按各自 API 能力补齐。HTTP 2xx 且正文包含可解析的 `data` 模型列表时才更新成功时间。合法空列表返回零个模型，HTML、错误 JSON 或整表缺少可用模型 ID 时报告接口不兼容。Discovery 输出统一的 `AiDiscoveredModel[]`，只包含模型 ID、展示名和少量脱敏能力字段，不把 provider 原始响应、Authorization header 或包含 key 的 URL 返回给 UI。设置层会把这些脱敏字段合并进连接级 `AiConnectionModel[]` metadata，同时继续保留 `modelIds` 作为兼容模型 ID 列表；远端 `supportsToolCalls` / `supportsVision` 只表达发现结果，不能覆盖 route-level 动作能力判定。`AiConnectionModel.apiFormat` 是用户手动维护的运行路线覆盖，远端刷新不能删除或静默覆盖该字段。

公共 Pi 目录是另一条无凭据候选来源：`ops/pi/model-catalog-dev.mjs` 在构建期从已注册 provider factory 生成有界 `model-catalog-data.json`，生产只打包该快照和 `model-catalog-worker.mjs`，不把 `providers/all` 导入运行时。`src-tauri/src/commands/ai.rs` 的 `ai_get_model_catalog` 通过 `src-tauri/src/commands/ai/pi_transport.rs` 的 protocol 7 `catalog-list` 请求读取该快照；`src/ai/ai-tauri-model-catalog-runner.ts` 和 `src/ai/ai-model-catalog.ts` 校验并投影 `profileId`、`upstreamProviderId`、`catalogRevision`、binding 摘要、模型能力和分页 cursor。投影结果只作为 `source: "catalog"` 候选，保留用户已有成员，不能改写 added / enabled / default / 手工 apiFormat，也不能替代连接级 `/models`、连接测试或真实账号权限判断。

### Provider Adapter

负责把统一请求转换为 Pi worker 可接受的调用。

自有 SDK adapter 路线（OpenAI `@ai-sdk/openai`、Anthropic `@ai-sdk/anthropic`、Gemini `@ai-sdk/google`、OpenRouter `@openrouter/ai-sdk-provider`、OpenAI-compatible `@ai-sdk/openai-compatible`）已随 ZP-2026-0129 退役删除：这些包只在 WebView 内执行、需要明文 key 读回，且与 Pi transport 重复维护同一批协议。当前 provider 差异统一由锁定的 Pi SDK 公开 API 承接。

如果某个 provider 不在 Pi 已注册 factory 集合中，优先让用户配置 OpenAI-compatible endpoint，而不是立即引入新的私有协议。

当前路由层已经把协议覆盖显式命名为 `AiApiFormat`。收敛后的稳定格式覆盖为：

- `openai-responses`：OpenAI 官方默认路线（openai-compatible 显式 Responses 同），经 Pi `openAIResponsesApi` 请求 `/v1/responses`
- `openai-chat-completions`：OpenAI-compatible `chat/completions` 路线（OpenRouter 官方默认、单模型 Chat 覆盖同），经 Pi Chat Completions 请求 `/chat/completions`
- `anthropic-messages`：Anthropic 官方 provider 默认路线，或 openai-compatible 单模型覆盖路线；经 Pi `anthropicMessagesApi` 请求当前 base URL 的 `/v1/messages`
- `gemini-generate-content`：Gemini 官方 provider 默认路线，或 openai-compatible 单模型覆盖路线；经 Pi `googleGenerativeAIApi` 请求 `/v1beta/models/{model}:streamGenerateContent`

`apiFormat` 是运行时协议选择依据；provider id 继续表达服务商或兼容入口，不能单独承担请求格式判断。

当前代码位置：`src/ai/ai-tauri-text-chat-runner.ts`、`src/ai/ai-model-routing.ts`、`src/ai/ai-pet-action-tool-call-policy.ts`、`src-tauri/src/commands/ai.rs` 和 `src-tauri/src/commands/ai/`。runner 根据 `resolveAiModelRoute` 返回的 `apiFormat` 构造 Tauri 请求；Rust 侧按 `apiFormat` 解析 Pi provider / API 与端点 profile（openai → openai-responses、openrouter → openai-chat-completions、A/G legacy fallback 归一为各家协议），OpenRouter 官方预设的模型发现、连接测试和聊天均使用 `https://openrouter.ai/api/v1`，支持默认 Chat Completions 和显式 Responses。自定义 OpenAI-compatible 连接缺少根地址时，宿主在路由前返回 `missing-base-url`。provider-neutral text / image parts 经 v7 worker 契约投影进 Pi；模型 HTTP / SSE、图片 payload 转换（openai `input_image` / anthropic base64 source / gemini inlineData）与 tool-call 解析由 Pi SDK 完成，`suggest_pet_action` tool 仅在 `enablePetActionTools` 显式为 true 且 product runtime policy 允许时注入，合法 tool-call 被规范化为内部动作建议 chunk。

### Tool Schema Adapter and Action Capability

`apiFormat` 决定当前 route 是否具备 AI 动作 tool-call 能力；是否真正请求工具还要叠加 `AI_PET_ACTION_TOOL_CALLS_ENABLED`。当前能力矩阵如下：

| `apiFormat` | tool schema adapter | action chunk | fallback 行为 |
| --- | --- | --- | --- |
| `openai-responses` | 显式启用时 `suggest_pet_action` -> `tools[].type/name/parameters` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `openai-chat-completions` | 显式启用时 `suggest_pet_action` -> `tools[].function` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `anthropic-messages` | 显式启用时 `suggest_pet_action` -> `tools[].input_schema` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |
| `gemini-generate-content` | 显式启用时 `suggest_pet_action` -> `tools[].functionDeclarations` | 能力保留；默认不消费 | 显式启用且 endpoint 拒绝 tools 时重试无工具文本请求 |

全部路线共享同一套业务 schema，只在外层转换 provider 方言；当前 `actionToken.enum` 由 Rust 侧 `PET_ACTION_TOOL_ACTION_TOKENS` 统一生成，经 v7 worker 契约进入 Pi 工具声明。route capability 与 product runtime policy 共同决定是否注入；不应被 UI 或诊断表达成默认支持结构化动作建议。

结构化动作能力判断的事实来源是 route resolver 输出的 `AiModelRoute.toolCalls`，而运行时是否发送 / 消费 provider tool-call 的事实来源是 `AI_PET_ACTION_TOOL_CALLS_ENABLED`。设置页、连接诊断和 runner 都应消费同一条 route 结果并叠加 product runtime policy；用户可见诊断把 route endpoint kind 格式化为 `POST /responses`、`POST /chat/completions`、`POST /messages` 或 `POST /models/{model}:generateContent`。基础表情反馈来自文本聊天通用的本地生命周期与 assistant emoji 情绪路由，不由 `toolCalls` 决定；诊断和设置 UI 不应把 route 支持结构化动作但当前运行时暂未启用误导成普通聊天没有桌宠反馈。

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
4. Route resolver 返回包含 `apiFormat` 的 model route；Rust 侧按 `apiFormat` 解析 Pi provider / API 与端点 profile，把请求路由到共享 Pi worker，并把诊断路径脱敏收口为 `POST /...` 摘要。
5. Provider-neutral text / image parts 经 v7 worker 契约投影进 Pi，由 Pi SDK 转成当前 `apiFormat` 的请求体；图片 data 只在 Gateway / Pi adapter 内部用于 provider 请求，不进入诊断、action event 或套组导出。
6. Provider Transform 把 Pi worker 响应转成 gateway 内部统一 stream；tool call 会先按当前 `apiFormat` 解析，再规范化为动作建议 chunk。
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
- 图片输入必须由 route transport / model 的 vision capability 显式放行；openai-compatible endpoint 默认不因协议兼容开放图片
- 新 provider 默认先评估是否可通过 Pi factory 或 OpenAI-compatible adapter 接入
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
