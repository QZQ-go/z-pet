# AI 服务预设与 OpenCode Go 改造路线

> 类型：development task plan
> 创建日期：2026-05-20
> 状态：done
> 触发背景：OpenCode Go 配置体验暴露出 provider、服务品牌、请求格式、模型发现和模型级协议混在一起的问题

## 背景

当前 AI 设置已经把 `apiFormat` 提升为一等概念，也已经把一条连接下的多个模型作为管理对象。但 OpenCode Go 这类订阅型聚合服务暴露出一个新的边界问题：

- 前端 provider catalog 只暴露 `openai-compatible`，但 Rust native command 中仍残留 `opencode-go` 相关 provider 逻辑。
- 用户从 OpenCode Go 文档复制的地址常常是完整 endpoint，例如 `/chat/completions` 或 `/messages`，而设置页的 `baseURL` 实际语义是 API 根路径。
- 模型发现当前主要假设 OpenAI-compatible 连接通过 `{baseURL}/models` 拉取模型，但没有把“模型发现策略”显式建模。
- 同一个 OpenCode Go 服务下，不同模型可能走不同协议。例如大多数模型走 OpenAI chat completions，但 MiniMax 系列可能需要 Anthropic Messages 风格入口。
- 当前 `apiFormat` 在连接级保存，默认假设同一条连接中的所有模型走同一个请求格式，这对聚合服务不够准确。

这份文档指导本次开发拆分。2026-05-21 已完成波次 1，并同步回填 `docs/architecture/ai/ai-provider-integration.done.md`、`docs/architecture/ai/ai-provider-configuration.done.md` 和 `docs/product/AI桌宠聊天产品说明.md`。2026-05-21 继续完成波次 2，模型发现策略已从服务预设传入前端 runner 与 Tauri 命令。2026-05-21 已完成波次 3，模型级 `apiFormat` 覆盖进入 route resolver、设置页模型管理、聊天 runner、连接测试与 Tauri native command。2026-05-21 已完成波次 4，设置页文案、规整后 API 根路径展示、连接诊断 endpoint path 与 OpenCode Go 提示完成收口。2026-05-23 完成收尾：本文从 `docs/development/README.md` 当前任务移入已完成任务，长期边界已回填到架构与产品文档；Rust 侧 `opencode-go` 仅作为旧配置 alias / credential fallback 保留，不再作为新 provider 概念推进。

## 目标

- 把 provider 协议、服务预设、用户连接和模型运行路线拆清楚。
- 让 OpenCode Go 作为用户可理解的服务预设出现，而不是混入底层 provider 协议。
- 保留高级用户的 OpenAI-compatible 自定义 endpoint 能力。
- 让模型发现策略独立于聊天请求格式。
- 为同一连接内不同模型使用不同 `apiFormat` 留出结构。
- 兼容已有 `openai-compatible + https://opencode.ai/zen/go/v1` 配置，不让用户升级后断连。

## 非目标

- 不把 z-pet 变成 New API / one-api 那样的通用网关后台。
- 不把 OpenCode 本机配置文件、auth store 或 session 状态作为 z-pet 运行时依赖。
- 不在第一波支持所有 OpenCode Go 模型的特殊能力、价格、限额或上下文 metadata。
- 不让桌宠套组导出 provider setting、API key、credential ref 或私有 endpoint。
- 不为了 OpenCode Go 重新引入 provider 原始响应对 UI / runtime 的泄漏。

## 目标概念

### Api Format

`apiFormat` 只表达请求协议和 payload 方言，例如：

```ts
type AiApiFormat =
  | "openai-responses"
  | "openai-chat-completions"
  | "anthropic-messages"
  | "gemini-generate-content"
  | "ai-sdk-adapter-fallback"
```

它不应该表达 OpenCode Go、WeCode、OpenRouter 这类服务品牌。

### Provider Preset

`providerPreset` 仍表示底层协议族或官方 provider，例如：

```ts
type ProviderPreset =
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "openai-compatible"
```

当前代码中的 `providerId` 可以先继续承担这个角色，避免一次性迁移过大。

### Service Preset

新增 `servicePreset`，表达用户实际选择的服务模板：

```ts
type AiServicePresetId =
  | "custom-openai-compatible"
  | "opencode-go"
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
```

服务预设可以提供：

- 展示名
- 默认 provider preset
- 默认 base URL
- 默认 `apiFormat`
- 支持的 `apiFormat`
- 推荐模型
- 模型发现策略
- URL 输入提示和文档链接

OpenCode Go 应首先作为 `servicePreset: "opencode-go"`，而不是 `providerId: "opencode-go"`。

### AI Connection

AI connection 是本机用户保存的连接。建议长期结构：

```ts
type AiConnection = {
  id: string
  displayName: string
  servicePresetId?: AiServicePresetId
  providerId: AiTextStreamProviderId
  baseURL?: string
  defaultApiFormat?: AiApiFormat
  credentialRef: string
  defaultModelId: string
  models: AiConnectionModel[]
  modelDiscovery?: AiModelDiscoveryConfig
}
```

旧 `AiSettingsConfiguration` 可以渐进演进，不要求第一步重命名所有类型。

### Model Route

模型运行路线应从“连接级默认 + 模型级覆盖”解析：

```ts
type AiConnectionModel = {
  id: string
  displayName?: string
  enabled: boolean
  source: "recommended" | "remote" | "manual" | "legacy"
  apiFormat?: AiApiFormat
  upstreamModelId?: string
  modelAlias?: string
}
```

`resolveAiModelRoute` 的输入最终应包含当前 connection 和 selected model metadata，而不是只看 `providerId + modelId + apiFormat`。

### Model Discovery Strategy

模型发现应显式建模，不再隐含在 provider 或 apiFormat 里：

```ts
type AiModelDiscoveryConfig =
  | { type: "openai-models"; path?: "/models" }
  | { type: "openrouter-models" }
  | { type: "none"; reason?: string }
```

OpenCode Go 的第一阶段策略可以是：

```ts
{
  type: "openai-models",
  path: "/models"
}
```

输入允许用户粘贴完整 endpoint，但保存和诊断时应展示规整后的 API 根路径与实际请求路径。

## 波次 0：文档与边界冻结

状态：done（2026-05-20）。

目标：

- 明确本次重构不是“新增一个 provider id”，而是补上服务预设层。
- 记录 OpenCode Go 不应成为套组数据、OpenCode 本机配置或 Rust-only provider 特例。
- 为后续 PR 拆分提供验收标准。

验收：

- 本文档加入 `docs/development/README.md` 当前任务列表。
- 后续实现前优先参考本文档，而不是历史 superpowers 计划。

## 波次 1：服务预设层与 OpenCode Go 预设

状态：done（2026-05-21）。

落地记录：

- 新增 `src/ai/ai-service-preset-catalog.ts`，OpenCode Go 作为 `servicePresetId: "opencode-go"` 映射到 `providerId: "openai-compatible"`。
- 设置页主选择改为服务预设；OpenCode Go 自动填充 `https://opencode.ai/zen/go/v1`、`openai-chat-completions` 和推荐模型。
- `AiSettingsSnapshot` / `AiSettingsConfiguration` 增加可选 `servicePresetId`；旧 `openai-compatible + https://opencode.ai/zen/go/v1` 和旧 `providerId: "opencode-go"` 会迁移为 OpenCode Go service preset。
- Rust native command 将 `opencode-go` 仅作为 legacy 输入 alias，运行时请求仍走 `openai-compatible + baseURL + apiFormat`。
- OpenAI-compatible base URL 会剥离 `/chat/completions`、`/responses`、`/messages`、`/models` 等完整 endpoint 后缀。

目标：

- 在设置页新增 OpenCode Go 作为服务预设。
- 自动填充 OpenCode Go 默认值，降低用户配置成本。
- 收掉“Rust 认识 opencode-go，前端不暴露”的不一致。

建议改动：

- 新增 `src/ai/ai-service-preset-catalog.ts`，或在现有 provider catalog 内先加入 `servicePresets` 字段。
- OpenCode Go 预设默认：
  - `providerId: "openai-compatible"`
  - `baseURL: "https://opencode.ai/zen/go/v1"`
  - `apiFormat: "openai-chat-completions"`
  - `modelDiscovery: { type: "openai-models" }`
- 设置 UI 的 provider 选择改为面向用户的“服务”选择，高级入口保留“自定义 OpenAI-compatible endpoint”。
- 保存配置时记录 `servicePresetId`，但聊天运行时继续消费 provider / baseURL / apiFormat / modelId 的稳定字段。
- Rust 中 `opencode-go` provider 特例应删除或变成仅用于 legacy migration 的兼容输入。

迁移：

- 如果旧配置满足 `providerId === "openai-compatible"` 且 base URL origin/path 匹配 `https://opencode.ai/zen/go/v1`，可在读取时推断 `servicePresetId: "opencode-go"`。
- 不改变旧配置的 credential ref。
- 不强制重写用户的服务名；只在新建时默认显示 OpenCode Go。

验收：

- 新建 OpenCode Go 连接不需要手动选择 chat completions。
- 模型刷新请求实际访问 `/zen/go/v1/models`。
- 连接测试请求实际访问 `/zen/go/v1/chat/completions`。
- 自定义 OpenAI-compatible endpoint 仍可手动填写任意 base URL 和模型。
- 旧 OpenCode Go 兼容配置仍可聊天和刷新模型。

建议验证：

- `npx vitest run src/ai/ai-provider-registry.test.ts src/ai/ai-settings-store.test.ts src/console/ai-settings-panel.test.ts`
- `cargo test --lib`
- `npm run build`

已验证：

- `npx vitest run src/ai/ai-settings-store.test.ts src/ai/ai-provider-registry.test.ts src/console/ai-settings-wiring.test.ts src/console/ai-settings-panel.test.ts`
- `cargo test --lib`

## 波次 2：模型发现策略显式化

状态：done（2026-05-21）。

落地记录：

- `AiModelDiscoveryConfig` 提升到 `src/ai/ai-model-discovery.ts`，`AiModelDiscoveryRequest` / `AiModelDiscoveryResult` 增加 `modelDiscovery` 与 `endpointPath`。
- 设置页刷新模型时从 service preset 补全发现策略；OpenCode Go / OpenAI-compatible 显式传 `{ type: "openai-models" }`，OpenRouter 显式传 `{ type: "openrouter-models" }`，Anthropic / Gemini 显示手动管理空态。
- Tauri `ai_discover_models` 接收 `modelDiscovery`，根据策略拼接模型列表路径，并返回脱敏摘要如 `GET /models`；`none` 策略会在读取凭据前返回 `unsupported-capability`。
- discovery path 只接受相对 path，拒绝完整 URL、控制字符、query 和 hash，避免把私有 endpoint 或 key 泄漏回 UI。
- 远端刷新失败继续只更新刷新结果，不删除手动模型或已保存模型。

目标：

- 把模型发现从“OpenAI-compatible 默认拼 `/models`”提升成连接策略。
- 让 UI 能解释模型刷新失败时到底请求了哪个 endpoint。
- 为不支持模型发现的 provider 给出明确空态，而不是伪装成失败。

建议改动：

- 在 service preset 或 connection 中加入 `modelDiscovery` 配置。
- `AiModelDiscoveryRequest` 增加 `strategy` 或由 native command 通过 service preset 解析策略。
- 诊断结果增加 endpoint path 摘要，例如 `GET /models`。
- UI 文案区分：
  - 暂不支持刷新模型
  - 缺少凭据
  - provider 返回失败
  - 网络不可用
- 继续禁止返回 provider 原始 response body。

验收：

- OpenCode Go / OpenAI-compatible / OpenRouter 的发现策略可被测试固定。
- 不支持 discovery 的 provider 点击刷新时不应误导用户为 key 错误。
- 远端刷新失败不删除手动模型或已保存模型。

已验证：

- `npx vitest run src/ai/ai-tauri-model-discovery-runner.test.ts src/ai/ai-settings-store.test.ts src/console/ai-settings-panel.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml model_discovery`
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`
- `npm run build`

## 波次 3：模型级 apiFormat 覆盖

状态：done（2026-05-21）。

落地记录：

- `AiConnectionModel` 增加可选 `apiFormat`，保存于连接模型 metadata；连接级 `apiFormat` 仍是默认值，模型未配置时继承连接默认。
- `resolveAiModelRoute` 支持 `{ providerId, modelId, apiFormat, model }` 输入；模型级 `apiFormat` 优先于连接级默认，`upstreamModelId` 可作为实际请求模型 ID。
- 设置页模型管理列表新增单模型请求格式选择，默认“继承连接默认”；OpenAI-compatible 模型可手动覆盖为 `anthropic-messages`，用于 OpenCode Go MiniMax 等 `/messages` 路线。
- 聊天 runner、连接测试 runner 和控制台诊断会把当前默认模型 metadata 传入 route resolver，动作能力、endpoint kind 与实际 Tauri command 参数都以最终 route 为准。
- Tauri native command 放行 `openai-compatible + anthropic-messages`，使用当前 base URL 的 `/messages` endpoint；旧 `opencode-go` provider key 会作为 legacy credential fallback，避免老配置升级后断连。
- TS 侧补充 discovery path 安全格式化，native 拒绝 unsafe path 时不再把 query、完整 URL 或潜在 secret 回显到 UI。

目标：

- 支持同一条连接内不同模型走不同请求格式。
- 为 OpenCode Go 的 MiniMax `/messages` 路线和其他混合协议模型留出结构。

建议改动：

- `AiConnectionModel` 增加可选 `apiFormat`。
- 模型管理 UI 支持高级编辑单个模型的请求格式；默认继承连接级格式。
- `resolveAiModelRoute` 改为接收 connection defaults 和 selected model metadata。
- 连接测试应测试当前默认模型的最终 route，也允许在模型管理表面测试单个模型。
- 模型发现结果如果能提供协议提示，可作为 metadata 保存；不能提供时继续继承连接默认格式。

验收：

- 同一 OpenCode Go 连接内，`deepseek-v4-flash` 可走 `openai-chat-completions`，`minimax-m2.7` 可手动标记走 `anthropic-messages`。
- 默认模型切换后，聊天使用新模型自己的最终 route。
- route-level AI 动作能力提示仍以最终 route 为准，而不是 provider 或连接默认值。

风险：

- 这是本路线中最大的一步，可能影响 settings schema、route resolver、connection test、chat runner 和模型管理 UI。
- 不建议和波次 1 合并。

已验证：

- `npx vitest run src/ai/ai-model-routing.test.ts src/ai/ai-settings-store.test.ts src/ai/ai-tauri-text-chat-runner.test.ts src/ai/ai-tauri-connection-test-runner.test.ts src/ai/ai-tauri-model-discovery-runner.test.ts src/console/ai-settings-panel.test.ts src/console/ai-settings-wiring.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml --lib`
- `npm run build`

## 波次 4：UI 文案与诊断收口

状态：done（2026-05-21）。

落地记录：

- 设置页将用户可见 `Base URL` / `API 地址` 收口为“API 根路径”，并提示可粘贴完整 endpoint，保存时会规整为 API 根路径。
- 连接诊断与当前连接摘要展示实际请求路径摘要，例如 `POST /responses`、`POST /chat/completions`、`POST /messages` 和 `POST /models/{model}:generateContent`；模型发现继续展示 `GET /models`。
- 脱敏 URL 展示保留 origin + path，并剥离 query / hash 与完整 endpoint 后缀，避免把 secret 或错误 endpoint 心智回显到 UI。
- OpenCode Go service preset 增加文档链接与提示：常规模型走 `chat/completions`，个别模型可在模型级请求格式中覆盖为 `messages`。
- SDK connection test runner 补齐 `apiFormat` 与模型 metadata 传参，确保探测请求与诊断 route 使用同一套最终路线。

目标：

- 让用户理解“服务 / 请求格式 / API 根路径 / 模型”之间的关系。
- 减少复制文档 endpoint 时的失败率。

建议改动：

- `Base URL` 文案改成“API 根路径”，但允许粘贴完整 endpoint。
- 保存或诊断时展示规整后的 URL，例如 `https://opencode.ai/zen/go/v1`。
- 诊断详情展示实际 endpoint kind：
  - `GET /models`
  - `POST /chat/completions`
  - `POST /messages`
  - `POST /responses`
- OpenCode Go 预设旁放文档链接和简短提示：常规模型走 chat completions；个别模型可能需要 messages 格式。

验收：

- 用户粘贴 `https://opencode.ai/zen/go/v1/chat/completions` 后，保存结果仍规整为 `https://opencode.ai/zen/go/v1`。
- 刷新模型失败时，用户能看到失败发生在模型列表请求，而不是聊天请求。
- 设置页不再出现“OpenAI-compatible endpoint”与“OpenCode Go”混成同一个不可解释概念的状态。

已验证：

- `npx vitest run src/ai/ai-sdk-connection-test-runner.test.ts src/ai/ai-tauri-connection-test-runner.test.ts src/ai/ai-tauri-model-discovery-runner.test.ts src/console/ai-settings-panel.test.ts`
- 2026-05-23 收尾验证：`npm run build`
- 2026-05-23 收尾验证：`cargo test --manifest-path src-tauri/Cargo.toml --lib`

## 长期回填

波次稳定落地后需要同步：

- `docs/architecture/ai/ai-provider-integration.done.md`：更新 provider / service preset / apiFormat / model route 分层。
- `docs/architecture/ai/ai-provider-configuration.done.md`：更新 AI connection、service preset、model discovery strategy 和模型级 route 的配置归属。
- `docs/product/AI桌宠聊天产品说明.md`：更新用户如何配置 OpenCode Go、如何刷新模型、如何理解请求格式。
- 如果 Rust 中移除 `opencode-go` provider id 特例，还应补充 migration 说明和测试记录。

## 开发顺序建议

建议先做波次 1，再做波次 2。波次 3 单独排期。

原因：

- 波次 1 能解决大多数 OpenCode Go 用户配置问题。
- 波次 2 能让模型刷新失败更可诊断。
- 波次 3 会触碰模型管理和聊天 route 的核心链路，适合在服务预设稳定后再做。
