# AI Provider Configuration

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-30（ZP-2026-0188 模型思考能力与端点映射）
> 更新触发：AI provider 设置、模型选择、连接与模型分层、连接测试、emoji 情绪路由、图像理解、诊断字段或配置归属变化

## 职责

`AI Provider Configuration` 定义 z-pet 作为桌宠产品如何独立管理 LLM provider、模型、endpoint、凭据状态和连接诊断。

它的核心结论是：**OpenCode 只作为 provider 管理思路的参考；z-pet 的聊天配置、凭据和诊断必须内建在 z-pet 产品内，不能依赖 OpenCode 的本机配置文件或 auth store。**

这篇文档承接 `ai-provider-integration.done.md` 的 provider 接入路线和 `ai-credential-boundary.done.md` 的敏感凭据边界，专门回答“用户在哪里配置 AI、应用保存什么、如何测试连接、失败时如何诊断”。每只桌宠的名字、性格、说话风格和 prompt assembly 边界由 `ai-pet-persona.done.md` 定义，不属于 app-scoped provider settings。

## 配置归属

AI 聊天配置拆成三层，每层有明确所有者。

### Provider Catalog

Provider catalog 是应用内置的非敏感 provider 元数据，代码位置是 `src/ai/ai-provider-catalog.ts`；`src/ai/ai-provider-registry.ts` 只作为对外 re-export 入口。

它包含：

- provider id，例如 `openai`、`anthropic`、`gemini`、`openrouter`、`openai-compatible`
- provider 展示名
- 默认 base URL 或是否允许用户自定义 base URL
- 默认 `apiFormat` 和支持的请求格式集合，例如 `openai-responses`、`openai-chat-completions`、`anthropic-messages`、`gemini-generate-content`、`ai-sdk-adapter-fallback`
- 默认模型、推荐模型列表，或按 `apiFormat` 细分的推荐模型列表
- 需要的 credential 类型和提示文案
- 用户可见服务预设的 credential policy，例如必填、可选或无需 API key
- 当前阶段默认路线是否支持聊天、流式输出、tool call、vision 等能力

Catalog 不保存用户 key，也不读取 OpenCode 或其他外部应用配置。OpenCode 的价值只体现在分层方式：provider registry、model metadata、adapter 和 transform 应保持分离。

Catalog 必须提供 provider preset 的 `defaultApiFormat` 和 `supportedApiFormats`，设置页和 settings store 以它作为格式选项与保存校验的事实来源。模型推荐也可以按 `apiFormat` 细分，例如 OpenAI-compatible Responses 与 chat-completions 推荐不同模型 ID 形态。它仍不等于最终运行时路线；最终 `apiFormat` 和动作能力应由 provider、model、baseURL 和兼容规则解析得到。

当前结构化动作能力的事实来源是 `resolveAiModelRoute(...).toolCalls`，当前产品运行时是否真正发送 / 消费 provider tool-call 的事实来源是 `AI_PET_ACTION_TOOL_CALLS_ENABLED`。Provider catalog 的 `phaseOne.toolCalls` 只描述 provider 默认路线是否已经接入 tool-call 切片；同一个 provider 显式切到 `ai-sdk-adapter-fallback` 时不能自动继承 native 能力，必须按 route 结果展示。当前 OpenAI 官方 provider 与 OpenRouter 的默认 SDK fallback route 保留结构化 AI 动作能力，Anthropic / Gemini 显式 SDK fallback 仍显示为不支持结构化动作建议。MVP 前基础表情反馈优先通过 assistant emoji 情绪路由实现，因此 route-level `toolCalls: false` 不应被解释为“桌宠完全不会有表情”，而只是“当前连接不支持结构化 tool-call 动作建议”；route-level `toolCalls: true` 也应叠加显示“运行时暂未启用”。

route-level 视觉能力（ZP-2026-0088）同样只承认显式事实：`resolveAiModelRoute(...).vision` 为 true 的唯一依据是连接模型 metadata 的 `supportsVision === true`（远端发现或等价的显式确认）。z-pet 不再从模型名（如 `gpt-4o` / `gpt-4.1` / `gpt-5` 前缀）推断视觉能力；能力未知一律保守解析为 false，主模型直接收图路线不放行。聊天附件仍可经独立的 `imageUnderstandingModel` 用途处理：该用途必须显式选择已启用且支持视觉的模型，且本轮主路线具备工具调用能力；未配置可用路线时，发送门控保留附件草稿并给出修复方向。上游 `/models` 列表本身不代表账号权限或真实可用，模型 ID、权限、上下文与工具能力的 unknown 状态必须在 UI 显式表达，不能为了让发送顺利而静默放行图片或工具请求。

### App-scoped Provider Settings

App-scoped provider settings 是当前设备上的非敏感用户设置，属于 z-pet 自己的 app state。

它包含：

- 每条 AI 连接的用户自定义显示名，用来让用户区分“这条连接叫什么”，而不是把 provider preset 当成名字
- 每条 AI 连接 / 共享服务账号下的模型集合；UI 新建账号生成独立 id 与 `credentialRef`，只有用户显式选择已保存服务时才合并模型，不按品牌、名称、地址或模型 ID 猜测账号身份
- 每条连接的测试模型 `modelId`；它用于连接表单和测试，不决定当前聊天模型。`modelIds` 保留兼容投影，`models: AiConnectionModel[]` 保存来源、`added` 成员资格、启用状态、展示名、远端发现能力、最近发现时间和可选模型级 `apiFormat`。思考设置单独记录模型的档位、开关或 token 预算。缺少选择的旧配置使用自动。已添加停用项为 `added: true, enabled: false`；未添加候选为 `added: false`。无标记旧配置只以原启用状态恢复成员，显式空模型数组是权威，不再从 legacy ID 补回。零模型服务和凭据可保留；备份读取遵守同一规则（ZP-2026-0127）。
- 新会话默认模型 `defaultChatModel` 与最近使用模型 `lastUsedModel`，均使用 `{ configurationId, modelId }` 引用，不能只按 provider 或模型字符串识别；具体会话的 `modelSelection` 由聊天历史域持久化
- 可选图像理解用途 `imageUnderstandingModel`，使用 `{ configurationId, modelId }` 引用，默认未配置；只接受已启用且模型 metadata 显式标记 `supportsVision === true` 的成员，不按名称猜测，也不修改当前聊天模型选择
- OpenAI-compatible 自定义 API 根路径
- 当前配置解析出的 `apiFormat` 或用于迁移旧配置的格式推断结果
- 当前连接的 `credentialRef`；应用保存的 key 使用连接级 `ai-connection:<connectionId>`，旧 provider id key 仅作为兼容迁移 fallback
- 可选标题优化模型引用 `titleTaskModel`，只保存现有连接与模型 id；未配置时不进行 LLM 自动标题生成，也不隐式复用主聊天模型
- 连接测试版本 `testRevision` 与 `modelTests`：每个已添加模型至多一条最近记录，只保存所测模型、时间、成功与否及脱敏错误类别；旧 `connectionTest` 只映射到自身 `modelId`，并保留为兼容摘要

这些设置不随 `.zpet` 套组导出，也不从 OpenCode 配置文件导入为运行时事实来源。未来可以提供“参考 OpenCode 填充表单”的一次性导入能力，但导入后仍由 z-pet 自己保存和展示。

`servicePresetId` 是 app-scoped provider settings 的用户体验层字段，用来表达用户选择的服务模板；它不同于 provider id。当前内置 service preset 包括 OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek、Qwen、Moonshot / Kimi、SiliconFlow、Groq、Mistral、Perplexity、MiniMax、xAI、智谱 GLM（BigModel 通用 / BigModel Coding Plan / Z.ai 通用 / Z.ai Coding Plan 四个预设，ZP-2026-0090）、火山方舟 / 豆包、百度文心 / 千帆、腾讯混元、自定义 OpenAI-compatible endpoint、OpenCode Go，以及 Ollama、LM Studio、llama.cpp、vLLM 等本地 OpenAI-compatible 服务。OpenCode Go 保存为 `servicePresetId: "opencode-go"`，运行时字段仍是 `providerId: "openai-compatible"`、`baseURL: "https://opencode.ai/inference/go/openai/v1"` 和 `apiFormat: "openai-chat-completions"`。上游已停用旧 `/zen/go/v1`，旧 Go 地址读取时自动迁移到该根路径。Go 订阅 endpoint 与 Console 按量 `/inference/openai/v1` 是不同路线；额外用量需在控制台单独打开，不从可用 credits 推断默认 Go 请求会走按量扣费。本地服务预设保存为 `providerId: "openai-compatible"`、各自 localhost API 根路径和 `apiFormat: "openai-chat-completions"`；品牌与本地服务预设的 API key 要求由 service preset catalog 的 `credentialPolicy` 推导，不接受连接级覆盖。自定义 OpenAI-compatible 服务是唯一例外（ZP-2026-0087）：连接可显式保存 `authPolicy: "optional" | "none"`，`required` 为默认值保持省略，由 `resolveAiServicePresetCredentialPolicy` / `getAiCredentialPolicyForSettings` 在 readiness、网关、标题任务和表单中解析。旧 `providerId: "opencode-go"` 或旧 `openai-compatible + https://opencode.ai/zen/go/v1` 会在读取时迁移到该 service preset。用户如果粘贴 `/chat/completions`、`/messages`、`/responses` 或 `/models` 这类完整 endpoint，设置 store 和诊断展示都会规整回 API 根路径。

智谱四个预设（ZP-2026-0090）都是 `providerId: "openai-compatible"` + `openai-chat-completions` + 各自官方根地址：BigModel 通用 `https://open.bigmodel.cn/api/paas/v4`、BigModel Coding Plan `https://open.bigmodel.cn/api/coding/paas/v4`、Z.ai 通用 `https://api.z.ai/api/paas/v4`、Z.ai Coding Plan `https://api.z.ai/api/coding/paas/v4`。Coding Plan 与通用余额不是同一 API 地址，官方明确 Coding 端点不能替换为通用端点；`src/ai/ai-zhipu-route.ts` 基于非敏感连接事实（预设 + 规整后地址）提供端点错配检测与错误类别到修复建议的映射，供连接表单字段反馈与连接测试 toast 消费，也被聊天失败摘要（ZP-2026-0093）复用；服务商卡上的就地地址错误提示已随 ZP-2026-0182 下线，端点错配只在编辑表单内联提示。四个预设的远端模型发现走 `openai-models`（`GET /models`），发现结果按 ZP-2026-0088 候选语义处理；Coding 预设的内置推荐只列官方套餐事实源模型，订阅外模型由远端候选与手动添加承接。z-pet 不实现 ZCode 式账号登录 / OAuth，也不读取 ZCode 本地配置；外部证据见 [material 报告](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)。

`ai_discover_models` 的 IPC wire tag 必须与前端目录保持一致（ZP-2026-0093 修复）：前端 `AiModelDiscoveryConfig` 与持久化统一使用 `{"type":"openai-models"}`，Rust `AiModelDiscoveryConfig` 枚举显式 `rename = "openai-models"`（`open-ai-models` 保留为 alias）。kebab-case 推导 tag 曾使真实控制台的发现刷新全部被反序列化拒绝——Rust loopback 测试直接构造枚举、前端测试 mock runner 都看不到 wire 层，这类契约由发行 E2E（`npm run ops:ai-release-e2e` 的 configure 动作对 fixture `/models` 的真实调用）守护。

设置候选还可来自 Pi 随包公共目录。构建期把已注册 provider factory 的 chat model 投影为 `model-catalog-data.json`，生产 worker 通过 protocol 7 `catalog-list` 返回无凭据、稳定排序和 cursor 分页的 `AiModelCatalogDto`。`projectAiModelCatalog` 将其转换为 `source: "catalog"`、`added: false`、`enabled: false` 的候选；已保存模型继续以 `source: "user"` 保留，即使它不再出现在当前快照中。公共目录只提供版本化推荐事实，不证明当前连接的 `/models` 权限或生成能力；连接级 discovery、probe 和 credential policy 仍按连接事实执行。

聊天 worker protocol 11 接收受限的 reasoning effort 与模型级声明式请求 profile。Pi 公共目录中的 `reasoning`、`compat` 和 `thinkingLevelMap` 只有在 provider、服务预设、API 格式及官方 endpoint profile 一致时才投影到已添加模型；未知能力不会推导强度档位。模型设置按配置与模型 ID 保存选择，行内「思考强度」选项取当前 profile 明确声明的档位。旧 DeepSeek 选择继续兼容，其他旧配置缺少选择时按自动处理。

自定义 profile 可声明未知 / 不支持 / 支持、toggle / effort / token-budget 控制类型、可选档位、预算范围和请求体字段映射。映射只允许安全点路径和 JSON primitive，不可修改 model、messages、tools、stream、认证或 URL 字段；profile 与实际模型 ID、服务预设、兼容模式、endpoint profile 和 Base URL 精确绑定。输入 profile 与实际 route 不匹配时不会进入请求，worker 在应用层和 native 边界再次校验。思考开关、强度与 token 预算各自使用独立控件和请求值。填写预算映射时，留空表示自动。目录刷新只更新已有模型的目录能力，保留手动声明、测试记录与选择，磁盘上的并发编辑优先。

「自动」省略 reasoning 覆盖。固定连接测试同样使用 provider 默认行为，不固定请求 `off`，以免不支持关闭的模型被探测参数影响。DeepSeek Chat 的显式「关闭」仍将 `thinking.type` 设为 `disabled` 并移除 `reasoning_effort`。

波次 3 后，`apiFormat` 属于 app-scoped provider settings / route diagnostic 的非敏感配置事实，不属于 credential，也不能随 `.zpet` 套组导出。连接级 `apiFormat` 是默认路线，模型级 `AiConnectionModel.apiFormat` 是可选覆盖；最终请求格式按“模型级覆盖优先，连接级默认其次，provider catalog 默认兜底”解析。OpenAI-compatible 配置默认推导为 `openai-responses`，也可以显式保存 `openai-chat-completions`；OpenCode Go 当前订阅模型固定使用 `openai-chat-completions`；其他 OpenAI-compatible 服务的单个模型仍可手动覆盖为 `anthropic-messages` 以走 `/messages`。Anthropic 配置默认推导为 `anthropic-messages`，也可以显式保存 `anthropic-messages` 或选择 `ai-sdk-adapter-fallback` 作为兼容逃生路线；Gemini 配置默认推导为 `gemini-generate-content`，也可以显式保存 `gemini-generate-content` 或选择 `ai-sdk-adapter-fallback` 作为兼容逃生路线。

Anthropic provider catalog 当前内置默认 base URL `https://api.anthropic.com/v1`，并允许保存 Anthropic-compatible endpoint 的自定义 base URL；该值仍是 app-scoped 非敏感设置，不进入套组导出。控制台 AI 设置表单切换到 Anthropic provider 时会用 catalog 默认值填充测试模型、base URL 和请求格式。

Gemini provider catalog 当前使用官方 GenerateContent 默认 endpoint，由 Tauri native command 内部默认到 `https://generativelanguage.googleapis.com/v1beta` 并在诊断中只返回 origin。控制台 AI 设置表单默认展示 `gemini-generate-content`，保留 `ai-sdk-adapter-fallback` 作为显式兼容路线；Gemini API key 通过当前连接 credential ref、本机旧 `gemini` provider key fallback 或 `GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY` 环境变量提供。

### Credential-scoped Secrets

API key、access token、refresh token 和私有代理认证只属于 z-pet 的 credential store。

当前桌面端默认使用用户目录下的本机凭据文件 `~/.zpet/credentials.json` 保存这些 secret，长期入口是 `src/ai/ai-tauri-credential-persistence.ts` 和 `src-tauri/src/commands/ai.rs` 中的 local credentials command。该文件不会触发系统 keychain 授权，但包含敏感明文，必须使用私有目录/文件权限保护。Chat UI、Pet Runtime、套组导入导出、日志和普通 preferences 都不能读取明文 key。新保存的 API key 绑定连接级 credential ref；旧 provider id key 会继续作为迁移 fallback，避免已有用户立刻断连。

## 用户配置体验

控制台 AI 设置页是统一的用户配置入口，采用 [OpenBitFun v1.0.6 的模型池与配置流程](../../material/reports/ai-settings-openbitfun-adoption-2026-10-18.md)（ZP-2026-0127）。默认主内容为跨账号模型池，页头常驻「添加模型」；「管理服务商」打开次级共享服务窗口，主页按「模型服务 / 模型池 / 默认模型」分组（ZP-2026-0131），「新会话默认模型」「自动命名」位于「默认模型」分组，低频的本机凭据存储说明收进「模型服务」组头的信息弹层。搜索、服务商筛选、编辑目标、草稿和测试进度属于控制台窗口状态。

第一阶段至少包含：

1. 连接名称：用户可自定义每条连接的显示名，用于配置列表、总览和当前连接摘要。
2. 服务选择：「添加模型」先选择 service preset 或显式复用已保存服务，再在同一连续编辑窗口填写认证、地址与模型。底层 provider、默认 endpoint 和请求格式由预设填充；短列表、搜索、「更多服务」、自定义兼容服务和本地服务能力继续保留。复用已有服务保留稳定 id、地址、认证策略与 `credentialRef`，无需重填已保存 Key；新建账号独立保存，允许同名模型跨账号并存。
3. Model 选择与管理：模型池只汇总 `added` 成员，包含已停用项，每行身份为 `{ configurationId, modelId }`；未添加候选不进入池。搜索覆盖模型名称、Model ID、服务名称和服务商，仅在有多个实际来源时显示服务商筛选。服务商优先使用显式 `servicePresetId`；自定义兼容服务独立归属，不根据 endpoint 猜测品牌。
   模型行提供思考强度、编辑、测试、删除与启用 / 停用开关，不再有聊天入口与更多菜单；聊天由桌宠 / 托盘 / 控制台入口打开，具体模型在聊天窗口 composer 的模型菜单切换。行内控件按已确认的能力显示思考开关、强度或预算。停用项保留配置并可恢复，测试先要求启用；删除允许移除最后一个模型，清理失效的默认 / 最近使用 / 标题模型引用，已有会话保留原引用与历史并提示重选。最后模型删除后保留零模型服务和 Key，便于重新添加；服务级删除在「管理服务商」另行确认凭据去留。
   添加窗口只处理本次选择的新模型，同服务已有模型不重复添加；快速添加支持搜索、刷新和多选，手动 Model ID 输入与之并列。编辑直接进入所点模型的显示名、模型级兼容覆盖与已有 metadata，服务参数可展开维护，并显示共享修改影响的模型。未保存草稿可「保留并关闭 / 放弃修改 / 继续编辑」，保留只限当前窗口内存；Key 不写普通设置。外部修改、删除或切换对象须处理冲突，旧异步结果不能覆盖新编辑目标。
   远端发现只更新草稿中的候选与目录信息，不提前写正式配置，不改变已添加 / 停用成员。候选为 `source: "remote", added: false, enabled: false`；用户选择并提交后才加入池。已有未添加候选 metadata 仍可恢复，远端列表消失也不删除已有模型。发现为空、不支持或失败时保留推荐与手动入口，并给出脱敏的可恢复原因。
   连接级 `discovery` 记录（`AiConnectionDiscoveryRecord`）保存最近一次刷新事实：`lastSeenAt` / `lastRefreshAt`、失败 `errorKind` 与 `statusCode`、`modelCount` 和按排序去重模型 ID 计算的 `catalogVersion`（FNV-1a 摘要，仅用于对比目录是否变化）；成功刷新更新全部字段并清除失败原因，失败只追加原因与时间不清成功事实，端点 / 凭据 / 协议变化时草稿记录整体清除。该记录是“上次刷新发生了什么”，不代表服务端当前目录；最近刷新、目录版本与上次失败原因在表单的模型目录摘要中查看；原服务商「查看概览」对话框已由 [ZP-2026-0182](../../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md) 下线，技术信息进入诊断导出。内置推荐目录携带发布版本 `AI_RECOMMENDED_MODEL_CATALOG_REVISION` 并在推荐区声明“未逐一验证，以服务端实际可用为准”。
   模型能力展示显式区分已知与未知：单模型编辑的高级信息对视觉 / 工具 / 上下文输出“未知 | 不支持 | 已知”三态，来源标签（推荐 / 远端 / 手动 / 旧配置）、“未验证”标记与“发现于 <时间>”一并展示；`lastSeenAt` 时间由 `formatAiModelLastSeenLabel` 统一格式化（兼容旧 `unix:<seconds>` 持久化）。远端能力只能作为连接模型 metadata，最终动作能力仍以 `resolveAiModelRoute(...).toolCalls` 或连接诊断为准。
4. API 地址设置：所有 `requiresBaseUrl` 服务（OpenAI-compatible 与 Anthropic）保留“API 地址”摘要行与“修改 API 地址”入口；内建服务商使用默认地址时折叠，展开预填默认地址并显示“当前生效”摘要，已保存自定义地址直接显示输入（ZP-2026-0087）。保存与测试前经 `validateAiApiBaseURLInput` 校验：不可解析、非 http/https 协议、缺主机名或夹带认证信息的地址阻断提交；粘贴完整 endpoint 或尾斜杠时说明将规整为 API 根地址。
5. API key 输入：保存到 z-pet credential store 的当前连接 credential ref，不在表单草稿或普通 store 中持久化。表单展示必须遵循解析后的 credential policy（自定义服务叠加连接级 `authPolicy` 覆盖）：`required` 表示 API key 必填，`optional` 表示可填但允许空值，`none` 表示主表单不展示 API Key 输入且 native 请求不得发送空 Authorization header。自定义 OpenAI-compatible 服务在主表单提供“认证方式”选择，用于表达无鉴权内网网关、本地兼容服务或带鉴权代理。切换 service preset / provider 时草稿 credentialRef 与已输入 Key 被清理，不会静默复用到新服务；编辑已有连接时切换预设会分离为新建连接，原连接与其已保存 Key 保持不变。
6. 保存与验证：主动作统一为「添加模型 / 保存修改」，先等待设置与凭据保存成功，再顺序验证新增模型或 Key、地址、协议等请求配置变化所影响的启用模型；仅改显示名称不发请求。提交前披露「保存后验证，可能消耗少量额度」，「仅保存」不发测试请求；可取消尚未发出的批量验证。测试失败保留已保存配置，回到模型池展示各自结果并允许编辑 / 重试，不作为聊天门禁。无需 API Key 的服务按认证策略提交与测试。

服务商独立维护（[ZP-2026-0182](../../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md)）：模型服务组头的「管理服务商 · 数量」打开次级共享服务窗口，按配置逐行显示名称、已添加成员数（含停用项，零成员显示 0 个模型）与唯一的状态提示——仅当认证策略要求 API Key 且本机缺少时显示「待填写 API Key」，无需 Key 或 Key 可选的服务不提示。行上只提供「编辑」与「删除服务商」，同名配置以账号序号区分；窗口只维护服务商配置，逐模型查看、测试与操作由模型池承担。标题栏「添加模型」复用连续添加流程：打开表单前先退出管理窗口，取消或保存后回到 AI 设置主页并把焦点落回「管理服务商」入口。模型服务 chip 与模型行的来源名称也可直接打开所属服务商编辑。服务编辑以名称、凭据和地址为主，关联模型默认折叠；缺必填 API Key 时「编辑」直接聚焦 API Key 输入，地址错配与最近测试失败由表单内联错误和模型池行承接。仅修改服务字段保留模型成员与账号身份；删除确认列出受影响模型，保留现有引用清理与会话重选规则。

连接保存不是跨 store 事务，失败语义在 `src/console/ai-settings-configuration-save-flow.ts` 中收敛：凭据写入失败时回滚本次配置提交；新建失败不残留服务，编辑失败恢复原服务与旧 Key。清除 Key 先暂存在草稿，只有提交后才执行，放弃草稿不修改凭据。设置保存经 `flush()` 等待排队写入完成；落盘失败明确提示当前会话与重启后的差别，不展示成功，并保留可恢复草稿。

### 设置文件的写入与外部接纳（ZP-2026-0139）

`ai-settings.json` 是桌面 AI 设置的事实源文件：`state` 承载连接与模型选择，`firstRunSetup` 承载首启向导记录。底层 `@tauri-apps/plugin-store` 是整文件内存缓存语义——`save()` 用整个缓存覆盖写文件、文件只在创建 store 时读一次、`store://change` 只在进程内写入时发出，因此"以内存为准整块写回"会吞掉外部（Agent 脚本、运维、其它进程）写入的连接。当前实现按三条规则收口：

1. **写入前重读**：每次落盘前 `reload({ ignoreDefaults: true })` 再决定写什么。磁盘版本等于上次基线时直接写内存版本；被外部改过时做三方合并（以连接 `id` 为键）：本次改动过的连接以内存为准，没碰过的以磁盘为准（外部新增保留、外部删除采纳）；本次正在编辑、而磁盘上已被外部删除的连接按内存版本写回，不静默丢用户操作。合并结果再过一遍 sanitize，失效的选择引用按既有规则清理。
2. **同窗口串行**：`state` 与 `firstRunSetup` 是两个 store 实例、同一个文件，"reload → set → save" 经 `src/ai/ai-settings-file-lock.ts` 排队，避免交错时把对方尚未落盘的改动丢掉。队列在真正执行时采样当前内存；保存完成后将 IO 期间后续本地增改删重新合并到落盘结果，旧写入不覆盖新修改，也不把刚接纳的外部新增当作删除。跨窗口仍是非原子的读改写，属已知残余风险。
3. **显式重载**：进入 AI 设置页时重读；运行中的实例可通过 `z-pet --reload-ai-settings` 收到 `ai-settings-reload-requested` 事件并重读（复用单实例插件的 argv 转发，见 `src-tauri/src/platform/single_instance.rs`），外部写入无需重启即可生效。带该旗标的第二实例只广播事件，不唤起桌宠；启动阶段窗口尚未创建时事件可能丢失，此时启动本身就刚从磁盘读过设置。

原生启动先创建本应用的 AppData 根目录，不预写设置文件；Windows 的 Roaming 与诊断使用的 Local 根独立，创建失败只记录固定低敏码并保留降级恢复路径。初次打开也执行严格 `reload → get`：plugin-store 2.4.2 的 load 会忽略初次文件读取错误，不能单凭返回空缓存断言磁盘为空。仅首次从未观察到磁盘数据且收到精确文件不存在错误时按新安装处理，允许首次保存；权限、坏 JSON、目录类型错误或已存在文件随后消失均保留失败，不以缓存覆盖。首启记录保持原有 best-effort / fail-open 行为，但首次 defer / reset 也能创建文件并在重启后读回。

凭据不在接纳范围内：`~/.zpet/credentials.json` 本来就按请求现读磁盘（见 [ai-credential-boundary.done.md](./ai-credential-boundary.done.md)）。

兼容模式属于高级设置：默认用户只需要理解服务商、凭据和模型；只有配置兼容 endpoint、SDK fallback 或非默认协议时，才需要显式切换 `apiFormat`。实际请求路径和认证方式也不应在新建连接主层常驻展示，它们属于高级兼容设置或连接诊断。

设置页应根据当前解析出的 route 展示结构化动作能力状态，并叠加当前 product runtime policy。基础表情反馈来自文本聊天通用的本地生命周期与 assistant emoji 情绪路由，不属于 provider / model 的 route capability，也不在设置主层作为能力标签展示。native tool-call 路线和 route-capable SDK fallback 路线可以在高级 / 诊断层说明 route 支持结构化动作建议，但如果 `AI_PET_ACTION_TOOL_CALLS_ENABLED` 仍为 `false`，主层不应把它表达成已启用能力；route-level `toolCalls: false` 应表达为当前连接不支持结构化动作建议。普通用户层面应优先理解：只要文本聊天可用，仍可通过聊天生命周期和 emoji 情绪标记产生基础表情反馈，避免把 tool-call route 状态误读成桌宠生命感是否存在。

多条已保存连接可以同时提供聊天候选，不存在全局互斥的连接激活状态。聊天窗口按连接分组展示已添加且启用的模型，同一模型 ID 在不同账号中是不同选项。选择将 `{ configurationId, modelId }` 固定到当前会话并更新最近使用模型。新会话优先采用 `defaultChatModel`，为空时采用 `lastUsedModel`；已有会话不随其变化。第一批只添加一个可用模型时可初始化最近使用，多模型同时添加不按返回顺序暗设默认；后续保存不改写用户选择，也不能从推荐目录补齐运行时配置。

AI 设置内不再有聊天启动入口：[ZP-2026-0114](../../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md) 引入的服务商卡“开始聊天”主动作与更多菜单项、[ZP-2026-0091](../../tasks/done/ZP-2026-0091-ai-settings-first-run-ui-simplification.md) 的状态驱动修复主动作，已由 [ZP-2026-0182](../../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md) 移除；聊天由桌宠 / 托盘 / 控制台入口打开，不回改这两个任务的验收结论。`openPetChatWindow({ configurationId })` 的连接意图协议（稳定 `intentId` 的 URL / 定向事件、唯一模型直接选择 / 多模型限定候选、安全空会话复用、`lastUsedModel` 更新、忙碌即时拒绝、目标失效或持久化失败阻断、未测试 / 最近失败不增加门禁）保持不变，当前由 E2E 场景视图与单测覆盖，没有设置页调用方。普通无意图打开仍恢复当前会话，保存 / 编辑 / 测试连接不抢占会话选择的规则继续有效。

ZP-2026-0116 的模型行调用 `openPetChatWindow({ configurationId, modelId })`，可选 `modelId` 沿 URL、定向事件、bootstrap 与重试保留。显式模型仍启用时直接使用，即使该连接有多个模型也不再要求选模；显式目标失效时阻断，不回退到同连接的其他模型。连接入口未指定 `modelId` 时继续使用上述唯一模型 / 限定选模规则，并复用相同的安全空会话、忙碌保护、就绪检查和持久化失败语义。

删除凭据的范围以配置身份为准：勾选清理时先删除当前连接级 Key；若同 provider 仍有其他配置，保留旧版 provider 共享 Key，避免其他账号失去 fallback。最后一个同 provider 配置删除时才一并清理共享 Key；清理重试可因新增账号缩小范围，不因其他账号后来被删而扩大范围。未勾选时保留的独立 Key 不会自动分配给其他服务商。

UI 新建服务生成独立 id 与连接级 `credentialRef`；追加模型必须显式复用已保存服务。编辑携带既有 id，改名或改地址保留身份；切换 service preset 则显式分离为新建服务，原服务与 Key 不变。store 的无 id 老调用仍保留按 service preset、名称、provider、协议和规整地址合并的兼容行为，新 UI 不以此识别账号。一个服务可共享多个模型，不同账号即使品牌、地址与模型相同也保持独立凭据。

编辑服务时，连接级「兼容模式」显示服务的默认协议，「实际请求路径」按测试模型的生效协议计算。切换服务预设时，表单使用新预设的模型发现方式。

刷新目录会为模型池成员补齐未知的名称、能力和 token 上限，保留已有值及图像理解用途。未添加候选按本次返回的字段更新，目录省略的字段沿用上次值。

模型池附近提供「新会话默认模型」，空值表达为“最近使用的模型”；它只决定尚未选模的会话如何初始化，不改变当前会话。连接测试目标、会话当前模型与标题优化模型各有独立用途。

标题优化模型在 AI 设置的「默认模型 / 自动命名」中呈现，是轻量 task-model 配置。它引用已保存连接下的某个模型，默认值为空，UI 表达为“关闭 · 使用首条消息”。为空时聊天只使用首条用户消息或图片上下文生成确定性兜底标题，不发起额外 LLM 调用；如果用户希望复用主聊天模型，也必须显式把该模型选为标题优化模型。title task 路由解析必须从被引用连接继承 `credentialRef`、规整后的 `baseURL`、连接级 `apiFormat` 和模型级 `apiFormat` / `upstreamModelId` 覆盖；`titleTaskModel` 自身不能另存 API key、provider raw payload、独立 base URL、完整请求 payload 或 title prompt。被引用连接或模型失效时，聊天静默保留兜底标题。

## 运行时配置就绪边界

`src/ai/ai-settings-store.ts` 的 `resolveAiModelSelection` 按会话的 `{ configurationId, modelId }` 解析聊天配置，并从该连接继承地址、凭据引用和模型 metadata。显式引用的连接被删除、模型被移除或禁用时返回 `undefined`，聊天提示“此会话的模型已不可用，请重新选择”，不得静默改走其他连接或账号。`getActive*` 等旧接口仅作为最近使用选择的兼容入口，不再形成连接激活门禁。`getSnapshot` / `createDefaultAiSettingsSnapshot` 保留为设置表单和旧配置编辑 API 的默认值，不得作为运行时“已配置”的证据；保存表单应使用 `saveConfiguration` 返回的连接刷新自身，不得用该默认快照代替保存结果。

`src/ai/ai-chat-readiness.ts` 统一解析所选连接、已添加且启用的模型、地址与凭据存在性，输出 `ready / checking / blocked` 和用户可修正的短状态。readiness 只判断结构是否配齐，不读取 `modelTests` / `connectionTest`，也不产出未验证或测试失败提示：测试记录只在 AI 设置中作为历史事实呈现，聊天 composer 仅在不就绪时显示状态行，就绪后不追加验证摘要。正式 bootstrap 延迟到请求时创建 responder，失败不回退模拟回复；模型选择器只展示已添加且启用的成员，切换时一起切换凭据和模型 metadata。是否测通不决定候选可见性或聊天就绪状态。

Native `ai_has_chat_credential` 复用当前聊天的本机连接级凭据 / 旧 provider key fallback 查找，只返回 boolean，读取失败只返回固定错误；不读取其他账号密钥给 UI、不联网测试、不返回 key 或原始异常。当前 native 路径的存在性检查与实际本机凭据解析一致；服务预设 `optional / none` 不要求凭据存在。发送、重试、重新生成和编辑重发共用前置检查，在写入消息与触发 thinking 前阻断已知不可用配置。

`ai_get_auth_status` 另通过独立 protocol 7 worker 返回连接级 `configured` / `missing` / `unavailable`、认证类型和非敏感 binding 摘要。选中 Pi 的 Chat / Responses 路线可将当前连接 Key 经一次性 stdin 放入临时 provider-scoped store，调用 Pi `checkAuth()`；`none` 不转发 Key，不读取环境或其他账号凭据。未选中 Pi 时保留宿主已解析的凭据状态，不因 worker 未拿到 Key 错报 missing。这不是联网认证或生成成功证据，也不替代最小 probe。

App-scoped store 支持订阅跨 WebView 的 state 变化与显式 refresh；聊天在返回窗口和提交前刷新。旧异步凭据检查用 revision 隔离；配置失效时保留草稿与历史。已有 app store 的空配置是用户事实，不再从遗留 localStorage 复活连接；旧 `activeConfigurationId` 迁移为最近使用选择，旧显式未选择状态也须保留。删除连接或模型时清理失效的 app 默认 / 最近使用 / 标题模型引用，已有会话仍保留原引用并提示重选，不能自动复活或替换该选择。

控制台订阅同一设置存储的变化，排队刷新模型总览与连接列表；有效的搜索 / 筛选、滚动、焦点和打开的编辑草稿保留。外部变化使筛选目标失效时回落到有效范围，不能用旧列表覆盖新的连接事实。

### 首启向导状态与离线演示路线（ZP-2026-0086）

`src/ai/ai-first-run-setup.ts` 以已添加模型而非服务数量判断配置事实：存在成员（含停用项）为 `configured`；只有零模型服务仍未配置；从未交互可 `offer`，已推迟或完成过模型选择后删空为 `resume`，不反复自动弹出。显式 `aiSetup: "first-run"` 直接进入与常驻添加相同的提供商选择和连续编辑，不再展示额外四选一路径页；取消记为推迟，不强制进入演示。推迟记录继续由 `src/ai/ai-first-run-setup-persistence.ts` 保存到 `ai-settings.json` 的 `firstRunSetup` key，旧四路径记录与路由保持兼容。持久化 degraded 时等待恢复，不能把读取失败当成空配置开始编辑。

无配置用户的离线演示路线由 `src/chat/pet-chat-demo-responder.ts` 与 chat bootstrap 的演示挂载承接：`requestDemoMode`（chat 窗口 `?demo=1` 或 quick-input 演示入口）只在"持久化 ready 且零启用模型"时生效，已配置用户与存储 degraded 场景不进入演示。演示实例以 `respond` 直注确定性本地 responder（FNV-1a 哈希选回复，情绪/动作建议 source 为 `local-rule`），每条回复自带"【演示回复】"披露，runtime status 为 `demo`（"演示模式"），不接 conversationStore / attachmentStorage / titleGenerator，演示历史只存在于窗口内存。演示实例订阅 settings store，出现启用模型即自动重建真实实例并经 `getDraftText` / `initialDraftText` 保留输入草稿；该草稿保留机制同样用于 ZP-2026-0084 的晚到恢复重建。向导入口透传：`openPetConsoleWindow({ section: 'ai', aiSetup: 'first-run' })` 写入 URL 与 `PET_CONSOLE_NAVIGATE_EVENT` payload，由控制台 AI 面板消费。

## 连接测试

连接测试是 z-pet AI 配置的核心能力，应独立于实际聊天。

每条连接的 `modelTests` 对每个已添加模型保存至多一条最近记录：`modelId`、`testedAt`、`ok` 和可选 `errorKind`。旧 `connectionTest` 只映射到所测模型，并作为兼容摘要保留；结果不是历史时间线或持续可用证明。每次保存递增 `testRevision` 以拒绝晚结果，名称等无关修改保留已有记录；Key、地址、共享协议变化清除受影响结果，模型级请求覆盖变化只清对应模型记录，删除模型清其记录。`recordConnectionTest(configurationId, result, expectedRevision)` 拒绝版本不符、连接删除、目标停用 / 删除或返回模型不匹配的结果。失败不自动禁用模型。

模型池按各自的最近记录展示结果，测试中目标以 `{ configurationId, modelId }` 标识。手动测试从当前连接生成内存快照，替换测试目标并保留认证、凭据和模型级兼容设置，不改写连接 `modelId`、默认、最近使用、标题模型或会话选择。提交后的批量验证复用同一 tester 顺序执行，受 `testRevision` 和取消后续请求约束，不新增测试历史系统。

ZP-2026-0089 起连接测试语义由 `src/ai/ai-connection-test-semantics.ts` 的三组契约统一表达，设置表面不得各自拼装：

- **probe 风险披露**（`describeAiConnectionTestRisk`）：当前所有路线的连接测试都是最小生成 probe（固定一句话 prompt）；披露契约与 `AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS` 要求请求级 16 token 预算。SDK fallback 使用 `maxOutputTokens`；native Responses 使用 `max_output_tokens: 16`（[ZP-2026-0113](../../tasks/done/ZP-2026-0113-native-responses-connection-probe-contract.md)），chat-completions / Messages / GenerateContent 使用各协议预算。Responses 预算包含可见输出与 reasoning，不保证 16 个可见 token，也不是服务商实际账单的绝对上限；模型候选重试每次都保留预算，不因服务不支持预算而移除它。`/models` 只用于模型发现，不能证明所选模型可生成，因此不作为连接测试终态证据；未来免生成 probe 以 `AiConnectionTestProbeKind` 扩展。设置表面必须在触发前展示披露文案：连接表单页脚常驻披露行（`data-ai-connection-test-risk`）；模型池行触发测试时以 toast 重复披露“真实请求 / 可能消耗额度 / 计入限流”。服务商卡的测试按钮已随 [ZP-2026-0182](../../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md) 下线，测试只挂在模型行。
- **连接验证状态**（`resolveAiConnectionVerification`）：五态互斥契约——`saved`（必填 Key 未保存且无测试记录）/ `unverified` / `verified` / `recent-failure` / `credential-unreadable`，优先级为凭据不可读 > 最近测试失败 > 已验证 > 缺 Key 已保存 > 未验证。测试是历史事实，凭据缺失不掩盖它（可用性由凭据行与 readiness 表达）；同步凭据检查只有 configured/missing，异步读取失败（凭据不可读）由聊天 readiness 的 blocked+可重试表达。设置页自 ZP-2026-0182 起不再在服务商行展示验证状态：模型池行按逐模型测试记录显示未测试 / 测试中 / 已验证 / 测试失败，五态契约继续由诊断导出与 E2E 场景消费。
- **失败修复方向**（`resolveAiConnectionFailureRecovery`）：每条失败诊断映射到一个主要修复方向（`api-key` / `base-url` / `model` / `permission` / `api-format` / `network`）与次要方向、脱敏指引文案；403 的 `invalid-credential` 归账号权限，401 归 Key 本身，限流归账号额度侧。连接测试 toast 建议、诊断详情与复制摘要都从该契约取文案与“修复方向”行，控制台不得再各自维护一套错误文案。

测试请求要求：

- 通过 AI Gateway 或 Tauri native command 发起，不能从 UI 直接拼 provider 请求。
- 显式选中 Pi 的 Chat / Responses 路线通过独立 protocol 7 probe worker，复用聊天与标题的连接 resolver、模型 ID、协议、endpoint 和临时凭据 store；其余保留现有路线。Responses 此时仍需显式 Pi，不改变默认后端。Pi probe 只发一次固定 prompt，请求预算严格为 16，关闭全部工具，不自动改模型、重试 endpoint 或跨后端重放。
- 使用当前 provider settings、当前连接 credential ref 和 credential store。
- 使用当前 service preset 推导出的 credential policy 判断是否必须提供 API Key；无需 API Key 的本地兼容服务可以跳过 credential lookup 并继续执行 native 诊断。
- 请求 payload 尽量小，避免消耗大量 token。
- 测试成功需取得有效生成证据，不能仅证明请求受理。SDK fallback 消费流到结束，首块后立即失败不会报成功（ZP-2026-0089）；native chat-completions 有界读取正文并检查非空文本。原生 Responses（ZP-2026-0113）固定非流式，复用 `response_budget` 的 4 MiB 字节上限读完并解析 JSON，要求无生成错误且有非空 assistant 文本：接受 `completed`，或 `incomplete_details.reason == "max_output_tokens"` 的 `incomplete`；兼容顶层 `output_text` 也必须满足终态条件。非终态、未知 / 缺失 status、content_filter、空文本、reasoning-only、refusal-only、坏 JSON、超限、提前 EOF 均失败，不因 2xx 或部分文本记录为已验证。本切片仅证明最小文本生成；16 token 全用在 reasoning 导致失败不表示模型永久不可聊天。Messages / GenerateContent 仍仅按 HTTP 2xx 判成功，不能据此宣称已验证生成终态。
- SDK 排空由 `AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS`（30s）兜底；native 每个候选 HTTP 请求（含 Responses body 读取）由 Rust `AI_CONNECTION_TEST_TIMEOUT`（10s）约束，候选重试没有共享的 10s 总时限。Responses headers 后挂起归 `request-timeout`，成功正文超限 / 无有效生成证据归已有 `provider-unavailable`；保留 HTTP status 与非 2xx 既有分类，不返回 provider 原始正文或凭据。
- 返回统一 `AiConnectionDiagnostic`，而不是 provider 原始响应。
- Pi Responses 以流式 SDK 的完整终态为证据，沿用原生 Responses 的成功语义：事件与 status 一致，且有非空 assistant `output_text` 的 `completed`，或 `max_output_tokens` 导致的 `incomplete`。重复 / 终态后事件、缺失 status、queued / in_progress、refusal-only、reasoning-only 和 user echo 均不能验证成功。公开 SDK hook 要求最终 payload 仍有合法的 16-token 预算；上游认证推断若移除预算，失败关闭，不以无上限请求代替。
- Pi ready 上限 5 秒，probe 执行上限 30 秒；取消和超时回收 worker，并有界排空私有诊断 stderr。probe 省略显式思考覆盖并使用服务端默认行为；不保证 16 token 内一定出现可见文本。实现与 fixture 不替代各服务商的真实 probe 验收。
- 控制台第一层只展示普通摘要和下一步建议，例如“连接正常”“缺少 API Key”“API Key 无效”“模型不可用”“服务暂不可用”“请求超时”；provider、model、兼容模式、endpoint、credential source 和 HTTP status 放入折叠诊断详情。
- 诊断详情可展示由应用生成的脱敏结构化摘要，字段只能来自下列允许清单和桌宠能力摘要，不能展示 provider 原始响应或任何 secret；复制 / 导出动作统一由控制台诊断页的 `导出诊断` 承接，普通 AI 设置页不保留局部复制按钮。

诊断字段允许包含：

- `providerId`
- `modelId`
- redacted `baseURL`；用户可见诊断展示为规整后的 API 根路径，保留 origin + path，剥离 query / hash 和完整 endpoint 后缀
- `apiFormat`，例如 `openai-responses`、`openai-chat-completions`、`anthropic-messages`、`gemini-generate-content`、`ai-sdk-adapter-fallback`
- endpoint 类别或路径摘要，例如 `POST /responses`、`POST /chat/completions`、`POST /messages`、`POST /models/{model}:generateContent`、`GET /models` 或 SDK adapter
- 当前 route 的结构化动作能力与 runtime policy，例如“当前路线支持，运行时暂未启用”或“当前路线不支持”；普通表情反馈还可能来自 emoji 情绪路由
- credential source，例如 `z-pet-local-file`、`env-var`、`missing`、`not-required`
- HTTP status code 或应用错误类别
- `missing-credential`、`invalid-credential`、`model-unavailable`、`provider-unavailable`、`rate-limited`、`request-timeout` 等错误类型

诊断字段禁止包含：

- 明文 API key 或 token
- Authorization header
- provider 原始 response body
- 包含 secret 的 URL
- 用户聊天内容

## 聊天请求流程

长期聊天流程如下：

1. Chat UI 提交用户消息和当前桌宠上下文。
2. AI Gateway 用当前会话的连接与模型引用解析 z-pet app-scoped provider settings，继承对应连接与模型 metadata，包括按模型配置的思考强度；无效显式引用阻断请求并提示重选。
3. AI Gateway 通过 credential boundary 获取当前连接 credential ref 的 credential 状态，并兼容旧 provider id key 与环境变量 fallback；当前 service preset 的 credential policy 为 `none` 时，native 路线应跳过本机凭据读取，`optional` 时有 key 则使用、无 key 也可继续。
4. AI Gateway 解析包含 `apiFormat` 的 model route，Provider adapter 或 Tauri native command 根据该格式发起请求。
5. Provider transform 输出统一聊天事件。
6. Chat UI 展示文本、失败类别和必要的脱敏诊断摘要。
7. Pet Runtime 只消费应用级事件或受控动作意图，不理解 provider 配置。

OpenAI-compatible 可以继续走 Tauri native command，以规避 WebView/CORS 并把 key 使用收口到本机边界；但它必须使用 z-pet 自己的 provider settings 和 credential store。

自动标题 task 不属于主聊天请求流程。它只能在首轮 assistant 回复完成后、且 `titleTaskModel` 已配置时独立解析标题优化路线；生成结果通过 `ConversationStore` 条件写回 session title metadata，不写入消息历史，也不把失败提升为聊天错误。

## 与 OpenCode 的关系

z-pet 可以借鉴 OpenCode 的这些设计：

- provider registry 和 model id 分层
- provider options 与 adapter 分离
- 错误分类和 provider transform 收口
- 对 OpenAI-compatible endpoint 的通用支持

z-pet 不应依赖 OpenCode 的这些运行时事实：

- `~/.config/opencode/opencode.json`
- `~/.local/share/opencode/auth.json`
- OpenCode 的 provider key precedence
- OpenCode 的插件、session、agent 或私有 runtime 状态

如果未来提供“从 OpenCode 复制配置”的能力，它应是用户显式触发的一次性导入或表单填充，并且必须让用户确认后保存到 z-pet 自己的 settings / credential store。

## 与 ZCode 的关系

智谱 ZCode 是 provider 账号连接维度的对标对象（[ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md) 2026-09-29 增补），外部事实固定在 [ZCode 连接与 Provider 配置调查](../../material/reports/zcode-provider-connection-research-2026-09-28.md)。

z-pet 可以借鉴 ZCode 的这些设计（按 z-pet 自有概念重述）：

- 「编程套餐 / 通用 API」作为两个显式服务模式，endpoint 与账号类型绑定展示，不让用户靠隐藏字段猜测地址
- 账号 / 远端返回的模型权限只作为候选事实，默认不启用订阅外模型；其 fail-closed 权益 overlay 与本文档的模型候选化（ZP-2026-0088）方向一致
- 图片能力「支持 / 不支持 / 能力未知」三态与请求前拦截策略，与 route-level vision 的保守解析互相印证
- Coding endpoint 不能与通用 endpoint 互换、同名模型在不同协议下能力判定可能不同，这两条进入连接诊断与错误提示语料

z-pet 不应把 ZCode 的这些事实当作运行时依赖或隐式承诺：

- OAuth / 账号授权窗口与编程套餐绑定：z-pet 当前没有 OAuth；ZP-2026-0090 仅实现 API Key 路线，是否引入 OAuth 仍需单独决策确认，不因 API Key 路线实现而隐式承诺
- 套餐购买、额度展示、团队席位管理：智谱账号服务与商业能力，不属于 z-pet provider settings
- `~/.zcode/v2/config.json` 等 ZCode 本机配置与运行时状态：不是 z-pet 的配置或凭据来源
- 服务端统一下发 Coding Plan 内置模型上下文窗口的机制：z-pet 不运营模型服务，模型 metadata 只能来自远端发现与显式确认

当前 z-pet 的智谱路线事实（ZP-2026-0090 已完成，真实 Key 联调证据见任务报告）：内置四个 service preset，分别覆盖 BigModel / Z.ai 的通用 API 与 Coding Plan 专用 endpoint，均使用 `openai-compatible + openai-chat-completions`；通用与 Coding Plan 的推荐模型和 `openai-models` 远端候选分开维护，候选默认不启用。真实 Key 已确认四条官方 `/models` 都返回 OpenAI `data[]`，并完成通用 / Coding Chat Completions 最小请求；Coding 目录不能单独证明套餐权限，官方兼容 API 也没有公开余额查询端点。错误 endpoint、Key 类型、余额 / 权限和套餐外模型的修复建议由 `src/ai/ai-zhipu-route.ts` 提供；1113 余额耗尽处理由 loopback smoke 与发行契约测试作为可重复门禁。当前仍没有 OAuth 或 ZCode 本机配置依赖；发行级 E2E 是 ZP-2026-0093 的独立门禁。

## 当前实现与目标任务的边界

本文档主体描述已落地事实。任务目录与验收证据决定各切片的交付状态；真实账号、安装级和发行级证据不能由本地单测替代。当前实现与相关任务的边界如下：

| 目标任务 | 目标状态 | 与当前实现的差异 |
| --- | --- | --- |
| [ZP-2026-0091](../../tasks/done/ZP-2026-0091-ai-settings-first-run-ui-simplification.md) | 首配界面简化：短列表推荐路径、渐进式连接步骤、连接卡片“开始聊天 / 修复连接”主动作 | 已验收：provider picker 推荐首屏 + 搜索 / “更多服务”目录，卡片主动作按 verification 五态与智谱端点错配推导（复用 0089 / 0090 契约，不另写状态分类），“开始聊天”不改写连接 / 会话级选模，删除菜单明确“删除并清除本机 Key”；本地单测、构建与三档真实页面 QA 已过，收尾记录见任务正文 |
| [ZP-2026-0093](../../tasks/done/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) | AI 模型配置发行 E2E 硬门禁（loopback provider fixture、Tauri 临时 profile、脱敏验收报告） | 实现完成、双平台通过：`npm run ops:ai-release-e2e` 在 macOS arm64 与 Windows x64 各跑一次完整 16 动作，均 439 项 renderer / native 检查 + 107 项编排检查全通过、secret 扫描 0 泄漏（Windows 为干净提交构建）；发行要求固化在 [release checklist](../../ops/release-checklist.md)。真实 Provider 补充验收（可选）与安装器级链路仍未覆盖，任务在 verifying 等待人工验收 |
| [ZP-2026-0113](../../tasks/done/ZP-2026-0113-native-responses-connection-probe-contract.md) | 原生 Responses probe 的输出预算、有界读取与生成终态证据 | 已验收：16 token 请求预算、有界 JSON 读取、合法终态 + assistant 文本判定；Rust loopback、前端卡片与 macOS 隔离 WebView 发行 E2E 全部通过，[脱敏证据](../../material/reports/native-responses-probe-acceptance-2026-10-10.md)；独立于 SDK fallback 的 0089 修复 |
| [ZP-2026-0114](../../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md) | 显式连接聊天入口传递目标连接，并处理选模 / 新会话与输入保护 | 已实现连接 ID + 稳定意图的跨窗口入口、限定选模、安全空会话与忙碌 / 失效保护；隔离 WebView A/B loopback 验证新窗口、已有窗口真实发送与关闭恢复；保存 / 测试不抢占选模的 0035 规则保留 |

ZP-2026-0084、0085、0087、0089 的任务正文仍以 `verifying/` 作为当前状态来源；ZP-2026-0086、0088、0090、0091、0092 已完成验收并移入 `done/`。相关本地实现与单测结论已回填上述事实；发行级 E2E 仍由 ZP-2026-0093 独立负责。

## Error Handling

AI 配置和聊天都必须使用同一套错误类别：

- `missing-credential`：当前连接按 credential policy 需要 key，但 z-pet credential store 和环境变量中缺少可用 key
- `invalid-credential`：key 存在但 provider 拒绝，包括账号被服务商拒绝的计费类错误（如智谱 1113「余额不足」、HTTP 402 或 insufficient / credit balance body；ZP-2026-0090 起由 native `map_ai_http_status` 统一归类）
- `model-unavailable`：模型不存在、账号无权限或 endpoint 不支持该模型
- `provider-unavailable`：网络、DNS、CORS/native transport 或 provider 服务不可用
- `rate-limited`：provider 限流
- `request-timeout`：请求超时
- `unsupported-capability`：当前 provider/model 不支持请求能力

UI 文案应面向普通用户，诊断详情面向排障，但两者都必须脱敏。

## 代码位置

当前相关代码位置：

- `src/ai/ai-provider-registry.ts`：provider catalog
- `src/ai/ai-service-preset-catalog.ts`：用户可见 service preset、credential policy、OpenCode Go 默认值、本地服务默认值、智谱 BigModel / Z.ai 通用与 Coding Plan 预设（ZP-2026-0090）和 legacy 推断
- `src/ai/ai-zhipu-route.ts`：智谱路线的非敏感描述、端点错配检测与错误类别到修复建议的映射（ZP-2026-0090）
- `src/ai/ai-model-routing.ts`：provider/model/apiFormat 到 route-level `toolCalls` 的解析；支持连接默认与模型级 metadata 覆盖
- `src/ai/ai-settings-store.ts`：app-scoped AI provider settings、默认 / 最近使用选择、版本化测试记录和显式模型引用解析；保存 `modelIds` 兼容列表和 `AiConnectionModel[]` metadata，包括可选模型级 `apiFormat`
- `src/ai/ai-settings-persistence.ts`：app-scoped 设置的 Tauri app store 持久化、best-effort 写入队列和 `flush()` 落盘结果暴露
- `src/ai/ai-first-run-setup.ts`：以成员事实判断 offer / resume / configured、删空不重复弹出、推迟记录与旧路径兼容
- `src/ai/ai-first-run-setup-persistence.ts`：向导推迟记录的持久化（`ai-settings.json` 独立 key、显式 browser-local、内存实现与 fail-open 解析）
- `src/chat/pet-chat-demo-responder.ts`：无配置用户的离线演示 responder（确定性回复 + local-rule 动作建议 + 演示披露）
- `src/chat/pet-chat-bootstrap.ts`：演示模式挂载与配置完成自动恢复（草稿保留）；`src/bootstrap/quick-input-view.ts`：首启决策驱动的向导 / 演示入口
- `src/ai/ai-persistence-bootstrap.ts`：AI 配置持久化统一 bootstrap（ZP-2026-0084）——settings 与 credential store 的 `ready` / `degraded`（`timeout` / `load-failed`）状态机、晚到结果恢复、`retry()`、窗口级共享实例 `getDefaultAiPersistenceBootstrap()` 和显式 browser-local 通道；控制台 / 聊天 / 快速输入 / 故事 / 默认 responder 兜底都从这里解析，生产路径不回退 WebView localStorage 或内存实现
- `src/console/ai-settings-configuration-save-flow.ts`：独立账号保存、凭据失败回滚、flush 与草稿恢复、保存后有界顺序验证和取消后续请求
- `src/console/ai-settings-render-utils.ts`：连接表单的地址可见性、生效地址解析、保存/测试前 URL 校验与预设辅助（ZP-2026-0087）
- `src/ai/ai-connection-diagnostic.ts`：连接测试的统一脱敏诊断契约
- `src/ai/ai-connection-test-semantics.ts`：连接测试语义契约——probe 风险披露、五态连接验证状态与失败修复方向映射（ZP-2026-0089）
- `src/ai/ai-model-discovery.ts`：远端模型发现的统一脱敏结果契约；`computeAiModelCatalogVersion` / `createAiConnectionDiscoveryRecordFromResult` 派生连接级目录版本与刷新记录（ZP-2026-0088）
- `src/ai/ai-tauri-model-discovery-runner.ts`：连接级远端模型发现 runner
- `src/ai/ai-model-catalog.ts`：Pi 公共目录 DTO 校验、binding 匹配与用户候选投影
- `src/ai/ai-tauri-model-catalog-runner.ts`：Tauri protocol 7 公共目录 runner
- `src/ai/ai-auth-status.ts`：连接级三态认证状态与非敏感 binding 摘要
- `src/ai/ai-tauri-auth-status-runner.ts`：Tauri auth-status 窄 runner；不接收或返回凭据。设置 UI 自 ZP-2026-0182 起不再调用（服务商卡的「检查认证」与认证状态展示已移除），runner、Rust command、Pi worker 与随包清单保留，运行时退役另行决定
- `src/console/ai-settings-model-discovery-controller.ts`：草稿内发现候选与 discovery 记录、切换目标时隔离晚结果、端点变化清除目录记录
- `src/ai/ai-credential-store.ts`：credential store 抽象
- `src/ai/ai-tauri-credential-persistence.ts`：Tauri local file credential persistence 与 legacy keychain persistence
- `src/ai/ai-tauri-connection-test-runner.ts`：OpenAI-compatible native 连接测试 runner
- `src/ai/ai-gateway.ts`：聊天事件与错误分类
- `src/ai/ai-gateway-service.ts`：settings / credential / provider / connection diagnostics 的装配入口
- `src/ai/ai-tauri-text-chat-runner.ts`：OpenAI-compatible native runner
- `src-tauri/src/commands/ai.rs`：Tauri native command、provider HTTP 请求、连接测试诊断、远端模型发现、`ai_get_model_catalog` 和 `ai_get_auth_status`
- `src/console/app.ts`：控制台 AI 设置入口
- `src/console/ai-settings.ts`：设置页和连接诊断中的动作能力提示
- `src/console/ai-settings-state.ts`：模型池、次级服务窗口、搜索筛选、连续编辑和测试目标的窗口级状态
- `src/console/ai-settings-model-overview.ts`：已添加成员投影（含停用项）、显式服务归属、服务商筛选和逐模型状态
- `src/console/ai-settings-model-overview-interactions.ts`：模型总览导航、筛选、指定模型聊天与重绘焦点 / 滚动保留
- `src/console/ai-settings-panel.ts`、`src/console/ai-settings-form-dialog.ts`：统一模型添加 / 编辑、共享服务维护、停用 / 删除、内存草稿冲突与二级窗口焦点恢复
- `src/console/ai-settings-connection-test-actions.ts`：保留认证策略、凭据与模型 metadata 的指定模型测试快照
- `src/shell/pet-chat-window.ts`、`src/chat/pet-chat-connection-intent.ts`：连接与可选模型意图的跨窗口传递、重试和目标解析
- `src/chat/pet-chat-ai-routing-state.ts`：按连接与模型身份生成候选、初始化会话选择与解析能力
- `src/chat/pet-chat-composer-rendering.ts`：按连接分组、可搜索的模型选择器
- `src/chat/pet-chat-app.ts`：会话选模、就绪检查与聊天失败摘要展示入口
- `src/chat/conversation-store.ts`：会话模型引用的持久化契约

## Invariants

- z-pet AI 聊天必须能在没有安装 OpenCode 的机器上独立工作。
- OpenCode 只能作为设计参考或显式导入来源，不能作为 z-pet 默认运行时依赖。
- provider settings 是 app-scoped data，不属于可分享桌宠套组。
- credentials 是 credential-scoped secrets，只能进入 z-pet credential store。
- AI settings / credential store 的解析必须走统一 bootstrap（ZP-2026-0084）：canonical 加载失败或超时进入显式 degraded（只读 + 可重试），不得静默回退 WebView localStorage 或内存实现伪装可用；浏览器 demo 的 browser-local 实现必须显式标记且不是桌面事实源。静态边界检查 `src/ai/ai-persistence-boundary.test.ts` 守住该规则。
- 连接保存、编辑和测试不得切换已有会话；测试模型、新会话默认、最近使用与会话当前模型必须分离。
- 聊天模型身份必须包含连接 id 与模型 id；显式引用失效时提示重选，不静默切换连接或账号。
- AI 设置落盘必须先重读磁盘再合并，不得用内存快照整块覆盖外部写入；外部写入的接纳路径是"写入前重读 + 进入设置页重读 + `--reload-ai-settings` 信号"，不是文件监听（ZP-2026-0139）。
- 连接测试和聊天失败必须输出脱敏诊断，避免继续用单一“连接设置没有通过验证”掩盖 root cause。
- Provider 私有协议只能存在于 AI Gateway adapter / transform / native command 内部。

## Related Docs

- `docs/architecture/ai/ai-gateway.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-pet-persona.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-chat-runtime-events.done.md`
- `docs/architecture/state/preferences-state.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
- `docs/KB/decisions/0006-agent-product-benchmark-baseline.md`（对标基线，含 ZCode 增补）
- `docs/material/reports/zcode-provider-connection-research-2026-09-28.md`（ZCode 外部事实）
