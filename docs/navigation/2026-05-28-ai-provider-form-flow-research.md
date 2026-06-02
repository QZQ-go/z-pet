# AI Provider Form Flow Research

> 类型：navigation research report
> 调查日期：2026-05-28
> 适用范围：为 `z-pet` 控制台 AI 服务商连接表单的填写体验二次改造提供参考
> 状态：research
> 前置文档：`docs/navigation/2026-05-27-ai-provider-settings-ui-reference.md`、`docs/development/done/ai-provider-settings-ui-productization.md`

## 背景

2026-05-27 的 AI provider settings 调研和产品化路线已经把主问题从“内部字段平铺”推进到“以服务商连接为主对象”。当前代码也已经把 `providerId`、`apiFormat`、endpoint path 和诊断字段从普通主层降级到高级 / 诊断层。

但实际填写前端表单时仍然不顺手。这个问题更接近“填写路径”和“交互节奏”，而不是单纯字段命名问题：

- 用户不知道先填 key、先选模型、还是先测试连接。
- 内建服务商的 API 地址仍容易让用户误以为必须理解 endpoint。
- 模型发现、推荐模型、手动模型和默认模型之间的关系还不够自然。
- 测试失败后，用户需要知道应该回到 API Key、API 地址还是模型字段。

本轮只补少量头部产品与本地开源项目的表单流调研：Cherry Studio、Chatbox、Open WebUI，以及本地 `/Users/qzq/Project/BitFun`。目标是得到可执行的 UI 改造方向，不重新讨论 AI Gateway 架构。

## 资料来源

- Cherry Studio 官方文档：<https://docs.cherry-ai.com/docs/en-us/pre-basic/settings/providers.md>
- Chatbox 官方文档：<https://docs.chatboxai.app/en/guides/providers.md>
- Open WebUI 官方文档：<https://raw.githubusercontent.com/open-webui/docs/main/docs/getting-started/quick-start/connect-a-provider/index.md>
- Open WebUI Add Connection 源码：<https://raw.githubusercontent.com/open-webui/open-webui/main/src/lib/components/AddConnectionModal.svelte>
- BitFun 本地项目：
  - `/Users/qzq/Project/BitFun/BitFun-Installer/src/pages/ModelSetup.tsx`
  - `/Users/qzq/Project/BitFun/BitFun-Installer/src/data/modelProviders.ts`
  - `/Users/qzq/Project/BitFun/src/web-ui/src/infrastructure/config/components/AIModelConfig.tsx`
  - `/Users/qzq/Project/BitFun/src/web-ui/src/infrastructure/api/service-api/AIApi.ts`

## 核心结论

头部产品的共同点不是“字段更少”，而是它们让用户按自然顺序完成配置：

1. 先确定连接对象：选择服务商或连接类型。
2. 再填认证：API Key / token / auth。
3. 只在必要时处理 API 地址。
4. 模型优先通过推荐或远端发现获得，手动模型是兜底。
5. 测试连接靠近填写过程，并把失败归因到可修正字段。

`z-pet` 当前第一层字段已经更干净，但表单仍更像“把连接所有能力排成一页”。下一轮应把它改成“首配路径”：先选服务商，再只显示这个服务商需要用户做的事，模型选择和测试连接跟随连接草稿自动收敛。

## Cherry Studio

### 表单路径

Cherry Studio 的 provider 设置页强调“内建 provider 通常只需要填 API Key”。官方文档明确说明：使用内建 provider 时，一般只需填写对应密钥；API Key、secret key、token 等命名都可以理解为同一类凭据。

表单组织上，用户先在服务商配置页看到该 provider，然后填 API Key。API Key 输入框后有 check 按钮，用于直接测试配置是否成功。模型管理不是常驻大表单，而是通过 provider 配置页左下角的 `Manage` 入口自动拉取模型，再由用户点模型右侧的 `+` 加入列表。

API 地址被处理成“必要时才改”的字段。官方文档特别解释：如果服务商给的是完整 `/v1/chat/completions` 地址，通常只填根地址，Cherry Studio 会自动拼接路径。只有服务商请求路径不标准时，才可以输入完整 API 地址并用 `#` 结尾，表示不再自动拼接。

补充源码观察：Cherry Studio 的连接检查不是单纯 ping host，而是选择或使用一个已添加模型发起最小请求；失败时 toast 只作为摘要，字段尾部还会保留警告入口，用户可以继续查看错误详情。这个模式比“测试失败，请看诊断”更能把用户带回可修正字段。

### 值得借鉴

- 内建服务商的默认路径应该是“选服务商 -> 填 Key -> 测试 / 获取模型”，API 地址不应成为首屏负担。
- API Key 后面的连接检查按钮很顺手，因为它出现在用户刚填完 key 的位置。
- 测试连接应绑定一个明确模型发真实请求；缺少模型时先引导添加或选择模型。
- 测试失败后，字段级错误入口比只显示全局 toast 更好。
- 模型获取是“管理模型”的动作，不要求用户先理解模型 ID 列表。
- 对完整 endpoint 的处理应该有清楚规则：默认填根地址，完整地址只作为高级兼容场景。

### 不适合照搬

- Cherry Studio 支持一个 provider 下多 Key 轮询，用英文逗号分隔。这是工作台型客户端能力，`z-pet` 第一阶段不需要。
- Cherry Studio 的 provider enable switch 是用户容易漏开的点；`z-pet` 应避免“保存成功但未启用”的二次门槛。

## Chatbox

### 表单路径

Chatbox 文档给出的自定义 provider 配置是一个清晰的顺序：

1. 进入设置页，选择 Model Provider。
2. 如果没有需要的 provider，点击底部 Add。
3. 输入 API provider name。
4. 选择 API type，例如 OpenAI API compatible 或 Google Gemini compatible。
5. 填 API Key 和 API Host。
6. API path 通常不用填，默认 `/v1/chat/completions`。
7. 至少添加一个模型，并可选配置模型能力。
8. 保存后点击 Check，成功后回到首页使用。

这个路径的关键是：Chatbox 允许用户理解“API type”，但它用兼容类型表达，而不是暴露内部 route resolver。API Host 与 API Path 分离，且 API Path 被弱化成通常不需要填写。

补充源码观察：Chatbox 的 Check 与 API Key 行紧密相关，但只有 Key 存在且至少有一个模型时才可用；禁用态会解释原因。测试时会让用户选择测试模型，并把结果拆成文本、视觉、工具调用等能力项。成功结果可以回写模型 capability，失败结果主要在结果弹窗里展示。

### 值得借鉴

- 自定义服务可以采用“API type / 兼容类型”作为第一选择，而不是让用户面对具体 `apiFormat` 值。
- API 地址可以拆成用户主填的 Host / Base URL 和高级 path 覆盖；普通用户只管 Host。
- 模型至少一个的要求很明确，避免保存后聊天时才发现没有模型。
- 测试按钮禁用时应解释原因，例如缺 Key、缺 API 地址或缺模型。
- 如果测试能识别模型能力，应只回写产品层能力标签，不暴露 provider 原始响应。
- 保存后的 Check 是配置完成判断，而不是一个藏在诊断里的专家动作。

### 不适合照搬

- Chatbox 要求自定义 provider 用户显式添加至少一个模型。`z-pet` 可以更主动：有推荐模型或远端模型时自动提供默认选择，手动添加作为兜底。
- 模型能力配置对 Chatbox 通用聊天有意义，但 `z-pet` 第一层不应要求用户配置视觉、工具等复杂能力。

## Open WebUI

### 表单路径

Open WebUI 官方快速路径把 provider 配置描述为 Admin Settings -> Connections，输入 URL 和 API Key，模型通常会自动出现在下拉框。它强调“任何云 API 或本地服务只要支持 Ollama、OpenAI-compatible APIs 或 Open Responses 这类协议，就可以通过 URL 和 API Key 接入”。

源码中的 Add Connection modal 比官方 quick start 更重，但仍能看出清晰的连接对象：

- URL 是主字段，带 datalist 建议，例如 OpenAI、Anthropic、Gemini OpenAI-compatible、Mistral、Groq、OpenRouter 等常见 base URL。
- URL 行旁边直接有 Verify Connection 图标按钮。
- 同一行还有 enable switch。
- Auth 行可以选择 none、bearer、session、OAuth、Azure / Entra ID 等方式；bearer 时显示 SensitiveInput。
- Headers、Prefix ID、Provider、API Version、API Type、Model IDs、Tags 等字段在同一 modal 内继续提供。
- Model IDs 可以留空，留空时从 `/models` 或 Ollama `/api/tags` 包含全部模型；Azure 则要求 deployment names。
- 保存前会校验 URL、Azure API Version、Key、deployment names 和 headers JSON；失败走 toast。

### 值得借鉴

- URL / API Key / Verify Connection 被放在高优先级位置，符合“先连通”的心智。
- Model IDs 可以留空并自动使用 `/models`，这比强迫用户先手动填模型更自然。
- 常见 URL datalist 是低成本帮助，尤其适合 OpenAI-compatible 自定义服务。
- 连接类型、本地服务、云服务、OpenAI-compatible 可以共用一个连接模型，但普通路径仍是 URL + Key。

### 不适合照搬

- Open WebUI 的 Add Connection modal 是管理员 / 部署型密集表单，包含 headers、prefix id、provider type、API version、tags 等字段；`z-pet` 普通连接表单不应达到这个密度。
- Enable switch 和 verify 按钮靠得很近，但对普通桌宠用户来说，“连接已保存但未启用”容易造成困惑。

## BitFun 本地项目

### 安装器首配

BitFun 安装器的 `ModelSetup.tsx` 是更接近首配向导的参考：

- 先选择模型提供商。
- 选择预设 provider 后，自动写入默认 base URL、默认请求格式和推荐模型。
- 用户主要填写 API Key。
- API 地址仍显示，但 placeholder 使用 provider 默认地址；有多个 base URL option 时先给 select。
- 显示只读的实际请求地址预览。
- 模型选择使用预设模型 + 远端模型合并列表；打开模型下拉时自动拉取远端模型。
- 拉取失败不阻断，回退到常用预设模型。
- 手动模型以“添加自定义模型”作为兜底。
- 测试连接在表单下方；通过后再继续下一步。

这个版本的优点是路径很短：选服务商后，用户大多只需要填 Key、确认模型、测试连接。

### 主应用设置

BitFun 主应用 `AIModelConfig.tsx` 更像完整模型后台：

- 设置页 `models` tab 里先显示默认模型、CLI 已登录账号、模型配置列表、流式超时和代理。
- 新建时先进入 provider selection 页面，展示“自定义配置”和预设 provider card。
- 预设 card 带 provider 描述、推荐模型标签和“获取 API Key”外链。
- 编辑表单支持认证方式、API Key、API 地址、请求格式、模型多选、手动模型、每个模型的上下文窗口 / 输出 token / reasoning 设置。
- 打开模型选择下拉时，如果有 key 且没拉过，会自动调用远端模型发现。
- 保存后自动对新保存模型发起连接测试。
- 连接测试结果含响应时间、message code 翻译和 error details。

### 值得借鉴

- “provider card + 获取 API Key 外链”适合 `z-pet` 的服务商选择界面。
- 模型选择可以合并四层来源：已启用模型、远端模型、推荐模型、手动模型。
- 打开模型下拉时自动尝试远端发现，比单独的“刷新模型”按钮更自然；按钮可以保留为重试。
- 保存后自动测试默认模型，能避免“保存成功但聊天不可用”。
- 只读实际请求地址预览有排障价值，但应放高级 / 诊断，不抢普通路径。

### 不适合照搬

- BitFun 把一个 provider 下多个模型保存成多条完整 config，并重复保存 API key、base URL 和 format；`z-pet` 已经确定一条 connection 管多个模型，凭据绑定连接级 credential ref，不应复制。
- BitFun 主设置页仍暴露请求格式、request URL、headers、custom request body 等工程字段；这不适合 `z-pet` 普通表单。
- BitFun 的 CLI credential import 适合开发工具，不适合作为 `z-pet` 默认 provider 凭据来源。

## 横向模式

### 先连通，再管理模型

Cherry Studio、Open WebUI 和 BitFun 都把连接测试放在填写路径附近。Chatbox 也是保存后立刻 Check。模型管理不是第一秒就要求用户手动填完，而是跟随连接可用性自动出现。

对 `z-pet` 的含义：新建连接时不要让用户同时面对“连接名称、服务商、Key、API 地址、兼容模式、模型分类、推荐模型、远端模型、手动模型、默认模型”。更好的路径是：

1. 选择服务商。
2. 填 Key。
3. 自动推荐或发现模型。
4. 选择默认模型。
5. 测试并保存。

### API 地址是例外处理，不是首要任务

内建服务商默认不需要用户填写 API 地址。自定义 / OpenAI-compatible 才需要用户关注 base URL。完整 request path、是否拼接 `/chat/completions`、是否使用 Responses，都应该是高级兼容规则。

对 `z-pet` 的含义：内建 provider 主表单可以显示“使用默认 API 地址”，但不应常驻一个可编辑输入框；自定义连接才展开 API 地址输入。

### 模型字段应表现为选择，而不是配置

头部产品倾向于让模型“出现”在下拉或管理列表里。手动 Model ID 是补救路径，不是默认路径。BitFun 的安装器和主设置页都验证了“打开模型下拉时触发发现”的顺手程度。

对 `z-pet` 的含义：新建连接主表单只需要一个“默认模型”选择器。它的候选来源按优先级合并：已启用模型、远端发现、推荐模型、手动输入。

### 测试失败要给修正方向

Open WebUI 和 BitFun 主要通过 toast / 详情展示错误，Cherry Studio 更接近字段级警告入口，Chatbox 会在测试前解释按钮不可用原因。`z-pet` 已有诊断分类，可以做得更直接：

- 缺少 Key：聚焦 API Key 字段。
- Key 无效：提示重新生成或检查服务商账号。
- 模型不可用：提示切换推荐模型或刷新远端模型。
- 服务不可用 / 超时：提示检查 API 地址或稍后重试。
- 兼容模式错误：只在高级兼容设置中提示。
- 测试按钮禁用：在按钮旁说明当前缺什么，而不是让用户猜。

## 对 z-pet 的建议改造

### 新建连接改成两段式

第一段：`选择服务商`

- 用服务商卡片或紧凑列表展示 OpenAI、Anthropic、Gemini、OpenRouter、自定义 OpenAI 兼容服务等。
- 每个卡片显示一句用途和推荐模型，不显示 `providerId` 或 `apiFormat`。
- 内建服务商卡片提供“获取 API Key”外链。
- 自定义服务卡片明确写“已有 OpenAI 兼容 API 地址”。

第二段：`连接并选择模型`

- 标题显示选中的服务商。
- 主字段顺序：
  - 连接名称，默认可自动生成，例如 `OpenAI`、`OpenRouter`、`自定义 OpenAI 兼容服务`。
  - API Key。
  - API 地址，仅自定义服务默认显示；内建服务商显示只读摘要或折叠入口。
  - 默认模型。
- 默认模型 select 在 API Key 可用后自动尝试远端发现；发现失败则显示推荐模型和手动输入入口。
- 底部主动作是 `测试并保存`，次动作是 `仅保存` 或 `稍后测试`。如果保守一点，第一版可以保留 `保存` + `测试连接`，但测试按钮应贴近主路径，并在缺 Key / 缺 API 地址 / 缺模型时显示明确禁用原因。

### 编辑连接和管理模型分离

编辑连接只改连接级信息：

- 连接名称
- API Key
- API 地址
- 默认模型
- 高级兼容设置

管理模型处理模型列表：

- 推荐模型
- 远端模型
- 手动模型
- 启用 / 停用
- 设置默认
- 模型级兼容模式覆盖，继续放高级模型设置

### 让模型发现“自然发生”

现有 `刷新模型` 可以保留，但推荐新增触发时机：

- 用户填完 API Key 并离开字段后，可以轻量提示“可以获取模型”。
- 用户打开默认模型下拉时，如果连接草稿满足条件且未发现过，自动发现模型。
- 发现失败不阻断保存，回退到推荐模型和手动模型入口。

### 连接测试要回写表单上下文

测试结果除了连接卡片诊断，也应在表单内显示：

- 成功：`连接正常，可以用于聊天。`
- 缺 Key：显示在 API Key 行下方。
- Key 无效：显示在 API Key 行下方，并保留重新输入。
- 模型不可用：显示在默认模型行下方，并提供切换推荐模型 / 刷新模型。
- API 地址错误：显示在 API 地址行下方；内建服务商则提示恢复默认地址。
- 兼容模式错误：显示在高级兼容设置摘要，不强迫普通用户理解。

测试应始终使用一个明确模型发真实请求。新建连接时默认使用当前默认模型；如果没有默认模型，先提示选择或添加模型。后续如果测试能识别视觉、结构化动作建议等能力，只回写 `z-pet` 产品层能力标签，不把 provider 原始能力字段暴露到普通 UI。

### 保持 z-pet 的边界

本轮不建议改变：

- AI Gateway 路由结构。
- 连接级 credential ref。
- 一条 connection 管多个模型的数据模型。
- 桌宠套组不携带 provider settings / API Key。
- `apiFormat`、endpoint path、provider id 留在高级 / 诊断层的原则。

## 推荐下一步任务

建议新开一份 development task plan：`AI Provider Form Flow Productization`，范围控制为表单体验改造，不改运行时：

1. 先重排新建连接表单为“选服务商 -> 填 Key / 选模型 / 测试保存”。
2. 内建服务商隐藏可编辑 API 地址，仅在高级或“自定义地址”展开。
3. 默认模型 select 合并推荐、远端和手动来源，并在打开时触发远端发现。
4. 测试连接结果回写到对应字段。
5. 测试连接按钮在禁用态解释缺少 Key、API 地址或模型。
6. 管理模型保持独立表面，模型级兼容模式继续折叠。

验收重点不应只是测试通过，而应包含 3 条手工路径：

- OpenAI / Anthropic / Gemini 这类内建服务商：只填 Key 即可看到推荐模型并测试。
- OpenRouter / 自定义 OpenAI-compatible：填 API 地址和 Key 后能发现或手动添加模型。
- 错误路径：缺 Key、Key 错误、模型不可用、API 地址错误时，用户知道该改哪个字段。

## Summary

上一轮产品化解决的是“不要把 AI Gateway 字段平铺给用户”；这一轮调查显示，真正的手感问题在“填写顺序”和“反馈归因”。`z-pet` 应把新建连接做成更短的首配流：选服务商、填 Key、自动得到模型、测试并保存。高级兼容能力继续保留，但不要让普通用户在首次配置时先理解 API path、request format 或模型级 override。
