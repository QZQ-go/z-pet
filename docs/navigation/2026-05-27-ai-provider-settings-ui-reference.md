# AI Provider Settings UI Reference

> 类型：navigation research report
> 调查日期：2026-05-27
> 适用范围：为 `z-pet` 控制台 AI 连接设置表单改造提供外部产品参考
> 状态：research

## 结论摘要

成熟 AI 客户端的 provider 设置表单普遍把用户心智收敛到“服务商连接”：

- 连接名称或服务商
- API Key
- API 地址 / Base URL / API Host
- 模型列表、默认模型或模型过滤
- 获取模型、检查连接或测试连接

它们通常不会在普通表单主层暴露内部请求格式、route resolver、endpoint kind、SDK fallback 或模型级协议覆盖。相关能力存在时，多数被放进高级设置、部署配置文件、诊断详情或专家型工具界面。

这和 `z-pet` 当前 AI 设置页形成反差：当前 UI 已经有 `service preset`、`provider preset`、`apiFormat`、endpoint path、route-level 桌宠动作能力和模型级 `apiFormat` 覆盖等完整架构事实，但这些事实被过多平铺到连接卡片和表单里。后续改造应借鉴成熟 AI 客户端的表单秩序，把第一层调整为普通用户熟悉的“AI 服务商连接”，把自研 route 与协议细节降级到高级 / 诊断层。

## 调查对象

本次参考对象覆盖两类产品：

1. 通用桌面或 Web AI 客户端：Cherry Studio、Chatbox、LobeChat、NextChat、Open WebUI。
2. 偏部署 / 高级配置的开源客户端：LibreChat、SillyTavern。

它们不能直接决定 `z-pet` 的产品路线，但可以提供 provider 设置表单的行业默认心智。

## 外部产品模式

### Cherry Studio

Cherry Studio 是成熟桌面 AI 聊天工作台。项目内已有完整调查见 [`2026-05-25-cherry-studio-research.md`](./2026-05-25-cherry-studio-research.md)。

Provider 设置层面的可借鉴点：

- 用户配置的是模型服务商，不是底层协议对象。
- 常规字段是 API Key、API Address、模型管理和 Connectivity Check。
- 内建 provider 通常不用用户填写 API Address；自定义或代理服务才需要用户补 API 地址。
- 如果服务商文档给出完整 `/chat/completions` 地址，用户仍应填写 API 根地址。

对 `z-pet` 的启发：

- `API 根路径` 文案可以保留，但应围绕“服务商给你的 API 地址”解释。
- route path 和实际请求 endpoint 应进入诊断，而不是连接卡片主 meta。
- “管理模型”应该是连接下的模型列表管理，而不是重复展示完整连接表单。

来源：

- 项目内调查：[`docs/navigation/2026-05-25-cherry-studio-research.md`](./2026-05-25-cherry-studio-research.md)
- 官方文档：<https://docs.cherry-ai.com/docs/en-us/pre-basic/settings/providers>

### Chatbox

Chatbox 的自定义 provider 表单接近普通 AI 客户端的最小共识：

- Provider name
- API type
- API Key
- API Host
- API Path
- Model
- Check / Fetch models

它暴露的是 “API type”，例如 OpenAI API compatible 或 Google Gemini compatible，而不是把内部请求格式枚举作为主要用户对象。

对 `z-pet` 的启发：

- 如果必须让用户理解兼容类型，优先使用“OpenAI 兼容”“Gemini 兼容”“自定义服务”这类表述。
- `apiFormat` 可以在高级设置中继续存在，但主层不应直接出现 `openai-responses`、`anthropic-messages` 这类内部枚举。
- 获取模型和测试连接是同一条连接的操作，不应和协议选择混成一个专家面板。

来源：

- <https://docs.chatboxai.app/en/guides/providers>

### Open WebUI

Open WebUI 的设置入口使用 Connections 心智。官方快速配置主要强调：

- URL
- API Key
- 必要时填写 Model IDs / Filter
- 保存并启用连接

OpenAI-compatible provider 的配置方式也很直接：填 provider 的 Base URL 和 API Key；多数 provider 通过 `/models` 自动发现模型，不支持 `/models` 时才手动填模型 ID allowlist。

源码中 Add Connection modal 存在更多高级字段，例如 Connection Type、Auth、Headers、Prefix ID、Provider Type、API Version、API Type、Tags，但这些不是官方 quick start 的第一心智。

对 `z-pet` 的启发：

- 第一层应使用“连接”作为对象，而不是“provider + apiFormat + endpoint kind”组合。
- 模型过滤 / 模型列表应放在连接下，默认自动发现，失败或模型过多时手动管理。
- 诊断细节可以存在，但不能抢占主表单。

来源：

- <https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/>
- <https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/starting-with-openai-compatible/>
- <https://docs.openwebui.com/features/chat-conversations/direct-connections/>
- <https://raw.githubusercontent.com/open-webui/open-webui/main/src/lib/components/AddConnectionModal.svelte>

### LibreChat

LibreChat 更偏部署配置。管理员通过 `librechat.yaml` 定义 custom endpoints，通过 `.env` 保存密钥；用户侧主要选择 endpoint 和 model。

Custom endpoint 的核心结构是：

- `name`
- `apiKey`
- `baseURL`
- `models.default`
- `models.fetch`
- `modelDisplayLabel`

更复杂的字段，例如 headers、dropParams、addParams、directEndpoint、SSRF allowlist 等，主要留在部署配置里，而不是普通用户第一层 UI。

对 `z-pet` 的启发：

- LibreChat 适合作为“高级逃生口”参考，不适合把它的部署配置复杂度搬到桌宠控制台。
- `apiFormat`、headers、参数过滤、direct endpoint 等应留在高级 / 诊断层。
- 普通用户应该先理解“连接到哪个 endpoint、可用哪些模型”。

来源：

- <https://www.librechat.ai/docs/quick_start/custom_endpoints>
- <https://www.librechat.ai/docs/configuration>
- <https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/custom_endpoint>
- <https://raw.githubusercontent.com/danny-avila/LibreChat/main/librechat.example.yaml>

### LobeChat

LobeChat 的模型服务商设置也保持在常见字段范围：

- API Key
- API Proxy Address
- Model List
- Get Model List
- Connectivity Check

自托管环境中也支持通过环境变量控制模型列表，例如 `OPENAI_MODEL_LIST`，但这属于部署 / 高级配置，不是普通 UI 主心智。

对 `z-pet` 的启发：

- 模型列表可以支持推荐、远端获取和手动补充，但第一层仍应表现为“模型列表”，而不是“模型路由配置”。
- 自定义模型 ID、隐藏模型、重命名模型这类能力可以留给高级模型管理。

来源：

- <https://lobe.uniapi.me/settings/llm>
- <https://lobehub.com/docs/self-hosting/environment-variables/model-provider/>

### NextChat

NextChat 更常通过环境变量和部署配置控制模型、key 和 endpoint。它的 `CUSTOM_MODELS` 支持新增、隐藏和重命名模型，例如 `+model`、`-model`、`model=displayName`。

对 `z-pet` 的启发：

- 模型 ID 高级管理可以支持别名、隐藏和手动新增，但不应让普通用户直接面对字符串语法。
- 这类机制更适合后续导入 / 高级编辑，不适合作为第一版表单主路径。

来源：

- <https://github.com/chatgptnextweb/nextchat>

### SillyTavern

SillyTavern 是有价值的反例。它暴露较多 Chat Completion / Text Completion、source、prompt post-processing 等专家项，适合高可调角色扮演和提示词工具。

对 `z-pet` 的启发：

- 如果 `z-pet` 后续提供专家模式，可以参考 SillyTavern 这类密集控制面。
- 当前桌宠产品的默认设置页不应采用这种专家后台信息密度。

来源：

- <https://docs.sillytavern.app/usage/api-connections/>
- <https://github.com/SillyTavern/SillyTavern-Docs/blob/main/Usage/API_Connections/openai.md>

## 和 z-pet 当前实现的差距

当前 `z-pet` 的长期文档已经有合理分层：

- `servicePresetId` 表达用户可理解的服务模板。
- `providerId` 表达底层 provider preset。
- `apiFormat` 表达请求协议和 payload 方言。
- `AiConnectionModel.apiFormat` 支持少数模型覆盖连接默认格式。
- `resolveAiModelRoute(...).toolCalls` 是“文本与 AI 动作 / 仅文本聊天”的事实来源。

问题主要在 UI 暴露层。

当前连接卡片在 `src/console/ai-settings.ts` 中同时展示 provider、service preset、`route.apiFormat`、endpoint path、动作能力、base URL、凭据状态和模型数量。这会让连接卡片更像 AI gateway 调试面板，而不是普通设置页。

当前模型管理列表也直接把“请求格式”作为每个模型的默认动作项展示。这个能力对 OpenCode Go 或自定义兼容 endpoint 有必要，但它应该是模型高级项，而不是默认可见控件。

当前新建 / 编辑连接表单已经把“请求格式”放进高级设置 section，这是正确方向；但高级 section 仍直接解释 provider preset、SDK fallback 和请求格式，对普通用户仍显得偏内部。

## 推荐信息架构

### 第一层：连接列表

连接卡片只展示用户需要快速判断的内容：

- 连接名称
- 服务商 / 服务模板
- 默认模型
- 凭据状态
- 连接状态或最近测试结果
- 桌宠能力：`支持桌宠动作` / `仅文本聊天`
- 模型数量

不默认展示：

- `providerId`
- `apiFormat`
- endpoint kind
- SDK fallback
- 模型级 route 覆盖

这些信息放入“诊断详情”或连接测试结果展开区。

### 第二层：新建 / 编辑连接

默认表单字段：

1. 连接名称
2. 服务商
3. API Key
4. API 地址 / Base URL，仅在需要时展示
5. 模型列表
6. 默认模型

表单操作：

- 获取模型
- 测试连接
- 保存

推荐文案：

- `服务商名称` 改为 `连接名称`
- `服务` 改为 `服务商`
- `API 根路径` 可以改为 `API 地址`，说明文案中补充“会自动规整为根地址”
- `请求格式` 在普通层不出现

### 第三层：模型管理

默认展示：

- 推荐模型
- 远端模型
- 手动添加 Model ID
- 已启用模型
- 默认模型
- 模型来源和能力标签

模型能力标签使用产品语言：

- 文本
- 视觉
- 工具
- 桌宠动作
- 仅文本

模型级 `apiFormat` 覆盖放入每个模型的高级展开：

- 标题建议：`兼容模式`
- 默认值：`跟随连接`
- 枚举值可以显示友好文案，例如 `OpenAI Responses`、`OpenAI Chat Completions`、`Anthropic Messages`
- 内部值仍保存为当前 `AiApiFormat`

### 第四层：高级 / 诊断

高级设置可以保留：

- 请求格式 / 兼容模式
- 实际请求路径摘要
- 完整 endpoint 规整结果
- credential source
- provider id
- endpoint kind
- route-level 桌宠动作能力
- HTTP status / error kind

但这些应被包装为：

- `高级兼容设置`
- `连接诊断`
- `排障信息`

而不是普通设置项。

## 推荐改造波次

### Wave 1：信息降噪，不改数据结构

目标：

- 改连接卡片主 meta，只保留用户语言字段。
- 把 `apiFormat`、endpoint path、provider id 移入诊断详情。
- 把“服务商名称”改为“连接名称”。
- 把“服务”改为“服务商”。
- 把“请求格式”文案改为“兼容模式”，并确认它只在高级设置出现。
- 模型列表默认不直接展示模型级请求格式选择，改为高级展开或次要按钮。

验证：

- `npx vitest run src/console/ai-settings-panel.test.ts src/console/app-render-model.test.ts`
- `npm run build`

### Wave 2：模型管理体验对齐成熟客户端

目标：

- 模型管理主路径围绕推荐 / 远端 / 手动 / 默认模型。
- 远端模型发现失败时给出可恢复提示。
- 模型能力标签统一为产品语言。
- 模型级 `apiFormat` 覆盖进入高级展开。

验证：

- `npx vitest run src/console/ai-settings-panel.test.ts`
- `npm run build`

### Wave 3：诊断详情产品化

目标：

- 连接测试结果展示普通摘要：连接正常 / 缺少 key / 模型不可用 / 请求失败。
- 诊断详情折叠展示 provider、apiFormat、endpoint、credential source、HTTP status。
- “文本与 AI 动作 / 仅文本聊天”保留为产品能力，不和底层请求格式混写。

验证：

- `npx vitest run src/ai/ai-connection-diagnostic.test.ts src/console/ai-settings-panel.test.ts`
- `npm run build`

## 非目标

本轮不建议做：

- 重写 AI Gateway。
- 改动 credential store。
- 改动 Tauri native provider request。
- 引入完整 provider marketplace。
- 引入价格、倍率、额度、团队网关和多租户调度。
- 把 LibreChat / SillyTavern 的专家级部署配置完整搬进普通 UI。

## 后续同步位置

如果本方案进入实现，应同步或补充：

- `docs/design/control-console-ui-design.md`：控制台 AI 设置页的信息组织规则。
- `docs/architecture/ai/ai-provider-configuration.done.md`：若表单职责或诊断边界变化。
- `docs/product/AI桌宠聊天产品说明.md`：若用户可见 AI 连接能力的描述变化。

## Summary

`z-pet` 应借鉴成熟 AI 客户端的 provider 设置共识：用户配置的是一条 AI 服务商连接，而不是一组自研 route 字段。第一层保留连接、服务商、Key、API 地址、模型和测试连接；把请求格式、endpoint kind、SDK fallback 和模型级协议覆盖放进高级 / 诊断层。桌宠特色应表达成“支持桌宠动作”这类产品能力，而不是泄漏底层工具调用路线。
