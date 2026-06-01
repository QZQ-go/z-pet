# AI 服务商预设补全路线

> 类型：development task plan
> 创建日期：2026-06-01
> 状态：active
> 触发背景：AI 设置新建连接当前只有少量服务商模板，主流厂商覆盖不足；服务商配置又高度依赖厂商当前文档，需要先调研再实现
> 前置任务：`docs/development/ai-provider-form-flow-productization.md`、`docs/development/ai-service-preset-and-opencode-go.md`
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

### 1. 官方调研

每个服务商先查官方文档、官方 API reference、官方 SDK 文档或官方仓库示例。优先级如下：

1. 服务商官方 API 文档。
2. 服务商官方 OpenAI-compatible / Chat Completions / Responses / Messages 兼容说明。
3. 服务商官方模型列表或模型选择说明。
4. 官方 SDK / 示例代码。
5. 只有在官方资料缺失时，才使用成熟客户端的公开配置作为辅助参考，并在矩阵中标明它不是主来源。

不得只凭记忆、博客、论坛或其他产品的旧配置直接实现 preset。

调研时至少记录：

- 服务商显示名。
- 服务商类别：官方云模型、聚合服务、本地模型、自定义兼容服务。
- API Key 获取或管理入口。
- 推荐 base URL。
- 是否 OpenAI-compatible。
- 默认请求格式：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini GenerateContent 或 SDK fallback。
- 推荐默认模型。
- 推荐模型列表。
- 是否支持远端模型发现。
- 模型发现 endpoint 或策略。
- 是否需要用户手动填写模型。
- 特殊说明：区域、路径规整、模型命名、认证方式、非标准兼容点等。
- 调研日期和来源链接。

### 2. 更新服务商矩阵

调研完成后，先更新本文的“服务商补全矩阵”。矩阵状态必须先从 `todo` 改为 `researched`，再进入代码实现。

矩阵字段不够时，可以扩展，但不要删除已有字段。状态含义：

- `todo`：已列入候选，尚未调研。
- `researched`：已完成官方调研，具备实现依据。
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

### 4. 补测试

每批至少覆盖：

- 新 preset 出现在服务商选择中。
- 选择 preset 后会写入正确的 `servicePresetId`、`providerId`、默认模型、推荐模型、默认 base URL、默认兼容模式和模型发现策略。
- 内建服务商不在普通主路径强迫用户填写 API 地址；需要地址的服务商会显示地址输入。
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

### Wave 1：高命中国际 / 国内兼容服务

优先补 OpenAI-compatible 成本低、用户命中高的服务：

- DeepSeek
- Qwen / DashScope
- Moonshot / Kimi
- SiliconFlow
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

| 服务商 | 波次 | 类别 | 状态 | 调研日期 | 默认模型 | 推荐模型 | Base URL | 发现策略 | 来源 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DeepSeek | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| Qwen / DashScope | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| Moonshot / Kimi | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| SiliconFlow | Wave 1 | 聚合 / 兼容服务 | todo | - | - | - | - | - | - |
| Groq | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| Mistral | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| Perplexity | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| MiniMax | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| xAI | Wave 1 | 官方云模型 | todo | - | - | - | - | - | - |
| Ollama | Wave 2 | 本地模型 | todo | - | - | - | - | - | - |
| LM Studio | Wave 2 | 本地模型 | todo | - | - | - | - | - | - |
| llama.cpp | Wave 2 | 本地 / 私有部署 | todo | - | - | - | - | - | - |
| vLLM | Wave 2 | 本地 / 私有部署 | todo | - | - | - | - | - | - |
| 智谱 GLM | Wave 3 | 官方云模型 | todo | - | - | - | - | - | - |
| 火山 / 豆包 | Wave 3 | 官方云模型 | todo | - | - | - | - | - | - |
| 百度文心 / 千帆 | Wave 3 | 官方云模型 | todo | - | - | - | - | - | - |
| 腾讯混元 | Wave 3 | 官方云模型 | todo | - | - | - | - | - | - |
| Azure OpenAI | Deferred | 企业 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |
| Amazon Bedrock | Deferred | 企业 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |
| LiteLLM | Deferred | 网关 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |
| GitHub Models | Deferred | 平台 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |
| Together AI | Deferred | 聚合 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |
| Fireworks AI | Deferred | 聚合 / 高级 | deferred | - | - | - | - | - | 不纳入本路线完成指标 |

## 每批 Agent 任务模板

后续 Agent 开始某一批服务商时，可按以下模板执行：

```text
目标：补齐 <服务商 A/B/C> 的 AI service preset。

步骤：
1. 阅读 docs/README.md 和本路线文档。
2. 查每个服务商官方文档，记录 base URL、兼容协议、模型、发现策略、API Key 获取入口。
3. 更新本文服务商补全矩阵，将对应状态改为 researched，并写入来源链接。
4. 修改 src/ai/ai-service-preset-catalog.ts；必要时再改模型发现或 UI。
5. 补充或更新测试，至少覆盖 preset 字段、服务商选择、默认模型和发现策略。
6. 运行相关 vitest 与 npm run build。
7. 回填本文矩阵状态为 implemented，记录验证结果。
```

## 验收标准

本路线完成时应满足：

- Wave 1、Wave 2、Wave 3 中未被 `blocked` 的服务商都进入 `implemented`。
- 所有 implemented 服务商都有官方来源链接和调研日期。
- 新建连接首屏覆盖主流云厂商、国内常用厂商和本地模型入口。
- 普通用户仍然只需要理解服务商、Key、API 地址和模型，不需要理解内部 route。
- `npm run build` 通过。

## 代码入口

- `src/ai/ai-service-preset-catalog.ts`：用户可见服务商模板、默认地址、推荐模型、help URL。
- `src/ai/ai-provider-catalog.ts`：底层 provider 协议族元数据。
- `src/ai/ai-model-discovery.ts`：模型发现契约。
- `src/ai/ai-tauri-model-discovery-runner.ts`：renderer 侧模型发现 runner。
- `src/ai/ai-settings-store.ts`：AI 连接与模型配置持久化。
- `src/console/ai-settings.ts`：AI 设置页 markup、服务商选择、新建 / 编辑表单、模型管理、诊断展示。
- `src/console/ai-settings-panel.ts`：AI 设置页交互、草稿更新、服务商选择、模型发现、保存和测试动作。

## Summary

服务商预设补全不是单纯加几行 catalog 数据，而是一项需要持续校准厂商事实的配置工程。后续 Agent 必须先查官方资料、更新矩阵，再实现 preset 和测试。企业 / 高级网关类服务暂不作为完成指标；主线聚焦主流云厂商、国内常用厂商和本地模型入口。
