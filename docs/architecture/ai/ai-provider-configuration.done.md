# AI Provider Configuration

> 状态：done
> 维护人：qzq
> 最后更新：2026-10-10（ZP-2026-0116 增加一级模型总览、单模型操作与指定模型聊天意图）
> 更新触发：AI provider 设置、模型选择、连接与模型分层、连接测试、emoji 情绪路由、诊断字段或配置归属变化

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

route-level 视觉能力（ZP-2026-0088）同样只承认显式事实：`resolveAiModelRoute(...).vision` 为 true 的唯一依据是连接模型 metadata 的 `supportsVision === true`（远端发现或等价的显式确认）。z-pet 不再从模型名（如 `gpt-4o` / `gpt-4.1` / `gpt-5` 前缀）推断视觉能力；能力未知一律保守解析为 false，图片附件保持阻断与可恢复提示。上游 `/models` 列表本身也不代表账号权限或真实可用，模型 ID、权限、上下文与工具能力的 unknown 状态必须在 UI 显式表达，不能为了让发送顺利而静默放行图片或工具请求。

### App-scoped Provider Settings

App-scoped provider settings 是当前设备上的非敏感用户设置，属于 z-pet 自己的 app state。

它包含：

- 每条 AI 连接的用户自定义显示名，用来让用户区分“这条连接叫什么”，而不是把 provider preset 当成名字
- 每条 AI 连接下的模型集合；同一个服务名、provider preset、请求格式和 API 根路径保存不同模型时，应合并到同一条连接记录，而不是新增重复连接
- 每条连接的测试模型 `modelId`；它用于连接表单和测试，不决定当前聊天模型。`modelIds` 保留兼容投影，`models: AiConnectionModel[]` 保存来源、`added` 成员资格、启用状态、展示名、远端发现能力、最近发现时间和可选模型级 `apiFormat`。已添加停用项为 `added: true, enabled: false`；未添加候选为 `added: false`。无标记旧配置只以原启用状态恢复成员，显式空模型数组是权威，不再从 legacy ID 补回。零模型服务和凭据可保留；备份读取遵守同一规则（ZP-2026-0127）。
- 新会话默认模型 `defaultChatModel` 与最近使用模型 `lastUsedModel`，均使用 `{ configurationId, modelId }` 引用，不能只按 provider 或模型字符串识别；具体会话的 `modelSelection` 由聊天历史域持久化
- OpenAI-compatible 自定义 API 根路径
- 当前配置解析出的 `apiFormat` 或用于迁移旧配置的格式推断结果
- 当前连接的 `credentialRef`；应用保存的 key 使用连接级 `ai-connection:<connectionId>`，旧 provider id key 仅作为兼容迁移 fallback
- 可选标题优化模型引用 `titleTaskModel`，只保存现有连接与模型 id；未配置时不进行 LLM 自动标题生成，也不隐式复用主聊天模型
- 连接测试版本 `testRevision` 和最近测试记录 `connectionTest`，只保存所测模型、时间、成功与否及脱敏错误类别

这些设置不随 `.zpet` 套组导出，也不从 OpenCode 配置文件导入为运行时事实来源。未来可以提供“参考 OpenCode 填充表单”的一次性导入能力，但导入后仍由 z-pet 自己保存和展示。

`servicePresetId` 是 app-scoped provider settings 的用户体验层字段，用来表达用户选择的服务模板；它不同于 provider id。当前内置 service preset 包括 OpenAI、Anthropic、Google Gemini、OpenRouter、DeepSeek、Qwen、Moonshot / Kimi、SiliconFlow、Groq、Mistral、Perplexity、MiniMax、xAI、智谱 GLM（BigModel 通用 / BigModel Coding Plan / Z.ai 通用 / Z.ai Coding Plan 四个预设，ZP-2026-0090）、火山方舟 / 豆包、百度文心 / 千帆、腾讯混元、自定义 OpenAI-compatible endpoint、OpenCode Go，以及 Ollama、LM Studio、llama.cpp、vLLM 等本地 OpenAI-compatible 服务。OpenCode Go 保存为 `servicePresetId: "opencode-go"`，运行时字段仍是 `providerId: "openai-compatible"`、`baseURL: "https://opencode.ai/zen/go/v1"` 和 `apiFormat: "openai-chat-completions"`。本地服务预设保存为 `providerId: "openai-compatible"`、各自 localhost API 根路径和 `apiFormat: "openai-chat-completions"`；品牌与本地服务预设的 API key 要求由 service preset catalog 的 `credentialPolicy` 推导，不接受连接级覆盖。自定义 OpenAI-compatible 服务是唯一例外（ZP-2026-0087）：连接可显式保存 `authPolicy: "optional" | "none"`，`required` 为默认值保持省略，由 `resolveAiServicePresetCredentialPolicy` / `getAiCredentialPolicyForSettings` 在 readiness、网关、标题任务和表单中解析。旧 `providerId: "opencode-go"` 或旧 `openai-compatible + https://opencode.ai/zen/go/v1` 会在读取时迁移到该 service preset。用户如果粘贴 `/chat/completions`、`/messages`、`/responses` 或 `/models` 这类完整 endpoint，设置 store 和诊断展示都会规整回 API 根路径。

智谱四个预设（ZP-2026-0090）都是 `providerId: "openai-compatible"` + `openai-chat-completions` + 各自官方根地址：BigModel 通用 `https://open.bigmodel.cn/api/paas/v4`、BigModel Coding Plan `https://open.bigmodel.cn/api/coding/paas/v4`、Z.ai 通用 `https://api.z.ai/api/paas/v4`、Z.ai Coding Plan `https://api.z.ai/api/coding/paas/v4`。Coding Plan 与通用余额不是同一 API 地址，官方明确 Coding 端点不能替换为通用端点；`src/ai/ai-zhipu-route.ts` 基于非敏感连接事实（预设 + 规整后地址）提供端点错配检测与错误类别到修复建议的映射，供连接表单字段反馈与连接测试 toast 消费，也可被连接卡片重排（ZP-2026-0091）与聊天失败摘要（ZP-2026-0093）复用。四个预设的远端模型发现走 `openai-models`（`GET /models`），发现结果按 ZP-2026-0088 候选语义处理；Coding 预设的内置推荐只列官方套餐事实源模型，订阅外模型由远端候选与手动添加承接。z-pet 不实现 ZCode 式账号登录 / OAuth，也不读取 ZCode 本地配置；外部证据见 [material 报告](../../material/reports/zhipu-bigmodel-zai-api-endpoint-research-2026-09-28.md)。

`ai_discover_models` 的 IPC wire tag 必须与前端目录保持一致（ZP-2026-0093 修复）：前端 `AiModelDiscoveryConfig` 与持久化统一使用 `{"type":"openai-models"}`，Rust `AiModelDiscoveryConfig` 枚举显式 `rename = "openai-models"`（`open-ai-models` 保留为 alias）。kebab-case 推导 tag 曾使真实控制台的发现刷新全部被反序列化拒绝——Rust loopback 测试直接构造枚举、前端测试 mock runner 都看不到 wire 层，这类契约由发行 E2E（`npm run ops:ai-release-e2e` 的 configure 动作对 fixture `/models` 的真实调用）守护。

波次 3 后，`apiFormat` 属于 app-scoped provider settings / route diagnostic 的非敏感配置事实，不属于 credential，也不能随 `.zpet` 套组导出。连接级 `apiFormat` 是默认路线，模型级 `AiConnectionModel.apiFormat` 是可选覆盖；最终请求格式按“模型级覆盖优先，连接级默认其次，provider catalog 默认兜底”解析。OpenAI-compatible 配置默认推导为 `openai-responses`，也可以显式保存 `openai-chat-completions`；OpenCode Go 当前订阅模型固定使用 `openai-chat-completions`；其他 OpenAI-compatible 服务的单个模型仍可手动覆盖为 `anthropic-messages` 以走 `/messages`。Anthropic 配置默认推导为 `anthropic-messages`，也可以显式保存 `anthropic-messages` 或选择 `ai-sdk-adapter-fallback` 作为兼容逃生路线；Gemini 配置默认推导为 `gemini-generate-content`，也可以显式保存 `gemini-generate-content` 或选择 `ai-sdk-adapter-fallback` 作为兼容逃生路线。

Anthropic provider catalog 当前内置默认 base URL `https://api.anthropic.com/v1`，并允许保存 Anthropic-compatible endpoint 的自定义 base URL；该值仍是 app-scoped 非敏感设置，不进入套组导出。控制台 AI 设置表单切换到 Anthropic provider 时会用 catalog 默认值填充测试模型、base URL 和请求格式。

Gemini provider catalog 当前使用官方 GenerateContent 默认 endpoint，由 Tauri native command 内部默认到 `https://generativelanguage.googleapis.com/v1beta` 并在诊断中只返回 origin。控制台 AI 设置表单默认展示 `gemini-generate-content`，保留 `ai-sdk-adapter-fallback` 作为显式兼容路线；Gemini API key 通过当前连接 credential ref、本机旧 `gemini` provider key fallback 或 `GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY` 环境变量提供。

### Credential-scoped Secrets

API key、access token、refresh token 和私有代理认证只属于 z-pet 的 credential store。

当前桌面端默认使用用户目录下的本机凭据文件 `~/.zpet/credentials.json` 保存这些 secret，长期入口是 `src/ai/ai-tauri-credential-persistence.ts` 和 `src-tauri/src/commands/ai.rs` 中的 local credentials command。该文件不会触发系统 keychain 授权，但包含敏感明文，必须使用私有目录/文件权限保护。Chat UI、Pet Runtime、套组导入导出、日志和普通 preferences 都不能读取明文 key。新保存的 API key 绑定连接级 credential ref；旧 provider id key 会继续作为迁移 fallback，避免已有用户立刻断连。

## 用户配置体验

控制台 AI 设置页是统一的用户配置入口，以「模型 / 连接 / 高级」同级导航区分模型使用、连接维护和会话偏好，默认打开模型总览。搜索、服务商与连接筛选、当前模型编辑目标和测试中目标只属于控制台 UI 状态，不改变 app-scoped 配置 schema。

第一阶段至少包含：

1. 连接名称：用户可自定义每条连接的显示名，用于配置列表、总览和当前连接摘要。
2. 服务选择：新建连接先从 service preset catalog 中选择用户可理解的服务商，再进入连接表单；编辑已有连接直接进入连接表单。底层 provider preset、默认 endpoint 和默认请求格式由该服务预设填充。服务商选择首屏只呈现推荐短列表（OpenAI、Anthropic、Google Gemini、DeepSeek、智谱 GLM BigModel 通用、Ollama），完整目录通过搜索或“更多服务”进入；搜索索引覆盖服务名、服务说明、推荐 / 默认模型、认证方式与本地 / 云端 / 自定义标签，不包含 provider / preset id（ZP-2026-0091）。高级用户仍可选择“自定义 OpenAI-compatible endpoint”。
3. Model 选择与管理：一级模型总览只汇总已保存连接的启用模型，每行身份为 `{ configurationId, modelId }`；同名模型在不同连接 / 账号下是独立对象。服务商分组优先采用显式 `servicePresetId`，缺失时使用已保存 provider / service 信息；自定义 OpenAI-compatible 连接独立分组，不根据 endpoint 猜测服务商。搜索覆盖模型名称、Model ID、连接名称和服务商，服务商与连接筛选可组合。连接页“管理模型”进入该连接的总览，并清除冲突的搜索和服务商筛选；普通导航保留筛选。
   总览逐模型提供聊天、测试、编辑和移除。添加模型先指定所属连接，窗口只呈现本次新增草稿，合并推荐、远端发现与手动 Model ID 候选；已保存模型不作为待新增项重复展示。单模型编辑只修改目标的显示名和高级模型级 `apiFormat`，保留来源、能力、远端 metadata 与其他模型。模型保存基于最新连接合并，保留连接身份、地址、认证策略、`credentialRef` 和其他设置；取消不保存，失败保留窗口与草稿，关闭后焦点返回实际发起操作的可见入口。移除至少保留一个启用模型；若移除的是连接测试模型，以剩余模型更新该字段，失效的默认 / 最近使用 / 标题模型引用清空，已有会话保留原引用并提示重选。
   新建 / 编辑连接主路径仍只展示一个“测试模型”选择器，候选来源合并当前连接模型、远端发现模型、服务商推荐模型和手动模型；打开选择器或点击刷新时，可以按当前草稿 provider/baseURL/apiFormat/credentialRef 触发一次远端发现。当内置服务商模板按兼容模式提供不同推荐时，表单随兼容模式切换更新推荐项，并允许手动添加未知模型 ID。连接列表仍显示模型数量、简短摘要与“管理模型”入口，不在连接卡片上选择聊天默认模型，也不提供互斥的“使用 / 使用中 / 停止使用”状态。
   ZP-2026-0088 起，远端发现结果是候选而不是启用事实：刷新成功只把远端模型写成 `source: "remote"` 的候选 metadata（`enabled: false`），不加入启用列表、不自动选中测试模型；用户逐项勾选或用“启用全部候选（N）”批量启用，模型添加窗口在保存后才启用本次新增项。刷新不删除、不禁用任何已保存模型（手动 / 推荐 / 旧配置均保留），服务端列表消失的模型仍留在连接里。已保存的未启用远端候选保留在连接 metadata 中，重开添加模型窗口或测试模型选择器时无需重新刷新仍可见、可勾选；添加窗口中新发现的候选随草稿保存，取消不落盘。刷新失败按错误类别给出可恢复提示（Key 被拒 / 接口不存在 / 限流 / 超时 / 空列表等），并明确“已保存模型保持不变”。
   连接级 `discovery` 记录（`AiConnectionDiscoveryRecord`）保存最近一次刷新事实：`lastSeenAt` / `lastRefreshAt`、失败 `errorKind` 与 `statusCode`、`modelCount` 和按排序去重模型 ID 计算的 `catalogVersion`（FNV-1a 摘要，仅用于对比目录是否变化）；成功刷新更新全部字段并清除失败原因，失败只追加原因与时间不清成功事实，端点 / 凭据 / 协议变化时草稿记录整体清除。该记录是“上次刷新发生了什么”，不代表服务端当前目录；连接总览以“模型目录”行展示最近刷新、目录版本与上次失败原因。内置推荐目录携带发布版本 `AI_RECOMMENDED_MODEL_CATALOG_REVISION` 并在推荐区声明“未逐一验证，以服务端实际可用为准”。
   模型能力展示显式区分已知与未知：单模型编辑的高级信息对视觉 / 工具 / 上下文输出“未知 | 不支持 | 已知”三态，来源标签（推荐 / 远端 / 手动 / 旧配置）、“未验证”标记与“发现于 <时间>”一并展示；`lastSeenAt` 时间由 `formatAiModelLastSeenLabel` 统一格式化（兼容旧 `unix:<seconds>` 持久化）。远端能力只能作为连接模型 metadata，最终动作能力仍以 `resolveAiModelRoute(...).toolCalls` 或连接诊断为准。
4. API 地址设置：所有 `requiresBaseUrl` 服务（OpenAI-compatible 与 Anthropic）在主表单显示“API 地址”摘要行与“修改 API 地址”入口；内建服务商使用默认地址时保持摘要 + 入口的折叠形态，展开后地址输入预填默认地址并显示随输入更新的“当前生效”摘要，已保存自定义地址的连接直接显示输入（ZP-2026-0087）。地址在保存与测试前经 `validateAiApiBaseURLInput` 校验：不可解析、非 http/https 协议或缺少主机名的地址禁用“测试并保存”并阻断“仅保存”（不落盘）；粘贴 `/chat/completions`、`/responses`、`/messages` 或 `/models` 完整 endpoint 或尾斜杠时，以非阻断说明告知会规整为 API 根地址，保存和 native 请求前完成规整。
5. API key 输入：保存到 z-pet credential store 的当前连接 credential ref，不在表单草稿或普通 store 中持久化。表单展示必须遵循解析后的 credential policy（自定义服务叠加连接级 `authPolicy` 覆盖）：`required` 表示 API key 必填，`optional` 表示可填但允许空值，`none` 表示主表单不展示密钥输入且 native 请求不得发送空 Authorization header。自定义 OpenAI-compatible 服务在主表单提供“认证方式”选择，用于表达无鉴权内网网关、本地兼容服务或带鉴权代理。切换 service preset / provider 时草稿 credentialRef 与已输入 Key 被清理，不会静默复用到新服务；编辑已有连接时切换预设会分离为新建连接，原连接与其已保存 Key 保持不变。
6. 测试连接：主动作是“测试并保存”，用当前 provider/model/baseURL/credentialRef 和当前 service preset 推导出的 credential policy 发起最小请求，并返回脱敏诊断；“仅保存”允许跳过测试。测试按钮禁用态和测试失败结果应映射回 API Key、API 地址、测试模型或高级兼容设置等可修正位置；无需密钥的本地服务不能因为 API key 为空而阻止测试或保存。保存、编辑和测试不切换已有会话的模型，也不把测试成功作为聊天门禁。

连接保存不是跨 store 事务，失败语义在 `src/console/ai-settings-configuration-save-flow.ts` 中收敛：凭据写入失败时提示保存失败，并回滚本次提交的无可用凭据连接，避免留下无 key 的“幽灵连接”；编辑已有连接且旧 key 仍可用的场景不回滚。app-scoped 设置保存通过 Tauri store 的 `flush()` 等待排队写入完成，落盘失败时提示“未能写入本机磁盘”且不展示保存成功，配置仅在当前会话生效。

兼容模式属于高级设置：默认用户只需要理解服务商、凭据和模型；只有配置兼容 endpoint、SDK fallback 或非默认协议时，才需要显式切换 `apiFormat`。实际请求路径和认证方式也不应在新建连接主层常驻展示，它们属于高级兼容设置或连接诊断。

设置页应根据当前解析出的 route 展示结构化动作能力状态，并叠加当前 product runtime policy。基础表情反馈来自文本聊天通用的本地生命周期与 assistant emoji 情绪路由，不属于 provider / model 的 route capability，也不在连接卡片主层作为能力标签展示。native tool-call 路线和 route-capable SDK fallback 路线可以在高级 / 诊断层说明 route 支持结构化动作建议，但如果 `AI_PET_ACTION_TOOL_CALLS_ENABLED` 仍为 `false`，主层不应把它表达成已启用能力；route-level `toolCalls: false` 应表达为当前连接不支持结构化动作建议。普通用户层面应优先理解：只要文本聊天可用，仍可通过聊天生命周期和 emoji 情绪标记产生基础表情反馈，避免把 tool-call route 状态误读成桌宠生命感是否存在。

多条已保存连接可以同时提供聊天候选，不存在全局互斥的连接激活状态。聊天窗口按连接分组展示已保存且启用的模型，搜索覆盖连接名称、模型名称和模型 ID；同一模型 ID 在不同连接中是不同选项。用户选择后将 `{ configurationId, modelId }` 固定到当前会话，并更新最近使用模型。新会话优先采用显式 `defaultChatModel`，为空时采用 `lastUsedModel`；已有会话不随这两个设置变化。首次从空配置保存连接时可初始化最近使用模型；后续保存不会改写它。没有历史显式选择且只有一个候选时可初始化该候选，不能用目录推荐模型补齐运行时配置。

连接卡主动作与更多菜单的“开始聊天”调用 `openPetChatWindow({ configurationId })`，经稳定 `intentId` 的 URL / 定向事件传递显式连接意图（[ZP-2026-0114](../../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md)）。聊天刷新设置后只解析目标连接的启用模型：唯一模型直接选择，多个模型在既有选择器内限定候选。成功创建当前套组的空会话或复用同连接 / 模型的安全空会话，更新 `lastUsedModel`，保留旧历史与选择，不改固定默认或标题优化模型。草稿 / 附件 / 编辑和生成 / preflight / 保存忙碌即时拒绝且可重试；目标失效或持久化失败保持阻断，未测试 / 最近失败不增加门禁，缺 Key 沿用 readiness。普通无意图打开仍恢复当前会话，保存 / 编辑 / 测试连接不抢占会话选择的规则继续有效。此入口修订承接 ZP-2026-0091 的历史实现，不回改其验收结论。

ZP-2026-0116 的模型行调用 `openPetChatWindow({ configurationId, modelId })`，可选 `modelId` 沿 URL、定向事件、bootstrap 与重试保留。显式模型仍启用时直接使用，即使该连接有多个模型也不再要求选模；显式目标失效时阻断，不回退到同连接的其他模型。连接入口未指定 `modelId` 时继续使用上述唯一模型 / 限定选模规则，并复用相同的安全空会话、忙碌保护、就绪检查和持久化失败语义。

新建连接未提供既有 id 时，以 service preset、service name、provider preset、内部 `apiFormat` 和规整后的 API 根路径作为合并边界；UI 层对应展示为服务商、连接名称、兼容模式和 API 地址。`modelId` 不参与连接身份。编辑必须携带既有连接 id，并保留该 id 与 `credentialRef`，改名或修改地址不能使会话引用意外指向另一条连接；唯一例外是编辑态下切换 service preset（ZP-2026-0087）：表单分离为新建连接，原连接与已保存 Key 不被复用或改写。每条连接拥有一个连接级 credential ref，新保存的 key 绑定该 ref，允许同一 provider 下多个 endpoint 或账号保存不同 key。这样 ICU 这类同 endpoint 同 key 的 `gpt-5.4` / `gpt-5.5` 会落到同一张连接卡片，OpenCode Go 这类订阅服务也可以在同一连接下保留 DeepSeek 与 Kimi 模型 ID。

「高级设置 / 会话」提供独立的「新会话默认模型」设置行，空值表达为“最近使用的模型”；这只决定尚未选模的会话如何初始化，不改变当前会话。连接表单中的测试模型、会话当前模型与标题优化模型各有独立用途。

标题优化模型在 AI 设置的「高级设置」标签页中以「会话 / 自动命名」设置行呈现，是轻量 task-model 配置。它引用已保存连接下的某个模型，默认值为空，UI 表达为“关闭 · 使用首条消息”。为空时聊天只使用首条用户消息或图片上下文生成确定性兜底标题，不发起额外 LLM 调用；如果用户希望复用主聊天模型，也必须显式把该模型选为标题优化模型。title task 路由解析必须从被引用连接继承 `credentialRef`、规整后的 `baseURL`、连接级 `apiFormat` 和模型级 `apiFormat` / `upstreamModelId` 覆盖；`titleTaskModel` 自身不能另存 API key、provider raw payload、独立 base URL、完整请求 payload 或 title prompt。被引用连接或模型失效时，聊天静默保留兜底标题。

## 运行时配置就绪边界

`src/ai/ai-settings-store.ts` 的 `resolveAiModelSelection` 按会话的 `{ configurationId, modelId }` 解析聊天配置，并从该连接继承地址、凭据引用和模型 metadata。显式引用的连接被删除、模型被移除或禁用时返回 `undefined`，聊天提示“此会话的模型已不可用，请重新选择”，不得静默改走其他连接或账号。`getActive*` 等旧接口仅作为最近使用选择的兼容入口，不再形成连接激活门禁。`getSnapshot` / `createDefaultAiSettingsSnapshot` 保留为设置表单和旧配置编辑 API 的默认值，不得作为运行时“已配置”的证据；保存表单应使用 `saveConfiguration` 返回的连接刷新自身，不得用该默认快照代替保存结果。

`src/ai/ai-chat-readiness.ts` 统一解析所选连接、启用模型、地址与凭据存在性，输出 `ready / checking / blocked` 和用户可修正的短状态。ZP-2026-0088 起 ready 状态可携带非阻断 `note`：所选模型没有匹配的成功 `connectionTest` 时提示“尚未验证”，上次测试失败时给出错误类别——区分“结构上已配置”与“已验证模型可用”，聊天 composer 以状态行展示但不阻断发送。正式 bootstrap 延迟到请求时创建 responder，失败不回退模拟回复；模拟 responder 只留给直接挂载的测试 / demo 表面。模型选择器汇总所有连接的 `models.filter(enabled)`，每项身份包含连接与模型；切换时一起切换凭据引用和模型元数据。连接是否测通不决定候选可见性或聊天就绪状态。

Native `ai_has_chat_credential` 复用当前聊天的本机连接级凭据 / 旧 provider key fallback 查找，只返回 boolean，读取失败只返回固定错误；不读取其他账号密钥给 UI、不联网测试、不返回 key 或原始异常。当前 native 路径的存在性检查与实际本机凭据解析一致；服务预设 `optional / none` 不要求凭据存在。发送、重试、重新生成和编辑重发共用前置检查，在写入消息与触发 thinking 前阻断已知不可用配置。

App-scoped store 支持订阅跨 WebView 的 state 变化与显式 refresh；聊天在返回窗口和提交前刷新。旧异步凭据检查用 revision 隔离；配置失效时保留草稿与历史。已有 app store 的空配置是用户事实，不再从遗留 localStorage 复活连接；旧 `activeConfigurationId` 迁移为最近使用选择，旧显式未选择状态也须保留。删除连接或模型时清理失效的 app 默认 / 最近使用 / 标题模型引用，已有会话仍保留原引用并提示重选，不能自动复活或替换该选择。

控制台订阅同一设置存储的变化，排队刷新模型总览与连接列表；有效的搜索 / 筛选、滚动、焦点和打开的编辑草稿保留。外部变化使筛选目标失效时回落到有效范围，不能用旧列表覆盖新的连接事实。

### 首启向导状态与离线演示路线（ZP-2026-0086）

`src/ai/ai-first-run-setup.ts` 决定首启配置向导的可见性：本机已有任何连接 → `configured`（永不弹出）；未配置且从未交互 → `offer`（首启 / 首次打开聊天可自动提供）；未配置但选过"稍后设置" → `resume`（不自动弹出，入口可恢复）。四条向导路径（API Key、账号连接、本地模型、稍后设置）的退出与恢复语义由 `AI_FIRST_RUN_SETUP_PATH_SEMANTICS` 统一描述：前三条以已保存连接为持久事实（退出即真实聊天可用、演示让位），"稍后"写推迟记录并保持向导可恢复。推迟记录由 `src/ai/ai-first-run-setup-persistence.ts` 持久化在 `ai-settings.json` app store 的独立 `firstRunSetup` key（浏览器 demo 走显式 browser-local，测试用内存实现）；记录读取失败 fail-open，最多导致向导重新提供一次，不影响任何连接或凭据事实。

无配置用户的离线演示路线由 `src/chat/pet-chat-demo-responder.ts` 与 chat bootstrap 的演示挂载承接：`requestDemoMode`（chat 窗口 `?demo=1` 或 quick-input 演示入口）只在"持久化 ready 且零启用模型"时生效，已配置用户与存储 degraded 场景不进入演示。演示实例以 `respond` 直注确定性本地 responder（FNV-1a 哈希选回复，情绪/动作建议 source 为 `local-rule`），每条回复自带"【演示回复】"披露，runtime status 为 `demo`（"演示模式"），不接 conversationStore / attachmentStorage / titleGenerator，演示历史只存在于窗口内存。演示实例订阅 settings store，出现启用模型即自动重建真实实例并经 `getDraftText` / `initialDraftText` 保留输入草稿；该草稿保留机制同样用于 ZP-2026-0084 的晚到恢复重建。向导入口透传：`openPetConsoleWindow({ section: 'ai', aiSetup: 'first-run' })` 写入 URL 与 `PET_CONSOLE_NAVIGATE_EVENT` payload，由控制台 AI 面板消费。

## 连接测试

连接测试是 z-pet AI 配置的核心能力，应独立于实际聊天。

每条连接独立保存最近一次 `connectionTest`：`modelId`、`testedAt`、`ok` 和可选 `errorKind`。卡片展示未测试、测试通过或测试失败等短状态、所测模型与时间；它是对某个模型的一次历史记录，不代表该连接全部模型永久可用。每次保存连接都会递增 `testRevision` 并清除旧记录，覆盖地址、模型、兼容模式和凭据替换等变更；测试完成后通过 `recordConnectionTest(configurationId, result, expectedRevision)` 写入，版本不符、连接已删除或所测模型已不可用时丢弃结果，避免异步旧测试覆盖新配置。测试失败不自动禁用连接或模型。

模型总览只在 `connectionTest.modelId` 匹配时给该行展示成功或失败，其余行保持未测试；测试中目标以 `{ configurationId, modelId }` 标识。逐模型测试从当前连接生成内存快照，只在快照里替换测试目标，完整保留认证策略、凭据引用、连接与模型级兼容设置。测试不保存或改写连接的 `modelId`、默认模型、最近使用模型、标题模型或会话选择；完成后只按原 `testRevision` 接受诊断记录，目标删除、禁用、版本变化或返回模型不匹配时丢弃旧结果。该表面仍复用每连接一条最近测试记录，不新增批量测试或逐模型持久历史。

ZP-2026-0089 起连接测试语义由 `src/ai/ai-connection-test-semantics.ts` 的三组契约统一表达，设置表面不得各自拼装：

- **probe 风险披露**（`describeAiConnectionTestRisk`）：当前所有路线的连接测试都是最小生成 probe（固定一句话 prompt）；披露契约与 `AI_CONNECTION_TEST_MAX_PROBE_OUTPUT_TOKENS` 要求请求级 16 token 预算。SDK fallback 使用 `maxOutputTokens`；native Responses 使用 `max_output_tokens: 16`（[ZP-2026-0113](../../tasks/done/ZP-2026-0113-native-responses-connection-probe-contract.md)），chat-completions / Messages / GenerateContent 使用各协议预算。Responses 预算包含可见输出与 reasoning，不保证 16 个可见 token，也不是服务商实际账单的绝对上限；模型候选重试每次都保留预算，不因服务不支持预算而移除它。`/models` 只用于模型发现，不能证明所选模型可生成，因此不作为连接测试终态证据；未来免生成 probe 以 `AiConnectionTestProbeKind` 扩展。设置表面必须在触发前展示披露文案：连接表单页脚常驻披露行（`data-ai-connection-test-risk`）、连接卡片与模型行测试按钮 tooltip，触发时 toast 重复披露“真实请求 / 可能消耗额度 / 计入限流”。
- **连接验证状态**（`resolveAiConnectionVerification`）：五态互斥契约——`saved`（必填 Key 未保存且无测试记录）/ `unverified` / `verified` / `recent-failure` / `credential-unreadable`，优先级为凭据不可读 > 最近测试失败 > 已验证 > 缺 Key 已保存 > 未验证。测试是历史事实，凭据缺失不掩盖它（可用性由凭据行与 readiness 表达）；同步凭据检查只有 configured/missing，异步读取失败（凭据不可读）由聊天 readiness 的 blocked+可重试表达。连接卡片测试状态行消费该契约输出标签。
- **失败修复方向**（`resolveAiConnectionFailureRecovery`）：每条失败诊断映射到一个主要修复方向（`api-key` / `base-url` / `model` / `permission` / `api-format` / `network`）与次要方向、脱敏指引文案；403 的 `invalid-credential` 归账号权限，401 归 Key 本身，限流归账号额度侧。连接测试 toast 建议、诊断详情与复制摘要都从该契约取文案与“修复方向”行，控制台不得再各自维护一套错误文案。

测试请求要求：

- 通过 AI Gateway 或 Tauri native command 发起，不能从 UI 直接拼 provider 请求。
- 使用当前 provider settings、当前连接 credential ref 和 credential store。
- 使用当前 service preset 推导出的 credential policy 判断是否必须提供密钥；无需密钥的本地兼容服务可以跳过 credential lookup 并继续执行 native 诊断。
- 请求 payload 尽量小，避免消耗大量 token。
- 测试成功需取得有效生成证据，不能仅证明请求受理。SDK fallback 消费流到结束，首块后立即失败不会报成功（ZP-2026-0089）；native chat-completions 有界读取正文并检查非空文本。原生 Responses（ZP-2026-0113）固定非流式，复用 `response_budget` 的 4 MiB 字节上限读完并解析 JSON，要求无生成错误且有非空 assistant 文本：接受 `completed`，或 `incomplete_details.reason == "max_output_tokens"` 的 `incomplete`；兼容顶层 `output_text` 也必须满足终态条件。非终态、未知 / 缺失 status、content_filter、空文本、reasoning-only、refusal-only、坏 JSON、超限、提前 EOF 均失败，不因 2xx 或部分文本记录为已验证。本切片仅证明最小文本生成；16 token 全用在 reasoning 导致失败不表示模型永久不可聊天。Messages / GenerateContent 仍仅按 HTTP 2xx 判成功，不能据此宣称已验证生成终态。
- SDK 排空由 `AI_CONNECTION_TEST_SDK_PROBE_TIMEOUT_MS`（30s）兜底；native 每个候选 HTTP 请求（含 Responses body 读取）由 Rust `AI_CONNECTION_TEST_TIMEOUT`（10s）约束，候选重试没有共享的 10s 总时限。Responses headers 后挂起归 `request-timeout`，成功正文超限 / 无有效生成证据归已有 `provider-unavailable`；保留 HTTP status 与非 2xx 既有分类，不返回 provider 原始正文或凭据。
- 返回统一 `AiConnectionDiagnostic`，而不是 provider 原始响应。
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
2. AI Gateway 用当前会话的连接与模型引用解析 z-pet app-scoped provider settings，继承对应连接与模型 metadata；无效显式引用阻断请求并提示重选。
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
| [ZP-2026-0093](../../tasks/verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) | AI 模型配置发行 E2E 硬门禁（loopback provider fixture、Tauri 临时 profile、脱敏验收报告） | 本地实现已完成并全量通过（macOS）：`npm run ops:ai-release-e2e` 以 loopback fixture 驱动 fresh / configure / restart / cross-window / backup / cleanup 六动作，任何 P0 检查失败即非零退出；发行要求固化在 [release checklist](../../ops/release-checklist.md)。真实 Provider 补充验收与 Windows / Linux 平台仍未覆盖，任务在 verifying 等待人工验收 |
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
- `src/ai/ai-first-run-setup.ts`：首启向导可见性决策（offer / resume / configured）、四路径退出与恢复语义、推迟记录模型（ZP-2026-0086）
- `src/ai/ai-first-run-setup-persistence.ts`：向导推迟记录的持久化（`ai-settings.json` 独立 key、显式 browser-local、内存实现与 fail-open 解析）
- `src/chat/pet-chat-demo-responder.ts`：无配置用户的离线演示 responder（确定性回复 + local-rule 动作建议 + 演示披露）
- `src/chat/pet-chat-bootstrap.ts`：演示模式挂载与配置完成自动恢复（草稿保留）；`src/bootstrap/quick-input-view.ts`：首启决策驱动的向导 / 演示入口
- `src/ai/ai-persistence-bootstrap.ts`：AI 配置持久化统一 bootstrap（ZP-2026-0084）——settings 与 credential store 的 `ready` / `degraded`（`timeout` / `load-failed`）状态机、晚到结果恢复、`retry()`、窗口级共享实例 `getDefaultAiPersistenceBootstrap()` 和显式 browser-local 通道；控制台 / 聊天 / 快速输入 / 故事 / 默认 responder 兜底都从这里解析，生产路径不回退 WebView localStorage 或内存实现
- `src/console/ai-settings-configuration-save-flow.ts`：连接保存 / 测试并保存流程，含 API 地址硬校验拦截、凭据失败回滚与落盘失败提示
- `src/console/ai-settings-render-utils.ts`：连接表单的地址可见性、生效地址解析、保存/测试前 URL 校验与预设辅助（ZP-2026-0087）
- `src/ai/ai-connection-diagnostic.ts`：连接测试的统一脱敏诊断契约
- `src/ai/ai-connection-test-semantics.ts`：连接测试语义契约——probe 风险披露、五态连接验证状态与失败修复方向映射（ZP-2026-0089）
- `src/ai/ai-model-discovery.ts`：远端模型发现的统一脱敏结果契约；`computeAiModelCatalogVersion` / `createAiConnectionDiscoveryRecordFromResult` 派生连接级目录版本与刷新记录（ZP-2026-0088）
- `src/ai/ai-tauri-model-discovery-runner.ts`：连接级远端模型发现 runner
- `src/console/ai-settings-model-discovery-controller.ts`：发现候选化控制器——刷新结果落为未启用候选、写入连接级 discovery 记录、端点变化清除记录（ZP-2026-0088）
- `src/ai/ai-credential-store.ts`：credential store 抽象
- `src/ai/ai-tauri-credential-persistence.ts`：Tauri local file credential persistence 与 legacy keychain persistence
- `src/ai/ai-tauri-connection-test-runner.ts`：OpenAI-compatible native 连接测试 runner
- `src/ai/ai-gateway.ts`：聊天事件与错误分类
- `src/ai/ai-gateway-service.ts`：settings / credential / provider / connection diagnostics 的装配入口
- `src/ai/ai-tauri-text-chat-runner.ts`：OpenAI-compatible native runner
- `src-tauri/src/commands/ai.rs`：Tauri native command、provider HTTP 请求、连接测试诊断和远端模型发现
- `src/console/app.ts`：控制台 AI 设置入口
- `src/console/ai-settings.ts`：设置页和连接诊断中的动作能力提示
- `src/console/ai-settings-state.ts`：模型 / 连接 / 高级导航、搜索筛选、编辑目标和测试中目标的窗口级状态
- `src/console/ai-settings-model-overview.ts`：已启用模型聚合、显式服务归属、组合筛选和模型行状态
- `src/console/ai-settings-model-overview-interactions.ts`：模型总览导航、筛选、指定模型聊天与重绘焦点 / 滚动保留
- `src/console/ai-settings-panel.ts`、`src/console/ai-settings-form-dialog.ts`：连接维护、模型添加 / 单模型编辑、定向移除和二级窗口焦点恢复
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
