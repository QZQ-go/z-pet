# AI Provider Settings UI Productization Roadmap

> 类型：development task plan
> 创建日期：2026-05-27
> 状态：done
> 参考调研：`docs/navigation/2026-05-27-ai-provider-settings-ui-reference.md`
> 关联长期文档：`docs/architecture/ai/ai-provider-configuration.done.md`、`docs/architecture/ai/ai-provider-integration.done.md`、`docs/product/AI桌宠聊天产品说明.md`、`docs/design/control-console-ui-design.md`

## 背景

`z-pet` 当前 AI 设置页已经具备较完整的底层能力：

- `servicePresetId` 表达用户选择的服务模板；
- `providerId` 表达底层 provider preset；
- `apiFormat` 表达实际请求格式；
- 连接级 credential ref 已经和 provider 级 key 解耦；
- 一条连接可以管理多个模型；
- 远端模型发现、推荐模型、手动模型和模型级 `apiFormat` 覆盖都已落地；
- 连接诊断能展示 endpoint、credential source、route-level 桌宠动作能力等脱敏信息。

这些能力在架构层是合理的，但当前表单把太多自研字段直接暴露到普通 UI：连接卡片、模型管理和高级设置里都能看到 provider、service preset、`apiFormat`、endpoint kind、SDK fallback 等概念。用户在第一层看到的不是“我正在配置哪条 AI 服务商连接”，而更像“我正在调一个 AI gateway route”。

外部调研已经确认成熟 AI 客户端的共识：普通用户配置的是一条 provider / connection / endpoint，而不是一组协议路由字段。Cherry Studio、Chatbox、Open WebUI、LobeChat 等产品的主层字段基本稳定为 API Key、API 地址、模型列表和测试连接；LibreChat、SillyTavern、NextChat 的专家能力更适合作为高级或部署配置参考。

因此本路线的目标不是重写 AI Gateway，而是把现有能力产品化：保留底层分层，调整 UI 信息架构，让普通表单看起来像成熟 AI 客户端，同时保留 `z-pet` 的桌宠反馈能力提示。2026-05-27 后，基础聊天表情反馈优先走 emoji 情绪路由；route-level `toolCalls` 只代表结构化 AI 动作建议能力。

## 目标

- 把 AI 设置页的主对象明确为“AI 服务商连接”。
- 主层只展示用户熟悉且必要的连接信息：连接名称、服务商、API Key、API 地址、模型、默认模型、测试连接和桌宠反馈能力状态。
- 把 `providerId`、`apiFormat`、endpoint kind、SDK fallback、模型级协议覆盖等内部字段降级到高级设置或诊断详情。
- 用产品语言表达 `z-pet` 独有能力，例如“支持结构化动作建议”和“基础表情反馈可用”，避免泄漏 route / tool-call 方言。
- 在不改变数据结构和运行时行为的前提下，先完成表单信息降噪。
- 分波次推进，每一波都可以独立测试、回滚和回填长期文档。

## 非目标

- 不重写 AI Gateway、credential store、model route resolver 或 Tauri native provider request。
- 不移除 `apiFormat`、模型级覆盖或 endpoint diagnostic；只调整它们的展示层级和文案。
- 不引入 provider marketplace、价格倍率、额度、计费、团队网关、多租户调度或完整 agent 平台能力。
- 不照搬 LibreChat / SillyTavern 的专家后台复杂度。
- 不让桌宠套组携带 provider settings、API key、credential ref 或私有 endpoint。
- 不把聊天窗口变成 provider 配置表单；聊天入口仍只消费当前默认 AI 连接。

## 关键设计原则

### 第一层是 Connection，不是 Route

用户要管理的是“我用哪条 AI 服务”，而不是 provider preset、API format、endpoint kind 的组合。

主层可以出现：

- 连接名称
- 服务商
- API Key 状态
- API 地址
- 默认模型
- 模型数量
- 最近测试结果
- 桌宠反馈：基础表情反馈 / 支持结构化动作建议

主层不默认出现：

- `providerId`
- `servicePresetId`
- `apiFormat`
- `endpointKind`
- `transport`
- `SDK fallback`
- `resolveAiModelRoute` 的内部字段

这些信息属于高级 / 诊断层。

### 服务商用用户语言，协议用高级语言

主层命名应参考成熟 AI 客户端：

- `服务商`
- `API 地址`
- `API Key`
- `模型`
- `获取模型`
- `测试连接`

底层协议应改成高级语义：

- `请求格式` 在 UI 中优先叫 `兼容模式`。
- `openai-responses` 可显示为 `OpenAI Responses`。
- `openai-chat-completions` 可显示为 `OpenAI Chat Completions`。
- `anthropic-messages` 可显示为 `Anthropic Messages`。
- `gemini-generate-content` 可显示为 `Gemini GenerateContent`。
- `ai-sdk-adapter-fallback` 可显示为 `SDK 兼容模式`。

内部保存值不变。

### 桌宠能力是产品提示，不是协议说明

`resolveAiModelRoute(...).toolCalls` 仍是结构化动作建议的事实来源，但 UI 不应解释成 tool-call route、SDK tools 或 provider native tools。它也不应决定基础表情反馈是否存在；MVP 前基础表情反馈来自 assistant emoji 情绪路由。

推荐文案：

- `基础表情反馈可用`
- `支持结构化动作建议`
- `当前连接可以让 AI 通过结构化通道建议桌宠动作`
- `当前连接不支持结构化动作建议；聊天仍可通过 emoji 触发表情反馈`

避免文案：

- `当前服务商 / 模型 / 请求格式不会触发桌宠表情或动作`
- `当前格式支持 AI 动作 tool-call`
- `SDK fallback route 支持 / 不支持 tools`

### 模型管理是连接的子能力

模型管理的主路径应是：

1. 从推荐模型中选择。
2. 从远端模型中刷新和选择。
3. 手动添加 Model ID。
4. 启用 / 移除模型。
5. 设置默认模型。

模型级 `apiFormat` 覆盖属于专家项，只在高级展开里出现。默认模型列表不应让每一行都常驻“请求格式”下拉。

### 诊断详情保留但不抢主路径

连接测试结果应先给普通摘要：

- 连接正常
- 缺少 API Key
- API Key 无效
- 模型不可用
- 服务不可用
- 请求超时

诊断详情折叠展示：

- provider
- model
- api format / 兼容模式
- endpoint path
- credential source
- HTTP status
- error kind
- base URL redacted result

这能兼顾普通用户和排障需求。

## 历史问题基线

以下问题记录的是本路线开工时的基线，不代表 Wave 4 结束后的当前 UI 事实。Wave 1-4 已把这些字段降级到高级兼容设置、刷新诊断或诊断详情；后续如果重新出现，应按回归处理。

### 连接卡片信息过载

当前 `src/console/ai-settings.ts` 的连接卡片 meta 同时展示：

- provider display name
- service preset display name
- `route.apiFormat`
- endpoint path
- 动作能力
- base URL
- credential label
- 模型数量

问题：

- service preset 和 provider 同时出现，用户不知道哪个才是“服务商”。
- `route.apiFormat` 和 endpoint path 抢占主层，但普通用户并不需要先理解它。
- 动作能力和请求格式混排，容易把桌宠能力误解成协议配置结果。

### 表单命名偏内部

当前新建 / 编辑连接表单中：

- `服务商名称` 实际是连接名称；
- `服务` 更接近服务商模板；
- `API 根路径` 准确但偏工程；
- `请求格式` 直接暴露内部协议枚举；
- 高级文案提到 provider preset、SDK fallback。

问题：

- 名称没有贴近用户心智。
- 自研分层对用户暴露过多。

### 模型管理默认暴露协议覆盖

当前模型列表每一项都常驻“请求格式”选择，并允许 `anthropic-messages` 等模型级覆盖。

问题：

- 对 OpenCode Go 或自定义 compatible endpoint 有用，但对普通连接是噪音。
- 模型管理从“添加模型 / 设默认”变成“配置每个模型的协议”。

### 诊断信息和普通摘要混在一起

连接诊断中 provider、model、format、endpoint、credential、HTTP 等信息是必要的，但它们应是排障详情，而不是让普通用户第一眼承担全部技术信息。

## 推荐信息架构

### 连接列表

每张连接卡片主层：

- 标题：连接名称
- 副标题：服务商，例如 OpenAI、Anthropic、OpenRouter、OpenCode Go、自定义 OpenAI 兼容服务
- 默认模型 select
- 状态 chip：
  - 使用中 / 未使用
  - Key 已保存 / 缺少 Key / 使用环境变量
  - 基础表情反馈 / 支持结构化动作建议
  - 最近测试成功 / 最近测试失败
- 统计：`N 个模型`

主层动作：

- 使用 / 停止使用
- 编辑连接
- 管理模型
- 测试连接
- 删除连接

次级入口：

- 诊断详情

诊断详情展示：

- Provider
- 兼容模式 / apiFormat
- 实际请求路径
- API 地址
- credential source
- HTTP status
- error kind

### 新建 / 编辑连接表单

默认 section：`连接`

字段：

- `连接名称 *`
  - placeholder：`例如：工作用 OpenAI`
  - 说明：`用于在本机区分这条连接。`
- `服务商 *`
  - 选项来自 service preset catalog。
  - 自定义项显示为 `自定义 OpenAI 兼容服务`，不在主层显示 `openai-compatible endpoint`。
- `API Key *`
  - 说明：`只保存在本机凭据存储中。`
  - 环境变量提示放在次要文案，不抢主层。
- `API 地址`
  - 仅在需要自定义 base URL 时展示。
  - 说明：`可以粘贴服务商给出的完整 endpoint，保存时会自动规整为 API 地址。`
  - 如果内建 provider 不需要填写，隐藏或显示只读摘要，不要占用过多空间。

默认 section：`模型`

字段 / 控件：

- 推荐模型 checkbox
- 远端模型刷新
- 手动添加 Model ID
- 已启用模型列表
- 默认模型

高级 section：`高级兼容设置`

默认折叠。字段：

- `兼容模式`
- 连接级 `apiFormat`
- 展示友好 label，保留内部 value。
- 简短说明：`通常不需要修改。仅当自定义服务要求特定 API 兼容模式时使用。`

### 管理模型弹窗

主层：

- 当前连接名称
- 服务商
- 当前默认模型
- 推荐模型
- 远端模型
- 手动添加 Model ID
- 已启用模型列表

每个模型行主层：

- 模型显示名
- 模型 ID
- 来源：推荐 / 远端 / 手动 / 旧配置
- 能力：文本 / 视觉 / 工具 / 支持桌宠动作 / 仅文本
- 设为默认
- 移除

每个模型行高级展开：

- `兼容模式`
- `跟随连接` 默认
- 模型级 `apiFormat` 覆盖
- 说明：`仅当该模型要求不同 API 兼容模式时修改。`

### 连接测试与诊断

测试按钮主结果：

- `连接正常`
- `缺少 API Key`
- `API Key 无效`
- `模型不可用`
- `服务暂不可用`
- `请求超时`

测试结果附加能力：

- `基础表情反馈可用`
- `支持结构化动作建议`

诊断详情折叠：

- Provider
- Model
- 兼容模式
- Endpoint
- API 地址
- Credential
- HTTP
- Error kind

复制诊断时必须脱敏。

## 文案替换清单

| 当前文案 | 推荐文案 | 说明 |
| --- | --- | --- |
| 服务商名称 | 连接名称 | 这是用户给连接起的名字 |
| 服务 | 服务商 | 对齐成熟 AI 客户端 |
| API 根路径 | API 地址 | 主层更自然；说明中保留根地址语义 |
| 请求格式 | 兼容模式 | 放进高级设置 |
| 文本与 AI 动作 | 支持结构化动作建议 | 更准确地区分 tool-call 与 emoji 表情反馈 |
| 当前格式支持 AI 动作 tool-call | 当前连接可以让 AI 通过结构化通道建议桌宠动作 | 避免暴露 tool-call |
| 当前服务商 / 模型 / 请求格式不会触发桌宠表情或动作 | 当前连接不支持结构化动作建议；聊天仍可通过 emoji 触发表情反馈 | 避免误导用户以为没有 tool-call 就没有表情 |
| provider preset | 服务商模板 / 底层 provider | UI 中尽量不出现 |
| SDK fallback | SDK 兼容模式 | 只在高级诊断中出现 |

## 波次计划

### Wave 0：文档入轨与现状确认

状态：done。

目标：

- 固定外部参考结论和 `z-pet` UI 改造边界。
- 明确首轮只做信息架构和文案收口，不改底层 AI 数据结构。
- 确认当前表单、连接卡片、模型管理和诊断信息的 DOM / test contract。

验收：

- 本文档进入 `docs/development/README.md` Active 列表。
- 后续实现前可直接按 Wave 1 拆任务，不再重新争论主表单是否应该暴露 `apiFormat`。

完成后回填：

- 暂不回填长期文档；等 Wave 1 落地后同步 design / product。

### Wave 1：连接卡片与主表单降噪

状态：done。

目标：

- 不改变 settings store，不改变 AI Gateway。
- 调整连接卡片和新建 / 编辑连接表单的信息层级。
- 第一层只展示成熟 AI 客户端常见字段。

建议改动：

- `src/console/ai-settings.ts`
  - 连接卡片 meta 移除常驻 `route.apiFormat`、endpoint path、provider id。
  - 主层保留连接名称、服务商、默认模型、Key 状态、模型数量、桌宠能力。
  - 增加或复用诊断详情区域展示技术字段。
  - 表单文案按“文案替换清单”调整。
  - 高级设置 section 标题改为 `高级兼容设置`。
  - `请求格式` label 改为 `兼容模式`。
- `src/console/ai-settings-panel.ts`
  - 事件逻辑保持兼容；只在 selector / data attribute 必须变化时同步测试。
- `src/styles/console.css`
  - 若卡片 chip 和诊断详情需要新样式，保持控制台现有 Apple-like 克制风格。

验收：

- 新建连接首屏可在不理解 `apiFormat` 的情况下完成 OpenAI / Anthropic / Gemini / OpenRouter / 自定义 OpenAI 兼容服务配置。
- 连接卡片第一眼只表达“这条连接能不能用、默认模型是什么、能不能支持桌宠动作”。
- `apiFormat`、endpoint path、provider id 仍可在高级 / 诊断层找到。
- 旧测试中依赖“请求格式”主层文案的断言应改为“兼容模式”或诊断详情断言。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts src/styles.test.ts
npm run build
```

完成后回填：

- `docs/design/control-console-ui-design.md`：补充 AI 设置页 summary-first / diagnostic-details 规则。
- 如用户可见能力描述变化，更新 `docs/product/AI桌宠聊天产品说明.md`。

### Wave 2：模型管理产品化

状态：done。

目标：

- 让模型管理主路径回到推荐、远端、手动、默认模型。
- 模型级协议覆盖进入高级展开，不再常驻每一行。

建议改动：

- `src/console/ai-settings.ts`
  - 模型行主层移除常驻 `请求格式` select。
  - 新增每行高级展开或次级按钮，内部显示 `兼容模式`。
  - 能力 badge 改为产品语言：文本、视觉、工具、支持桌宠动作、仅文本。
  - 远端模型和手动模型提示减少 endpoint / format 暴露。
- `src/console/ai-settings-panel.ts`
  - 保持模型级 `apiFormat` 读写能力；如果 select 进入展开区，确保事件绑定仍可工作。

验收：

- 用户能只通过推荐 / 刷新 / 手动添加完成模型管理。
- OpenCode Go 或自定义 endpoint 仍可为单模型设置不同兼容模式。
- 移除模型不会让连接没有默认模型。
- 远端发现失败不删除已有模型。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts
npm run build
```

完成后回填：

- `docs/architecture/ai/ai-provider-configuration.done.md`：如果模型管理 UI 边界变化较大，同步用户配置体验部分。

### Wave 3：连接测试与诊断详情收口

状态：done。

目标：

- 把连接测试结果拆成普通摘要和诊断详情。
- 支持复制脱敏诊断，便于后续排障。

建议改动：

- `src/console/ai-settings.ts`
  - `renderAiConnectionDiagnostic` 默认先显示普通摘要。
  - 技术字段放入 `<details>` 或等价折叠容器。
  - `AI Actions` 改为 `桌宠能力`。
  - `Format` 改为 `兼容模式`。
- 若复制诊断已有或新增入口，必须使用脱敏字段。

验收：

- 用户看到的第一句话是连接是否正常和下一步建议。
- 高级用户仍能看到 provider、model、兼容模式、endpoint、credential source、HTTP status。
- 诊断不包含 API key、Authorization header、provider 原始 response body 或带 secret 的 URL。

建议验证：

```bash
npx vitest run src/console/ai-settings-panel.test.ts src/ai/ai-connection-diagnostic.test.ts
npm run build
```

完成后回填：

- `docs/architecture/ai/ai-provider-configuration.done.md`：已同步连接诊断展示边界和复制脱敏诊断规则。
- 失败诊断入口的后续产品化已由 `docs/development/done/product-trust-and-recovery.md` 承接。

### Wave 4：视觉 QA 与长期文档回填

状态：done。

目标：

- 确认 AI 设置页在控制台窗口的实际观感，不出现信息拥挤或表单错位。
- 把稳定下来的 UI 边界提升到长期 design / product / architecture 文档。

建议动作：

- 运行 dev server，打开控制台 AI 设置。
- 对连接列表、新建连接、管理模型、诊断详情做桌面窗口截图检查。
- 检查窄窗口 fallback 下 label、按钮、chip、模型 ID 不溢出。
- 回填长期文档。

建议验证：

```bash
npm run dev
npm run build
```

如涉及截图或浏览器检查，使用 Browser 插件打开本地地址验证。

完成后回填：

- `docs/design/control-console-ui-design.md`：已补充 AI 设置和模型管理的 summary-first / diagnostic-details 规则。
- `docs/product/AI桌宠聊天产品说明.md`：已同步最后更新时间，保留连接、模型、能力提示的产品边界。
- `docs/architecture/ai/ai-provider-configuration.done.md`：已同步模型管理、结构化动作建议、连接身份与 UI 文案边界。

视觉 QA 记录：

- 已运行 `npm run dev` 并通过系统 Chrome 截图检查 `http://localhost:1420/?view=console&section=ai` 的桌面窗口与窄窗口 fallback。
- QA 中发现当前连接摘要和连接诊断的 API 地址可能直接展示 query；已统一改为脱敏 API 根路径展示。
- QA 中发现模型管理弹窗主层仍显示兼容模式和 endpoint；已移入诊断详情。
- QA 中发现远端模型刷新摘要会把 endpoint / error kind 放在主层；已移入“刷新诊断”折叠区。
- 已补充长模型 ID、诊断行、刷新诊断和 chip 的换行样式，降低窄窗口横向溢出风险。

## 测试关注点

- 旧连接读取、迁移和展示不变。
- OpenCode Go service preset 仍能自动填默认 base URL、兼容模式和推荐模型。
- 自定义 OpenAI 兼容服务仍可切换 Responses / Chat Completions。
- Anthropic / Gemini 的 native format 仍能作为高级兼容模式保存。
- 模型级 `apiFormat` 覆盖保存、读取和 route resolver 行为不变。
- 连接测试仍使用当前 provider/model/baseURL/credentialRef。
- 诊断详情仍脱敏。
- API Key 不进入普通 settings store、聊天历史、套组导出或日志。

## 代码入口

- `src/console/ai-settings.ts`：AI 设置页 markup、连接卡片、表单、模型管理、诊断展示。
- `src/console/ai-settings-panel.ts`：AI 设置页交互、表单读取、模型列表和 credential 保存。
- `src/console/ai-settings-state.ts`：表单草稿结构。
- `src/styles/console.css`：控制台和 AI 设置样式。
- `src/ai/ai-service-preset-catalog.ts`：服务商模板与默认值。
- `src/ai/ai-provider-catalog.ts`：底层 provider catalog。
- `src/ai/ai-model-routing.ts`：route-level 桌宠动作能力事实来源。
- `src/ai/ai-connection-diagnostic.ts`：连接测试诊断契约与 endpoint 展示。
- `src/ai/ai-settings-store.ts`：AI 连接和模型配置持久化。

## 外部参考

详见 [`docs/navigation/2026-05-27-ai-provider-settings-ui-reference.md`](../../navigation/2026-05-27-ai-provider-settings-ui-reference.md)。

关键结论：

- Cherry Studio、Chatbox、Open WebUI、LobeChat 的主层字段都围绕 provider connection、API Key、API 地址、模型和测试连接。
- LibreChat、SillyTavern、NextChat 提供了有价值的高级 / 部署配置反例，但不适合直接放进 `z-pet` 普通设置页。
- `z-pet` 应表达“支持桌宠动作”这一产品能力，而不是暴露 tool-call route 或 SDK fallback。

## Summary

本路线把 AI 设置页从“架构字段平铺”收口成“成熟 AI 客户端常见连接表单”。底层 `servicePresetId`、`providerId`、`apiFormat`、model route 和 credential boundary 继续保留；用户第一层只看到连接、服务商、Key、API 地址、模型、测试连接和桌宠能力。高级用户仍可在兼容模式和诊断详情里处理特殊 endpoint 与模型级协议覆盖。
