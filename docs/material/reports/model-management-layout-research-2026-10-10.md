# 模型管理页面布局调查

> 类型：外部 UI 调查与重构依据；用户于 2026-10-10 确认模型总览优先方向，实施记录见 [ZP-2026-0116](../../tasks/done/ZP-2026-0116-ai-model-overview-workspace.md)。外部事实不直接替代本地实现规范。
> 核对日期：2026-10-10（UTC+8）。
> 方法：读取官方仓库固定版本的页面入口、数据来源与实际组件；补充 ZCode 官方文档。未运行外部应用安装包，不声称完成外部页面的视觉验收。
> 本地基线：z-pet `135ec4b19889cc4cce119d327f1073fed05a01fd`，结合用户提供的 AI 设置截图核对。

## 调查问题与结论

用户希望进入 AI 设置后直接看见已添加的模型，并通过供应商筛选缩小范围；当前需要从连接行进入「管理模型」二级窗口，才能逐项查看和操作模型。

**建议增加一级模型总览，并让它成为 AI 设置的默认视图。依据是跨连接查看和操作模型的用户任务，不是所有开源软件都采用同一种布局。**

在本次五个可比较的模型管理界面中：

- OpenBitFun、OpenCode、Open WebUI 三个提供跨供应商模型总览，不需要先选择供应商。
- ZCode、Cherry Studio 两个采用供应商列表 / 当前供应商详情。
- 严格限定为无供应商分组的平铺，只有 OpenBitFun 与 Open WebUI 两个；OpenCode 是默认展开的供应商分组列表。
- OpenClaw 的 Models 页以默认模型用途分配、Agent 默认配置和供应商访问为主，没有同等的全量模型管理列表，单独参考，不计入上述比例。

因此可以说本次可比样本中，跨供应商总览更常见（3/5）；不能说大部分都采用 OpenBitFun 式卡片平铺或都有供应商筛选。样本取自仓库既有对标对象，不代表整个开源生态的统计。

## 范围与固定版本

一级对标范围依据 [ADR 0006](../../KB/decisions/0006-agent-product-benchmark-baseline.md)：OpenBitFun、OpenCode、OpenClaw、ZCode。Cherry Studio 与 Open WebUI 仅作为模型 / 连接设置的信息架构参考。

| 项目 | 固定版本 | 模型管理组织 | 搜索 / 筛选 | 连接设置 |
| --- | --- | --- | --- | --- |
| OpenBitFun | 稳定版 [v1.0.5](https://github.com/GCWing/OpenBitFun/releases/tag/v1.0.5)，`a36a865f0c12f74a7af611e907161f4cf1fb3ecc`，2026-10-09 发布 | 全局模型池，模型卡片平铺 | 模型搜索、供应商筛选、能力筛选 | 独立连接管理 Dialog |
| OpenCode | 稳定版 v1.18.35，`53d1eabb61e21162157817bf677da0a4ad3332e3`，2026-10-07 发布（UTC+8） | Models 独立页；按供应商分组，初次默认全展开 | 模型名 / ID / 供应商名搜索；没有独立供应商下拉 | Providers 与 Models 同级 |
| Open WebUI | main / v0.11.4，`8bd8b4fac5e059578ac0c74b3c18d11139f88b7d`，2026-09-21 | 管理员 Settings / Models 的聚合模型行列表 | 搜索、标签、Base / Workspace、启用与可见性等筛选 | Connections 独立页 |
| ZCode | main，`aac4755666d09fdcd70272fcf063c077a639015f`，2026-10-10，提交声明更新至 v3.15.1 | 左侧供应商导航，右侧当前供应商配置与模型 | 当前供应商内管理；此处未证实跨供应商总览 | 凭据与该供应商模型同处详情 |
| Cherry Studio | main，`6259d6f8071fcd4e8200cb9a001efeb083311883`，2026-10-10，package 声明 2.1.4 | 左侧供应商列表，右侧当前供应商模型 | 当前供应商内搜索、模型类型筛选、分组折叠 | 凭据与模型上下排列 |
| OpenClaw | main，`e3415ea8c5543462464b02fb422551aeb32c491d`，2026-10-10 | 默认模型 / Utility / Decision / Fallback 选择器，随后是供应商访问行 | 供应商搜索；模型 picker 另有搜索与分组 | 访问行展示凭据、模型数量、用量与操作 |

main 快照不等于已发布安装包。OpenBitFun 另核对当日 main `3957ef6fed525c5f93e5fca04bc03420942354f1`，模型池布局与上述稳定版一致。OpenCode 当日 dev `055d95bb7e278c94baf06235a52cac79dd13ba67` 与上述稳定版的相关布局一致。

## 各项目证据

### OpenBitFun：模型池优先，连接按需维护

- 模型池直接遍历 `visiblePoolModels` 渲染卡片。默认搜索、能力、供应商过滤值均为空，已有模型可以直接显示；模型详情和编辑按需进入。每项显示模型名、连接来源，并提供模型操作。
- 搜索匹配模型名、供应商显示名、用途和标签；供应商筛选来自已保存模型的来源，能力筛选基于有效能力。
- 连接维护通过模型池旁的操作打开独立 Dialog，而不是模型池的前置层级。

固定稳定版源码：[筛选与排序](https://github.com/GCWing/OpenBitFun/blob/a36a865f0c12f74a7af611e907161f4cf1fb3ecc/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L2456)、[搜索 / 筛选与卡片渲染](https://github.com/GCWing/OpenBitFun/blob/a36a865f0c12f74a7af611e907161f4cf1fb3ecc/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4168)、[连接管理 Dialog](https://github.com/GCWing/OpenBitFun/blob/a36a865f0c12f74a7af611e907161f4cf1fb3ecc/src/web-ui/src/app/scenes/settings/pages/ai/ModelSettingsPage.tsx#L4332)。

与 [2026-09 调查](./ai-settings-ui-patterns-research-2026-09.md) 的区别：旧快照记录的是服务商可折叠组，本次稳定版已经将模型池作为主层。旧报告保留当时事实，不能作为当前版本布局依据。

### OpenCode：独立模型页，分组直接展开

- Providers 与 Models 是并列设置入口；稳定版正常设置入口已经加载 settings-v2。
- Models 展示已连接供应商的可用模型目录，每个模型一行，用开关控制聊天选模中的可见性；其目录范围可能大于 z-pet 用户已添加的模型。
- 初始 `collapsed: {}`，展开条件为 `searching || !collapsed[provider]`，首次默认全展开。手动折叠会持久保存，搜索时匹配组自动展开。
- 搜索匹配模型名称、ID 和供应商名；不能将其描述为带供应商下拉筛选。

固定稳定版源码：[模型搜索和折叠状态](https://github.com/anomalyco/opencode/blob/53d1eabb61e21162157817bf677da0a4ad3332e3/packages/app/src/components/settings-v2/models.tsx#L26)、[分组展开与模型行](https://github.com/anomalyco/opencode/blob/53d1eabb61e21162157817bf677da0a4ad3332e3/packages/app/src/components/settings-v2/models.tsx#L104)、[供应商列表](https://github.com/anomalyco/opencode/blob/53d1eabb61e21162157817bf677da0a4ad3332e3/packages/app/src/components/settings-v2/providers.tsx#L151)、[实际设置入口](https://github.com/anomalyco/opencode/blob/53d1eabb61e21162157817bf677da0a4ad3332e3/packages/app/src/components/settings-dialog.tsx#L17)。

与 2026-09 调查的区别：模型页描述仍成立；settings-v2 已在核对的稳定版正式入口使用，旧报告的「正在开发」限定不应延伸到本次版本。

### Open WebUI：聚合模型与连接分开管理

- 管理员 Settings / Models 合并接口模型、供应商模型与已保存配置，渲染聚合行列表；支持搜索、标签与多种状态 / 来源过滤。
- Settings / Connections 管理 OpenAI 兼容和 Ollama endpoints，编辑进入 Dialog。连接中的 Model IDs 是该 endpoint 的模型白名单。
- Workspace / Models 是用户创建的模型 presets，包含基础模型、系统提示等，不等于这里比较的管理员聚合模型页。
- 聊天选择器的 Local / External / Direct 分类不是逐个供应商筛选，不应混用于本次结论。

固定源码：[聚合数据](https://github.com/open-webui/open-webui/blob/8bd8b4fac5e059578ac0c74b3c18d11139f88b7d/src/lib/components/admin/Settings/Models.svelte#L268)、[搜索与筛选](https://github.com/open-webui/open-webui/blob/8bd8b4fac5e059578ac0c74b3c18d11139f88b7d/src/lib/components/admin/Settings/Models.svelte#L780)、[模型行列表](https://github.com/open-webui/open-webui/blob/8bd8b4fac5e059578ac0c74b3c18d11139f88b7d/src/lib/components/admin/Settings/Models.svelte#L964)、[连接列表](https://github.com/open-webui/open-webui/blob/8bd8b4fac5e059578ac0c74b3c18d11139f88b7d/src/lib/components/admin/Settings/Connections.svelte#L240)。

### ZCode：供应商导航与当前详情

- 页面使用左侧供应商导航 / 右侧详情的双栏结构，详情根据 `selectedNavItem` 渲染当前供应商。
- 供应商连接、模型列表与该供应商的模型配置处在同一详情工作区；官方文档也要求在左侧选择供应商后管理其模型。
- 这与 z-pet 的连接行再打开模型弹窗不同：ZCode 仍按供应商组织，但当前供应商模型可直接放在主工作区。

固定源码：[双栏布局](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/settings/model-provider-section/SectionLayout.tsx#L67)、[选择供应商与详情装配](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/settings/ModelProviderSection.tsx#L1098)、[当前供应商详情](https://github.com/zai-org/ZCode/blob/aac4755666d09fdcd70272fcf063c077a639015f/packages/ui/src/settings/model-provider-section/Detail.tsx#L395)。补充：[官方连接文档](https://zcode.z.ai/cn/docs/configuration)，2026-10-10 核对。

### Cherry Studio：供应商详情中的模型直接可见

- `ProviderSettingsPage` 并排渲染 `ProviderList` 与 `selectedProvider` 的 `ProviderSetting`。首次没有上次选择时自动选择第一家，因此不需要额外进入一个模型 Dialog。
- 右侧 `AuthenticationSection` 与该供应商 `ModelList` 上下排列；切换左侧供应商即可切换模型范围。
- 模型列表的搜索、类型筛选和分组操作局限于当前供应商。
- 独立 ModelSettings 负责默认、快速、翻译、绘图模型用途分配，不能算全模型管理页。

固定源码：[供应商 / 详情布局](https://github.com/CherryHQ/cherry-studio/blob/6259d6f8071fcd4e8200cb9a001efeb083311883/src/renderer/pages/settings/ProviderSettings/ProviderSettingsPage.tsx#L99)、[凭据与模型同页](https://github.com/CherryHQ/cherry-studio/blob/6259d6f8071fcd4e8200cb9a001efeb083311883/src/renderer/pages/settings/ProviderSettings/ProviderSetting.tsx#L48)、[供应商内模型筛选](https://github.com/CherryHQ/cherry-studio/blob/6259d6f8071fcd4e8200cb9a001efeb083311883/src/renderer/pages/settings/ProviderSettings/ModelList/ProviderModelList.tsx#L61)、[默认模型用途设置](https://github.com/CherryHQ/cherry-studio/blob/6259d6f8071fcd4e8200cb9a001efeb083311883/src/renderer/pages/settings/ModelSettings/ModelSettings.tsx#L128)。

### OpenClaw：可参考选模任务，不直接计入管理布局比例

- Models 页先显示默认模型用途分配，再显示 Agent 配置和 provider access 行。
- provider access 行显示供应商、模型数量、凭据、状态、用量和操作，没有逐个模型行或全量模型展开区；页面搜索过滤供应商。
- 默认模型 picker 可以跨供应商搜索候选。这证明选默认模型可以直接完成，但不能证明模型管理列表采用平铺。

固定源码：[页面组织](https://github.com/openclaw/openclaw/blob/e3415ea8c5543462464b02fb422551aeb32c491d/ui/src/pages/model-providers/view.ts#L514)、[供应商访问行](https://github.com/openclaw/openclaw/blob/e3415ea8c5543462464b02fb422551aeb32c491d/ui/src/pages/model-providers/view.ts#L330)、[供应商搜索](https://github.com/openclaw/openclaw/blob/e3415ea8c5543462464b02fb422551aeb32c491d/ui/src/pages/model-providers/view.ts#L475)、[默认模型选择器](https://github.com/openclaw/openclaw/blob/e3415ea8c5543462464b02fb422551aeb32c491d/ui/src/pages/model-providers/default-models-view.ts#L225)。

## z-pet 调查时基线与建议

以下本地事实与建议保留调查当时的 `135ec4b1` 基线；实施后的行为以控制台设计与任务验收记录为准。

### 调查时事实

- 一级是连接实例列表，每个 `configurationId` 一行，严格说不是按供应商品牌聚合。同一供应商可以配置多个连接。
- 连接行已展示模型名称摘要，但缺少跨连接的模型搜索、比较与逐模型操作；用户截图的问题主要在可操作模型列表的层级。
- 「管理模型」打开当前连接的 `add-model` Dialog，提供启用模型、测试模型、移除、推荐 / 远端 / 手动添加与高级模型设置。
- 当前设计规范明确采用「连接 / 高级设置」并列与连接内模型管理；新增一级总览属于信息架构调整，实施时需要同步规范。

本地代码：[AI 设置入口](../../../src/console/ai-settings.ts)、[连接行与模型摘要](../../../src/console/ai-settings-configuration-card.ts)、[模型 Dialog](../../../src/console/ai-settings-form-dialog.ts)、[配置类型](../../../src/ai/ai-settings-store.ts)。现行规范：[控制台 AI 设置流程](../../design/control-console-ui-design.md#ai-设置的当前流程)。

### 调查建议结构

将 AI 设置组织为同级「模型 / 连接 / 高级设置」，默认打开模型页。

| 区域 | 建议内容 |
| --- | --- |
| 模型页工具栏 | 搜索模型；供应商筛选，必要时再细分连接；添加模型 |
| 模型列表 | 每个已添加模型一行：模型名称、所属连接 / 供应商、准确的可用或测试状态、行内操作 |
| 模型操作 | 开始聊天、测试、编辑、移除；高级元数据进入二级编辑 |
| 连接页 | 保留现有连接行，承担 API Key、地址、服务模式与连接级维护 |
| 添加模型 | 选择目标连接，再显示推荐 / 远端发现 / 手动添加；空连接时先添加连接 |
| 高级设置 | 保留独立的默认模型、自动命名与兼容 / 诊断等已有职责 |

优先采用紧凑行列表，保持 z-pet 当前的灰底、青绿强调与 hairline 结构；无须复制 OpenBitFun 的卡片网格。用户要的是模型直接可见和可筛选，行列表更适合扫读与比较。

连接页现有「管理模型」可以成为快捷入口，直接跳到筛选为该连接的模型页。单模型编辑保留二级窗口，避免凭据和全部模型参数进入总览。

### 实施时必须保持的语义

1. 已有 `getConfigurations()`、`modelIds` 与 `models` 足以派生列表，不需要为了总览改变持久化结构。`models` 还包含从未启用的推荐候选，不能全部当成已添加模型；首期以现有启用集合 / `modelIds` 为总览范围。
2. 模型身份保持 `{ configurationId, modelId }`。同名模型经不同连接可能有不同凭据、协议、权限和能力，不能合并成一个记录。
3. 供应商筛选与连接筛选是不同维度：前者聚合服务类别，后者精确定位连接实例；模型行要能辨认具体来源。
4. `connectionTest` 仅表示某连接最近一次、某一个模型的结果，不能让该连接全部模型显示测试成功。缺 Key、未测试、模型不可用也不能混成同一种状态。
5. 「开始聊天」必须携带明确连接与模型意图，并保持现有忙碌 / 未发送输入保护；不能悄悄改固定默认模型。

调研轮仅保存研究与建议，没有修改运行时或 UI 代码。2026-10-10 用户确认方向后，[ZP-2026-0116](../../tasks/done/ZP-2026-0116-ai-model-overview-workspace.md) 在独立工作树落实模型总览默认页、连接独立维护、单模型操作与指定模型聊天；长期设计规范已同步。验证方法、实际请求结果与平台覆盖边界见 [实现验收](./ai-model-overview-acceptance-2026-10-10.md)。
