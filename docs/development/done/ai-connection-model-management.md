# AI 连接与模型管理改进路线

> 类型：development task plan
> 创建日期：2026-05-18
> 状态：done through wave 4; follow-up risks only
> 参考项目：New API、BitFun

## 背景

`z-pet` 当前 AI 设置页已经从早期的单 provider / 单模型配置，演进到“同一条连接可以保存多个模型”的方向。`AiSettingsConfiguration` 已有 `modelIds`，连接身份也已经不再包含 `modelId`，这说明数据层已经开始从“一个模型一条完整配置”转向“一条连接管理多个模型”。

但当前体验仍然不优雅：

- 用户主要通过 textarea 手动输入模型 ID，容易拼错、选错或不知道该填什么。
- “管理模型”仍打开完整连接表单，用户只想加模型时会重新面对 provider、key、base URL 和请求格式。
- 凭据仍按 `providerId` 保存，同一个 provider 下多个 endpoint、账号或 OpenAI-compatible 服务会互相覆盖 key。
- 模型列表只是字符串数组，无法表达来源、能力、上下文窗口、最大输出、是否支持 AI 动作等信息。
- 连接卡片内切换模型会立即改变默认运行配置，用户不容易区分“查看/管理模型”和“切换桌宠聊天默认模型”。

这份文档用于把 AI 连接、凭据和模型管理拆成可控波次。它不是长期架构事实来源；某一波次稳定落地后，需要同步更新 `docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-credential-boundary.done.md` 和 `docs/product/AI桌宠聊天产品说明.md`。

## 调研结论

### New API

New API 的“渠道”是上游 AI 服务商连接的配置单元。一条渠道包含类型、名称、API key、base URL、支持模型、模型映射、测试状态、优先级和权重等字段。

它最值得借鉴的是边界：

- 渠道 / 连接是凭据、endpoint 和可用模型能力的承载对象。
- 模型不是每次请求时临时手写，而是先登记为渠道能力。
- `model_mapping` 支持把用户侧模型名映射到上游实际模型名。

不适合照搬的是服务端 API 网关能力，例如分组、配额、计费、权重调度和多租户管理。`z-pet` 是本机桌宠，不应把设置页变成网关后台。

### BitFun

BitFun 值得借鉴的是模型选择体验：provider 模板、预设模型、远端拉取模型、手动输入兜底四层并存。它证明“模型选择不应该主要依赖用户手打”。

但 BitFun 不适合继续借鉴的是配置存储形态：它会把同一供应商下多个模型展开成多条完整 model config，每条都携带 base URL、API key、format 等字段。这对 z-pet 会放大凭据和 endpoint 重复管理问题。

## 目标

- 把 AI 设置页的核心对象从“provider + model 表单”调整为“AI 连接”。
- 一条 AI 连接拥有多个模型，凭据绑定连接或连接引用的 credential，而不是绑定 provider id。
- 模型选择默认走内置推荐、远端发现、已保存模型和手动兜底的组合。
- 运行时继续只消费当前默认连接和当前默认模型，不让 Chat UI、Pet Runtime 或套组导入导出理解 provider 私有细节。
- 保持已有 provider preset / apiFormat / model route 分层，不回退到小众服务商硬编码。

## 非目标

- 不把 New API 的渠道调度、计费、分组、配额和多租户后台搬进 z-pet。
- 不把 BitFun 的“每个模型一条完整配置”复制进 z-pet。
- 不让桌宠套组携带 API key、access token、私有 base URL 或本机凭据引用。
- 不要求第一波就覆盖所有 provider 的远端模型发现。
- 不在设置页提供完整模型价格、倍率、用量统计或团队管理能力。

## 目标概念

### Provider Preset

Provider preset 是应用内置模板，只表达非敏感默认值：

- `providerId`
- 展示名
- 默认 base URL 或是否允许自定义 base URL
- 默认 `apiFormat` 与支持的请求格式
- 内置推荐模型
- 环境变量 fallback 名称
- provider 默认 route 能力提示

Provider preset 不保存用户 key，不表示用户拥有的某个账号或 endpoint。

### AI Connection

AI connection 是用户真正管理的本机连接对象。建议长期结构包含：

```ts
type AiConnection = {
  id: string
  displayName: string
  providerId: AiTextStreamProviderId
  apiFormat?: AiApiFormat
  baseURL?: string
  credentialRef: string
  defaultModelId: string
  models: AiConnectionModel[]
  lastDiagnostic?: AiConnectionDiagnosticSummary
}
```

连接身份应由稳定 `id` 表达，不再把 `providerId + serviceName + apiFormat + baseURL` 同时作为持久 ID 和 UI 分组依据。旧配置迁移时可以继续从这些字段生成初始连接 ID。

### Credential Ref

Credential ref 是本机敏感凭据的引用，不进入桌宠套组，不进入普通聊天历史。建议优先使用连接级 ref：

```ts
type AiCredentialRef = `ai-connection:${string}` | `provider-env:${AiTextStreamProviderId}`
```

应用内保存的 API key 应绑定 `ai-connection:<connectionId>`。环境变量 fallback 可以继续按 provider 读取，但 UI 必须能解释当前凭据来源。

### Connection Model

模型不应长期只保存字符串。建议逐步演进为：

```ts
type AiConnectionModel = {
  id: string
  displayName?: string
  enabled: boolean
  source: "recommended" | "remote" | "manual" | "legacy"
  contextWindowTokens?: number
  maxOutputTokens?: number
  supportsToolCalls?: boolean
  supportsVision?: boolean
  lastSeenAt?: string
}
```

第一波可以继续兼容 `modelIds: string[]`，但 UI 和 store 应为后续 metadata 留出迁移位置。

### Model Discovery

Model discovery 是连接级能力。输入当前连接的 provider、base URL、apiFormat 和 credential ref，输出脱敏的模型列表。它不保存 key，不把 provider 原始响应透传给 UI。

第一阶段优先支持：

- OpenAI 官方 `/models`
- OpenAI-compatible `/models`
- OpenRouter models API

Anthropic 和 Gemini 后续按各自 API 和 SDK 能力单独补齐。

## 波次 0：文档与当前边界固定

状态：done。

目标：

- 固定 New API / BitFun 调研结论和 z-pet 的取舍。
- 明确后续不再把“模型”作为完整 provider config 的复制单位。
- 明确凭据需要从 provider 级迁到连接级。

验收：

- 本文档进入 `docs/development/README.md` 当前任务列表。
- 后续实现前可直接从本文档拆任务，不需要重新判断方向。

完成后回填：

- 暂不回填长期架构文档；等 Wave 1 落地后再同步。

## 波次 1：连接级凭据与兼容迁移

状态：done。

目标：

- 让同一个 provider 下多个连接可以拥有不同 API key。
- 保留旧 `providerId -> key` 凭据的可恢复迁移路径。
- 不改变聊天运行时的外部行为。

建议改动：

- 在 settings store 中引入稳定 connection id / credential ref。
- 扩展 credential store API，使其支持按 credential ref 保存、读取、删除和查询状态。
- 旧数据迁移：如果连接没有 credential ref，则生成 `ai-connection:<connectionId>`；如果旧 provider key 存在，可以在用户保存或迁移时复制到连接级 ref。
- 连接诊断和聊天 runner 通过当前连接的 credential ref 取 key；环境变量 fallback 仍按 provider 生效。
- UI 上把凭据状态表达为“此连接已保存 key / 使用环境变量 / 缺少 key”，而不是只按 provider 显示。

验收：

- 两条 `openai-compatible` 连接可以分别保存不同 key，不互相覆盖。
- 旧的 provider 级 key 不会导致已有用户立刻断连。
- Chat UI、Pet Runtime、套组导入导出仍无法读取明文 key。
- 连接测试诊断不泄漏 key、Authorization header 或包含 key 的 URL。

建议验证：

- `npx vitest run src/ai/ai-credential-store.test.ts src/ai/ai-settings-store.test.ts src/console/ai-settings-panel.test.ts`
- `npm run build`

完成后回填：

- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/product/AI桌宠聊天产品说明.md`

完成记录：

- 已引入连接级 `credentialRef`，新保存的 API key 绑定 `ai-connection:<connectionId>`。
- Credential store、Tauri local credentials file、聊天 runner 和连接诊断均支持 connection credential ref，并兼容旧 provider id key fallback。
- 长期文档已回填到 AI credential boundary、provider configuration 和 AI 聊天产品说明。

## 波次 2：模型管理 UI 从手输改为选择器

状态：done。

目标：

- 让用户默认通过选择来添加模型，而不是手打模型名。
- 把“管理模型”从完整连接表单中拆出，成为专门的模型管理表面。
- 保持手动输入作为高级兜底。

建议改动：

- 连接卡片新增独立“管理模型”弹窗或面板，只展示当前连接的模型管理能力。
- 模型管理表面包含：
  - 内置推荐模型 checkbox / multi-select
  - 已保存模型列表
  - 默认模型选择
  - 手动添加模型 ID 的折叠高级入口
  - 未来远端刷新入口的占位状态
- 新建连接时也使用同一个模型选择器片段，默认勾选 provider 推荐模型中的默认模型。
- 连接卡片上的模型下拉应明确文案，例如“默认模型”，避免用户误以为只是临时预览。

验收：

- 新建 OpenAI / Gemini / Anthropic / OpenRouter 连接时，用户能从推荐模型中选择，不需要手打。
- OpenAI-compatible 仍允许手动输入未知模型 ID。
- 点击“管理模型”不会再显示 API key、provider、base URL 等完整连接字段，除非用户显式进入编辑连接。
- 移除模型时不能把连接变成没有默认模型的坏状态。

建议验证：

- `npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts`
- `npm run build`

完成后回填：

- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/product/AI桌宠聊天产品说明.md`

完成记录：

- 新建连接和管理模型均展示 provider catalog 推荐模型 checkbox，并保留手动添加模型 ID 的高级入口。
- “管理模型”已从完整连接表单中拆出，不再展示 API key、provider、base URL 或请求格式编辑字段。
- 连接卡片模型选择已改为“默认模型”，移除模型时保留至少一个可用默认模型。

## 波次 3：远端模型发现

状态：done。

目标：

- 对支持列模型的 provider，从当前连接拉取远端模型列表。
- 让用户可以刷新模型列表、预览新增模型并选择启用。
- 远端发现失败不破坏已有连接和已保存模型。

建议改动：

- 新增 model discovery runner / Tauri command，输入当前连接参数和 credential ref。
- OpenAI / OpenAI-compatible 先调用 `/models`。
- OpenRouter 使用其 models API，并保留 provider/model 形态的 ID。
- discovery 输出统一 `AiDiscoveredModel[]`，只包含 UI 需要的脱敏字段。
- UI 展示刷新状态、失败原因分类和“上次刷新时间”。
- 保存时把远端模型合并到 connection models，保留用户手动模型。

验收：

- OpenAI-compatible endpoint 支持 `/models` 时，用户能刷新并勾选模型。
- endpoint 不支持 `/models` 时，用户仍可手动添加模型并测试连接。
- 刷新模型不会删除用户手动添加且当前仍启用的模型，除非用户明确移除。
- 远端原始响应、key 和 provider 私有错误体不会进入 UI 或日志。

建议验证：

- `npx vitest run src/ai/ai-model-discovery.test.ts src/console/ai-settings-panel.test.ts`
- `cargo test --manifest-path src-tauri/Cargo.toml commands::ai`
- `npm run build`

完成后回填：

- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/product/AI桌宠聊天产品说明.md`

完成记录：

- 已新增连接级 model discovery runner 与 Tauri `ai_discover_models` command；前端只传 provider、base URL、apiFormat 和 credential ref，不传明文 key。
- OpenAI、OpenAI-compatible 与 OpenRouter 通过 `/models` 拉取远端模型，并统一输出脱敏 `AiDiscoveredModel[]`。
- 模型管理表面已提供“刷新模型”入口、刷新状态、失败类别和远端模型选择；刷新成功会把远端模型合并进当前连接模型列表，保留手动模型。
- 远端发现失败只展示脱敏错误类别，不删除已保存模型，也不暴露 provider 原始响应、Authorization header 或包含 secret 的 URL。

## 波次 4：模型 metadata 与高级映射

状态：done。

目标：

- 让模型列表能够表达能力和配置差异。
- 支持少量高级模型映射能力，解决用户侧模型名和上游实际模型名不一致的问题。

建议改动：

- 将 `modelIds: string[]` 迁移或包裹为 `AiConnectionModel[]`。
- UI 展示模型来源、能力标签和最近发现状态。
- 按 route-level 结果展示 `supportsToolCalls`，避免 provider catalog 和实际 route 混淆。
- 可选新增 `modelAlias` / `upstreamModelId`，作为 New API `model_mapping` 的轻量本机版本。

验收：

- 模型能力标签不会误导用户；最终动作能力仍以 `resolveAiModelRoute(...).toolCalls` 或连接测试诊断为准。
- 旧配置中的 `modelIds` 能无损迁移。
- 手动模型、远端模型和推荐模型可以共存并去重。

完成后回填：

- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`

完成记录：

- 已在 settings store 中引入兼容型 `AiConnectionModel[]`，连接继续保留 `modelIds: string[]` 给运行时和旧调用消费。
- 旧 `modelIds` 和旧 `models` 形态会迁移为启用的 connection models；远端发现 metadata 会保存 `source`、展示名、上下文窗口、最大输出、tool / vision 能力和最近发现时间。
- 模型管理列表已展示来源、route-level AI 动作能力、远端能力标签和最近发现状态；最终动作能力仍以 `resolveAiModelRoute(...).toolCalls` 为用户可见事实来源。
- 已预留 `modelAlias` / `upstreamModelId` 字段作为轻量本机模型映射入口，但当前 UI 仍不暴露复杂映射编辑。

## 风险与注意事项

- 凭据迁移必须谨慎，不能在用户未确认时删除旧 provider 级 key。
- 连接 ID 一旦进入 credential ref，就不应随着用户重命名连接而变化。
- 远端模型发现必须走 AI Gateway / Tauri native boundary，不能让 UI 直接拼 provider 请求和 headers。
- `/models` 返回的模型列表可能很大，UI 需要搜索、过滤或分组，不能把设置页撑爆。
- OpenAI-compatible endpoint 行为差异很大，发现失败必须是可恢复状态。
- 旧文档中关于 provider 级 credential 的描述在 Wave 1 落地后必须及时回填，避免长期事实漂移。

## 相关代码位置

- `src/ai/ai-provider-catalog.ts`
- `src/ai/ai-settings-store.ts`
- `src/ai/ai-credential-store.ts`
- `src/ai/ai-tauri-credential-persistence.ts`
- `src/ai/ai-gateway-service.ts`
- `src/ai/ai-model-routing.ts`
- `src/console/ai-settings.ts`
- `src/console/ai-settings-panel.ts`
- `src/console/ai-settings-state.ts`
- `src-tauri/src/commands/ai.rs`

## 相关长期文档

- `docs/architecture/ai/ai-provider-configuration.done.md`
- `docs/architecture/ai/ai-credential-boundary.done.md`
- `docs/architecture/ai/ai-provider-integration.done.md`
- `docs/product/AI桌宠聊天产品说明.md`
