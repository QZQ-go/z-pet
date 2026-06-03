# AI 服务商预设补全路线

> 类型：development task plan
> 创建日期：2026-06-01
> 状态：done
> 触发背景：AI 设置新建连接当前只有少量服务商模板，主流厂商覆盖不足；服务商配置又高度依赖厂商当前文档，需要先调研再实现
> 前置任务：`docs/development/done/ai-provider-form-flow-productization.md`、`docs/development/done/ai-service-preset-and-opencode-go.md`
> 关联长期文档：`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/product/AI桌宠聊天产品说明.md`

## 背景

当前 `src/ai/ai-service-preset-catalog.ts` 已经把用户可见的服务商模板从底层 provider / api format 中拆出来。新建 AI 连接时，用户看到的是服务商连接，而不是内部 route 字段。这条方向是正确的。

但当前服务商模板数量仍偏少，主要覆盖：

- OpenAI
- Anthropic
- Google Gemini
- OpenRouter
- 自定义 OpenAI 兼容服务
- OpenCode Go

对一个面向普通用户的桌宠 AI 聊天产品来说，主流模型厂商和本地模型入口不能缺。与此同时，服务商的 base URL、模型名、模型发现接口、兼容协议和 API Key 获取入口都可能随厂商变化，不能只靠记忆或二手资料直接写进代码。

因此本路线把后续补全拆成可持续的 Agent 工作范式：**每一批必须先做官方调研并更新矩阵，再改配置和测试**。

## 目标

- 补齐主流 AI 服务商预设，让普通用户在新建连接时能直接选择常见厂商。
- 保持首配流简单：选择服务商、填 Key / 地址、选模型、测试并保存。
- 把服务商信息沉淀成可追溯矩阵，避免未来不知道某个 base URL 或模型推荐从哪里来。
- 让后续 Agent 可以按批次独立推进，每批 3-5 个厂商或一组同类厂商。
- 所有新增服务商都必须有测试覆盖和文档状态回填。

## 非目标

- 不把 z-pet 变成通用 AI 网关后台。
- 不引入价格、额度、倍率、团队网关、多账号轮询、复杂代理规则或 provider marketplace。
- 不把 Azure OpenAI、Amazon Bedrock、LiteLLM、GitHub Models 等企业 / 高级网关作为本路线完成指标。
- 不要求一次性支持所有模型能力、价格信息、上下文窗口、reasoning 参数或视觉能力探测。
- 不让 API Key、credential ref、私有 endpoint 或 provider 原始响应进入桌宠套组导出、聊天历史或普通日志。
- 不把 `apiFormat`、endpoint path、provider id 重新暴露到普通主表单。

## 核心工作范式

后续 Agent 推进本路线时，必须按以下顺序工作。

### 1. 配置事实采集与校验

每个服务商不要求一开始就从官网文档地毯式查起。更高效的方式是先用成熟客户端或网关项目做配置种子，再对会影响可用性和安全性的字段做针对性校验。

推荐优先级如下：

1. 成熟 AI 客户端或网关项目的公开 provider catalog / 示例配置，用于快速得到候选 base URL、模型名、兼容协议和模型发现策略。可参考 Cherry Studio、Chatbox、Open WebUI、LobeChat、LibreChat 等；若参考 OpenClaw，应只把它当作外部 Gateway / agent backend 的配置参考，而不是普通厂商 provider catalog。
2. 服务商官方 API 文档、官方 OpenAI-compatible / Chat Completions / Responses / Messages 兼容说明、官方模型列表或官方 SDK 示例，用于校验关键字段。
3. 可控的实测验证，例如模型发现 endpoint、连接测试、返回错误分类和路径规整；实测不能写入任何真实 Key、私有 endpoint 或 provider 原始响应。
4. 只有在官方资料缺失或入口过于分散时，才把成熟客户端配置作为主要来源；此时必须在矩阵中标明 `client-derived`，并记录具体项目、文件或文档链接。

不得只凭记忆、博客、论坛或其他产品的旧配置直接实现 preset。也不应为了找一个官网页面无限消耗时间：如果两轮官方检索仍找不到稳定入口，可以先用成熟客户端配置和实测结果推进，但状态、来源和风险说明必须写进矩阵。

本仓库可把外部参考项目的只读浅克隆、索引或少量关键文件放在已忽略的 `local/reference/` 下，避免每次 Agent 工作都重新联网查目录。当前约定：

- `local/reference/openclaw`：OpenClaw 参考源码；只用于评估外部 Gateway / agent backend，不作为普通厂商 provider catalog。
- `local/reference/opencode`：OpenCode 参考源码；可用于快速定位成熟客户端的 provider、模型和兼容协议处理。
- 使用这些本地参考时，矩阵来源类型标为 `client-derived` 或混合来源，并记录项目名、commit hash 和具体文件路径。
- `local/reference/` 不是运行时依赖，`src/`、`src-tauri/` 和 `tools/z-pet-tool` 不得直接 import 或读取其中内容。

调研时至少记录：

- 服务商显示名。
- 服务商类别：官方云模型、聚合服务、本地模型、自定义兼容服务。
- 底层 provider 协议族：现有 `providerId` 是否足够表达；若不足，说明原因。
- API Key 获取或管理入口。
- 凭据策略：必填、可选、无需 API Key，或依赖本地服务鉴权。
- 推荐 base URL。
- 是否 OpenAI-compatible。
- 默认请求格式：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini GenerateContent 或 SDK fallback。
- 支持的请求格式。
- 推荐默认模型。
- 推荐模型列表。
- 是否支持远端模型发现。
- 模型发现 endpoint 或策略。
- 是否需要用户手动填写模型。
- API 地址是否应在普通主表单显示。
- 特殊说明：区域、路径规整、模型命名、认证方式、非标准兼容点等。
- 调研日期和来源链接。
- 来源类型：`official`、`client-derived`、`verified-by-smoke-test` 或混合来源。

### 2. 更新服务商矩阵

调研完成后，先更新本文的“服务商补全矩阵”。矩阵状态必须先从 `todo` 改为 `researched`，再进入代码实现。

矩阵字段不够时，可以扩展，但不要删除已有字段。矩阵至少保留 provider 协议族、默认请求格式、凭据策略、模型发现路径、主表单地址策略、来源类型、来源链接和实现记录，避免调研结果只沉在临时上下文里。状态含义：

- `todo`：已列入候选，尚未调研。
- `researched`：已完成关键字段校验，具备实现依据；来源可以是官方确认、成熟客户端配置加实测，或二者混合，但必须在矩阵中标明。
- `implemented`：配置、测试和文档回填已完成。
- `blocked`：官方资料不足或当前架构无法安全支持，需要说明原因。
- `deferred`：明确暂缓，不纳入本路线完成指标。

### 3. 实现服务商 preset

只有 `researched` 的服务商才能进入实现。

优先复用当前服务预设结构：

- `src/ai/ai-service-preset-catalog.ts`：新增或调整用户可见服务商模板。
- `src/ai/ai-provider-catalog.ts`：只有当现有 provider 协议族无法表达该服务时才调整。
- `src/ai/ai-model-discovery.ts` / `src/ai/ai-tauri-model-discovery-runner.ts`：只有新增发现策略时才调整。
- `src/console/ai-settings.ts` / `src/console/ai-settings-panel.ts`：只有 UI 需要承接新字段或特殊空态时才调整。

实现时应优先把主流 OpenAI-compatible 服务商作为 service preset，而不是新增底层 provider。底层 provider 只表达协议族或官方 SDK 路线，不表达品牌列表。

如果某个服务商是本地模型、私有部署或无 API Key 服务，必须先确认当前凭据、模型发现、连接测试和 UI 禁用态是否支持该凭据策略。当前代码默认把多数远端发现和连接测试视为需要凭据；不能只通过新增 catalog 数据把无 Key 服务塞进现有流程。

### 4. 补测试

每批至少覆盖：

- 新 preset 出现在服务商选择中。
- 选择 preset 后会写入正确的 `servicePresetId`、`providerId`、默认模型、推荐模型、默认 base URL、默认兼容模式和模型发现策略。
- 内建服务商不在普通主路径强迫用户填写 API 地址；需要地址的服务商会显示地址输入。
- 必填 Key、可选 Key 和无 Key 服务的表单禁用态、保存和测试逻辑都有覆盖。
- 模型推荐和远端发现失败不会删除手动模型或已有默认模型。
- 保存、测试连接和旧配置读取不破坏现有连接。

推荐验证命令：

```text
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-settings-store.test.ts
npm run build
```

如果只改 catalog 且影响范围更小，可以先跑更窄测试，但提交前仍应以 `npm run build` 作为类型和构建验证。

### 5. 回填状态

代码和测试完成后，把矩阵状态从 `researched` 改为 `implemented`，并补充实现日期、关键代码入口和验证结果。

如果新增的配置改变了用户可见能力，应同步检查：

- `docs/product/AI桌宠聊天产品说明.md`
- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`

只有长期边界或用户能力发生变化时才回填这些长期文档；单纯新增同类 service preset 可以只更新本文。

## 优先级与波次

### Wave 0：矩阵与测试护栏

目标：

- 固定本文工作范式。
- 确认 service preset catalog 的测试能覆盖新增服务商的核心字段。
- 如测试缺口明显，先补最小表驱动测试，降低后续批量新增风险。

验收：

- 后续 Agent 能从本文直接领取厂商批次。
- 新增 preset 不需要手动点 UI 才知道是否漏字段。

### Wave 1a：高命中国内兼容服务

优先补 OpenAI-compatible 成本低、用户命中高的国内服务：

- DeepSeek
- Qwen / DashScope
- Moonshot / Kimi
- SiliconFlow

验收：

- 每个服务商都有官方来源、默认 base URL、默认模型、推荐模型和模型发现策略说明。
- 普通用户可以不理解 `apiFormat` 完成连接。

### Wave 1b：高命中国际兼容服务

继续补国际常见 OpenAI-compatible 服务：

- Groq
- Mistral
- Perplexity
- MiniMax
- xAI

验收：

- 每个服务商都有官方来源、默认 base URL、默认模型、推荐模型和模型发现策略说明。
- 普通用户可以不理解 `apiFormat` 完成连接。

### Wave 2：本地模型与私有部署

本地入口是桌宠产品的重要能力，优先级不低于云厂商：

- Ollama
- LM Studio
- llama.cpp
- vLLM

架构前置：

- 为服务预设或 provider 描述补充凭据策略，至少区分必填 Key、可选 Key、无需 Key。
- 模型发现 runner 和 Tauri `ai_discover_models` 能在无 Key 本地服务上请求安全的本地模型列表；失败时返回可恢复错误，而不是把缺 Key 当作配置损坏。
- 连接测试能覆盖无 Key 本地服务；如果某服务需要本地鉴权，必须在矩阵中明确写出。
- AI 设置页的 API Key 输入、测试按钮禁用态和错误归因要跟随凭据策略，而不是默认所有服务都必须填 Key。

验收：

- 无 API Key 或可选 API Key 场景有清晰 UI 和测试覆盖。
- 本地模型发现失败时能引导用户手动模型，不把本地服务短暂不可用误判为配置损坏。

### Wave 3：国内常用补齐

继续补国内常见服务商：

- 智谱 GLM
- 火山 / 豆包
- 百度文心 / 千帆
- 腾讯混元

验收：

- 对非标准 OpenAI-compatible、特殊认证或特殊 path 的厂商，在矩阵中明确记录限制。
- 若当前架构不适合安全支持，状态改为 `blocked`，不要硬塞半可用配置。

### Deferred：高级 / 企业 / 网关类

以下不作为本路线完成指标，只有出现明确用户需求时再单独评估：

- Azure OpenAI
- Amazon Bedrock
- LiteLLM
- GitHub Models
- Together AI
- Fireworks AI
- ModelScope
- 302.AI 等聚合或企业网关

这些服务可能仍然可以通过“自定义 OpenAI 兼容服务”使用，但不要求在新建连接首屏做成一等卡片。

## 服务商补全矩阵

> 说明：本矩阵先列候选和波次。具体 base URL、模型、发现策略和来源必须在每批调研后补齐；未调研前不要把猜测写成事实。

| 服务商 | 波次 | 类别 | 状态 | 调研日期 | providerId | 默认格式 | Key 策略 | 默认模型 | 推荐模型 | Base URL | 发现策略 / Path | 主表单地址 | 来源类型 | 来源 / 实现记录 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DeepSeek | Wave 1a | 官方云模型 | implemented | 2026-06-01 | openai-compatible | OpenAI Chat Completions | 必填 API Key | deepseek-v4-flash | deepseek-v4-flash / deepseek-v4-pro | https://api.deepseek.com | none；官方文档直接列模型，未把 `/models` 作为稳定发现入口 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[DeepSeek Your First API Call](https://api-docs.deepseek.com/)、[Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing)。实现：`src/ai/ai-service-preset-catalog.ts`；测试：`src/ai/ai-service-preset-catalog.test.ts`、`src/console/ai-settings-panel.test.ts`、`src/console/ai-settings-wiring.test.ts` |
| Qwen / DashScope | Wave 1a | 官方云模型 | implemented | 2026-06-01 | openai-compatible | OpenAI Chat Completions | 必填 API Key | qwen-plus | qwen-plus / qwen3.6-plus / qwen-turbo | https://dashscope.aliyuncs.com/compatible-mode/v1 | none；官方按地域和模型列表文档维护模型，未使用远端发现 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[阿里云百炼 OpenAI 兼容 Chat](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)、[模型列表](https://help.aliyun.com/zh/model-studio/getting-started/models)。实现同上；备注：美国 / 新加坡地域可手动改 base URL |
| Moonshot / Kimi | Wave 1a | 官方云模型 | implemented | 2026-06-01 | openai-compatible | OpenAI Chat Completions | 必填 API Key | kimi-k2.6 | kimi-k2.6 / kimi-k2.5 / moonshot-v1-128k-vision-preview | https://api.moonshot.ai/v1 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[Kimi API Overview](https://platform.kimi.ai/docs/api/overview)、[List Models](https://platform.kimi.ai/docs/api/list-models)。实现同上 |
| SiliconFlow | Wave 1a | 聚合 / 兼容服务 | implemented | 2026-06-01 | openai-compatible | OpenAI Chat Completions | 必填 API Key | Qwen/Qwen3-235B-A22B | Qwen/Qwen3-235B-A22B / deepseek-ai/DeepSeek-R1 / Qwen/Qwen3-Coder-480B-A35B-Instruct | https://api.siliconflow.cn/v1 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[SiliconFlow Chat Completions](https://docs.siliconflow.cn/en/api-reference/chat-completions/chat-completions)、[Get Model List](https://docs.siliconflow.cn/en/api-reference/models/get-model-list)。实现同上 |
| Groq | Wave 1b | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | llama-3.3-70b-versatile | llama-3.3-70b-versatile / openai/gpt-oss-120b / llama-3.1-8b-instant | https://api.groq.com/openai/v1 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[Groq OpenAI Compatibility](https://console.groq.com/docs/openai)、[API Reference](https://console.groq.com/docs/api-reference)、[Models](https://console.groq.com/docs/models)、[Quickstart](https://console.groq.com/docs/quickstart)。实现：`src/ai/ai-service-preset-catalog.ts`；测试：`src/ai/ai-service-preset-catalog.test.ts`、`src/console/ai-settings-panel.test.ts`、`src/console/ai-settings-wiring.test.ts` |
| Mistral | Wave 1b | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | mistral-small-latest | mistral-small-latest / mistral-medium-latest / mistral-large-latest | https://api.mistral.ai/v1 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[Mistral Migration Guides](https://docs.mistral.ai/resources/migration-guides)、[Chat API](https://docs.mistral.ai/api)、[Models API](https://docs.mistral.ai/api/endpoint/models)、[API Keys](https://docs.mistral.ai/admin/security-access/api-keys)。实现同上 |
| Perplexity | Wave 1b | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | sonar | sonar / sonar-pro / sonar-reasoning-pro / sonar-deep-research | https://api.perplexity.ai | none；Sonar 模型由官方文档列出，当前 `/v1/models` 属 Agent API，不作为 Sonar 发现入口 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[OpenAI SDK Compatibility](https://docs.perplexity.ai/docs/sonar/openai-compatibility)、[Sonar Quickstart](https://docs.perplexity.ai/docs/sonar/quickstart)、[Sonar API Reference](https://docs.perplexity.ai/api-reference/sonar-post)、[List Models](https://docs.perplexity.ai/api-reference/models-get)、[API Key Management](https://docs.perplexity.ai/docs/admin/api-key-management)。实现同上 |
| MiniMax | Wave 1b | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | MiniMax-M3 | MiniMax-M3 / MiniMax-M2.7 / MiniMax-M2.7-highspeed | https://api.minimax.io/v1 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[MiniMax OpenAI SDK](https://platform.minimax.io/docs/api-reference/text-openai-api)、[Chat Completions API](https://platform.minimax.io/docs/api-reference/text-chat-openai)、[List Models](https://platform.minimax.io/docs/api-reference/models/openai/list-models)、[Prerequisites / API Key](https://platform.minimax.io/docs/guides/quickstart-preparation)。实现同上；备注：官方也提供 Anthropic-compatible 入口，本预设先按 Wave 1b 使用 OpenAI Chat Completions；国内 / 国际地址差异后续如有需要再做地域策略 |
| xAI | Wave 1b | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Responses | 必填 API Key | grok-4.3 | grok-4.3 / grok-build-0.1 / grok-latest | https://api.x.ai/v1 | openai-models，GET /models；官方另有 GET /language-models 可返回更完整语言模型信息 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[xAI Overview / Quickstart](https://docs.x.ai/overview)、[Chat REST API](https://docs.x.ai/developers/rest-api-reference/inference/chat)、[Models REST API](https://docs.x.ai/developers/rest-api-reference/inference/models)、[Models](https://docs.x.ai/developers/models)、[Grok 4.3](https://docs.x.ai/developers/models/grok-4.3)、[Grok Build 0.1](https://docs.x.ai/developers/models/grok-build-0.1)。实现同上；备注：预设默认贴近官方当前 Responses 示例，同时保留 OpenAI Chat Completions 可选 |
| Ollama | Wave 2 | 本地模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 无需 API Key；本地 OpenAI SDK 示例中的 key 会被 Ollama 忽略 | llama3.2 | llama3.2 / qwen2.5 / gemma3 | http://localhost:11434/v1 | openai-models，GET /models | 主表单显示；本地端口需要用户确认 | official + verified-by-smoke-test | 来源：[Ollama OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility)。实现：`src/ai/ai-service-preset-catalog.ts`、`src/ai/ai-gateway.ts`、`src/ai/ai-gateway-service.ts`、`src/ai/ai-tauri-text-chat-runner.ts`、`src/ai/ai-tauri-connection-test-runner.ts`、`src/ai/ai-tauri-model-discovery-runner.ts`、`src-tauri/src/commands/ai/`、`src/console/ai-settings.ts`、`src/console/ai-settings-panel.ts`；测试：`src/ai/ai-service-preset-catalog.test.ts`、`src/console/ai-settings-panel.test.ts`、`src/ai/ai-gateway-service.test.ts`、`src/ai/ai-tauri-*.test.ts`、`src-tauri/src/commands/ai/tests.rs`；验证：`npx vitest run ...`、`cargo test commands::ai` |
| LM Studio | Wave 2 | 本地模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 无需 API Key | local-model | local-model | http://localhost:1234/v1 | openai-models，GET /models | 主表单显示；本地端口需要用户确认 | official + verified-by-smoke-test | 来源：[LM Studio OpenAI Compatibility Endpoints](https://lmstudio.ai/docs/developer/openai-compat)。实现同 Ollama；备注：默认模型 ID 依赖 LM Studio 当前加载模型，建议通过远端发现或手动模型确认 |
| llama.cpp | Wave 2 | 本地 / 私有部署 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 无需 API Key；若启动 `--api-key` 则应改用自定义 OpenAI 兼容服务或后续扩展为可选 Key | local-model | local-model | http://localhost:8080/v1 | openai-models，GET /models | 主表单显示；本地端口需要用户确认 | official + verified-by-smoke-test | 来源：[llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)。实现同 Ollama；备注：官方 server 支持 `--api-key`，本预设先按默认无 Key 本地服务处理 |
| vLLM | Wave 2 | 本地 / 私有部署 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 可选 API Key；默认本地服务可无 Key，启动时配置鉴权后填写 | local-model | local-model | http://localhost:8000/v1 | openai-models，GET /models | 主表单显示；本地端口需要用户确认 | official + verified-by-smoke-test | 来源：[vLLM Online Serving / OpenAI-Compatible Server](https://docs.vllm.ai/en/latest/serving/online_serving/)、[vLLM serve CLI](https://docs.vllm.ai/en/latest/cli/serve/)。实现同 Ollama |
| 智谱 GLM | Wave 3 | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | glm-5.1 | glm-5.1 / glm-5 / glm-4.7 / glm-5v-turbo | https://open.bigmodel.cn/api/paas/v4 | none；官方模型概览和模型页维护模型 ID，未把 OpenAI `/models` 作为稳定发现入口 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[OpenAI API 兼容](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)、[HTTP API 调用](https://docs.bigmodel.cn/cn/guide/develop/http/introduction)、[模型概览](https://docs.bigmodel.cn/cn/guide/start/model-overview)、[GLM-5.1](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.1)。实现：`src/ai/ai-service-preset-catalog.ts`；测试：`src/ai/ai-service-preset-catalog.test.ts`、`src/console/ai-settings-panel.test.ts`、`src/console/ai-settings-wiring.test.ts`；备注：GLM Coding Plan 使用专属 `https://open.bigmodel.cn/api/coding/paas/v4`，不混入通用 GLM 预设 |
| 火山 / 豆包 | Wave 3 | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | doubao-seed-2-0-lite-260215 | doubao-seed-2-0-lite-260215 / doubao-seed-2-0-mini-260215 / doubao-seed-2-0-pro-260215 / doubao-seed-2-0-code-preview-260215 | https://ark.cn-beijing.volces.com/api/v3 | none；官方模型列表和控制台 endpoint 管理模型，未使用 OpenAI-compatible `/models` 发现 | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[对话 Chat API](https://www.volcengine.com/docs/82379/1362913)、[兼容 OpenAI SDK](https://www.volcengine.com/docs/82379/1330626)、[SDK 常见使用示例](https://www.volcengine.com/docs/82379/1544136)、[模型列表](https://www.volcengine.com/docs/82379/1554709)。实现同上；备注：默认使用北京地域火山方舟 OpenAI-compatible API，使用自定义推理接入点时需确认模型 ID 与 endpoint 配置一致 |
| 百度文心 / 千帆 | Wave 3 | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | ernie-5.1 | ernie-5.1 / ernie-5.0 / ernie-4.5-turbo-128k / ernie-x1.1 | https://qianfan.baidubce.com/v2 | openai-models，GET /models | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[文本生成 API](https://cloud.baidu.com/doc/qianfan-api/s/3m7of64lb)、[获取模型列表](https://cloud.baidu.com/doc/qianfan-api/s/Dmba8k71y)、[模型列表](https://cloud.baidu.com/doc/qianfan-docs/s/7m95lyy43)、[Node.js OpenAI SDK 示例](https://cloud.baidu.com/doc/qianfan-docs/s/Nm9l6oc5m)。实现同上；备注：国际站另有 `https://api.baiduqianfan.ai/v1`，本预设先按国内千帆 ModelBuilder v2 API |
| 腾讯混元 | Wave 3 | 官方云模型 | implemented | 2026-06-03 | openai-compatible | OpenAI Chat Completions | 必填 API Key | hunyuan-turbos-latest | hunyuan-turbos-latest / hunyuan-t1-latest / hunyuan-2.0-instruct-20251111 / hunyuan-2.0-thinking-20251109 | https://api.hunyuan.cloud.tencent.com/v1 | none；官方 OpenAI 兼容文档引用产品模型列表，未看到稳定 `/v1/models` | 默认隐藏；高级区展示默认地址，自定义地址后显示 | official | 来源：[混元 OpenAI 兼容接口](https://cloud.tencent.com/document/product/1729/111007)、[产品概述](https://cloud.tencent.com/document/product/1729/104753)、[Anthropic API 兼容接口](https://cloud.tencent.com/document/product/1729/127293)、[TokenHub API 协议说明](https://cloud.tencent.com/document/product/1772/115968)。实现同上；备注：官方提示混元相关能力将逐步迁移至 TokenHub，TokenHub 后续可单独评估 |
| Azure OpenAI | Deferred | 企业 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| Amazon Bedrock | Deferred | 企业 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| LiteLLM | Deferred | 网关 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| GitHub Models | Deferred | 平台 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| Together AI | Deferred | 聚合 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| Fireworks AI | Deferred | 聚合 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| ModelScope | Deferred | 平台 / 高级 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |
| 302.AI | Deferred | 聚合 / 企业网关 | deferred | - | - | - | - | - | - | - | - | - | - | 不纳入本路线完成指标 |

## 每批 Agent 任务模板

后续 Agent 开始某一批服务商时，可按以下模板执行：

```text
目标：补齐 <服务商 A/B/C> 的 AI service preset。

步骤：
1. 阅读 docs/README.md 和本路线文档。
2. 先从成熟客户端 / 网关项目抽取候选配置，再对关键字段做官方或实测校验，记录 providerId 是否复用、base URL、兼容协议、Key 策略、模型、发现策略、API Key 获取入口和主表单地址策略。
3. 更新本文服务商补全矩阵，将对应状态改为 researched，并写入来源类型、来源链接和风险说明。
4. 修改 src/ai/ai-service-preset-catalog.ts；必要时再改模型发现或 UI。
5. 补充或更新测试，至少覆盖 preset 字段、服务商选择、默认模型和发现策略。
6. 运行相关 vitest 与 npm run build。
7. 回填本文矩阵状态为 implemented，记录验证结果。
```

## 验收标准

本路线完成时应满足：

- Wave 1a、Wave 1b、Wave 2、Wave 3 中未被 `blocked` 的服务商都进入 `implemented`。
- 所有 implemented 服务商都有调研日期、来源类型和来源链接；若不是官方来源，必须记录实测或风险说明。
- 新建连接首屏覆盖主流云厂商、国内常用厂商和本地模型入口。
- 普通用户仍然只需要理解服务商、Key、API 地址和模型，不需要理解内部 route。
- `npm run build` 通过。

## 完成记录

截至 2026-06-03，Wave 1a、Wave 1b、Wave 2、Wave 3 均已落地并回填矩阵；高级 / 企业 / 网关类候选保留为 deferred。长期边界已同步到 `docs/architecture/ai/ai-provider-configuration.done.md` 和 `docs/architecture/ai/ai-provider-integration.done.md`，产品层首配流说明已覆盖主流 provider、本地模型、无需 Key 本地服务与敏感凭据边界。

最终验证：

- `npx vitest run src/ai/ai-service-preset-catalog.test.ts src/console/ai-settings-panel.test.ts src/console/ai-settings-wiring.test.ts`
- `npm test`
- `npm run build`

## 代码入口

- `src/ai/ai-service-preset-catalog.ts`：用户可见服务商模板、默认地址、推荐模型、help URL。
- `src/ai/ai-provider-catalog.ts`：底层 provider 协议族元数据。
- `src/ai/ai-model-discovery.ts`：模型发现契约。
- `src/ai/ai-tauri-model-discovery-runner.ts`：renderer 侧模型发现 runner。
- `src/ai/ai-settings-store.ts`：AI 连接与模型配置持久化。
- `src/console/ai-settings.ts`：AI 设置页 markup、服务商选择、新建 / 编辑表单、模型管理、诊断展示。
- `src/console/ai-settings-panel.ts`：AI 设置页交互、草稿更新、服务商选择、模型发现、保存和测试动作。

## Summary

服务商预设补全已经完成主流云厂商、国内常用厂商和本地模型入口的首轮覆盖。后续如果新增服务商，仍应沿用本路线沉淀的范式：先查官方资料并更新矩阵，再实现 preset、测试和长期文档回填；企业 / 高级网关类服务继续只在出现明确用户需求时单独评估。
