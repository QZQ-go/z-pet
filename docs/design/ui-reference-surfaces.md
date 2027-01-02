# 当前 UI 参考页面

2026-09-15，维护者确认喜欢当前 **AI 设置、交互蓝图、快捷键 / 高级** 的风格，并授权按这些页面更新 Agent 的 UI 参考体系。确认时的代码基线为 `2d2e0ed7`；当前实现持续演进，回溯当时观感可用 Git，日常开发直接打开当前页面。

2026-09-16，维护者认可高级页的局部整理：中文分组标题、当前系统独立键帽、次级复制诊断按钮，以及统一的设置行间距；保留分组骨架和内容结束后的留白。

2026-11-03，维护者确认诊断出口收敛为文件导出：高级页只保留 `导出诊断报告` 按钮，点击后直接打开系统保存对话框。此行为替代上面的复制诊断入口和应用内确认面板。

2026-11-21，维护者确认 AI 设置两条常驻提示的收纳：「凭据存储说明」从模型服务卡底 disclosure 改为组头 ⓘ 信息弹层；模型池底部的连接测试风险常驻脚注移除，披露继续由连接表单页脚、服务商卡片测试按钮 tooltip 与触发时 toast 承担。

2026-11-27，维护者裁决 AI 设置「管理服务商」窗口收敛为服务商配置维护（[ZP-2026-0182](../tasks/done/ZP-2026-0182-ai-settings-provider-management-simplification.md)）：服务商卡改为逐配置紧凑行，只保留名称、模型数、仅缺必填 API Key 时的「待填写 API Key」，以及编辑 / 删除两个动作；服务商级「开始聊天」、状态驱动修复主动作、卡片测试、「检查认证」与认证状态、「查看概览」、更多菜单与「管理模型」链接下线，标题栏加入「添加模型」。AI 设置用户可见术语统一为「服务商」与「API Key」。上文 11-21 条提到的服务商卡片测试按钮 tooltip 随之不再存在，测试风险披露由连接表单页脚与模型行触发时的 toast 承担。方向裁决不替代实机验收，实现后的三档观察记录在任务正文。

2026-12-06，维护者要求智谱 GLM 的 BigModel / Z.ai 通用 API 与 Coding Plan 入口归入同一服务家族，避免把不同端点误认为互不相关；模型候选列表合并呈现推荐 ID，并标出套餐与地区适用范围，当前路由不适用的项显示切换服务提示。四条服务预设的地址、凭据和套餐路由继续独立维护。

2026-11-28，维护者指出蓝图 inspector 头部的「动作属性 · 状态组」kicker 与标题下逐入口触发 chips 信息量少且占位（与画布状态组选择器、行为参数的触发方式选择器重复），确认移除；未连接动作保留单个「未连接」chip 作为头部唯一常态例外标记。见 [0031](./action-orchestration-workspace/decisions/0031-inspector-header-title-only.md)。

2026-11-26，维护者选择参考 OpenBitFun 的模型池行内下拉，将模型思考开关与强度合并为「思考强度」，档位由模型与 endpoint 明确能力决定，中文映射为自动、关闭、轻、中、高、极高、最大。ZP-2026-0188 扩展至随包目录，开关和预算使用独立控制。浏览器 smoke 的 `ai-overview` 场景可检查档位、预算与单模型编辑。

2026-11-28，维护者确认蓝图首次进入默认展示动作节点最多的状态组，并把画布状态组下拉改为横向标签栏；标签显示组名与线路数，窄窗口时在标签栏内横向滚动。此改动保留单组画布与原线路渲染。见 [0032](./action-orchestration-workspace/decisions/0032-state-group-tabs-and-default.md)。

2026-11-29，维护者指出 0032 的标签栏在全是按钮控件的画布页面上是唯一 tab 形态、且挤在实时预览上方，确认改为画布顶部居中悬浮的分段按钮组：白底细边框浮动投影沿用画布浮动控件质感；随后进一步确认按钮只保留组名单行、删除逐组线路数计数，高度与其他画布控件对齐（容器 30px）；实时预览上移与工具组同排，工具栏左占位器为预览保留安全区，任何画布宽度都不遮挡。tablist / roving tabindex 与默认状态组不变。见 [0033](./action-orchestration-workspace/decisions/0033-state-group-segmented-buttons.md)。

同日，维护者确认蓝图改造方向：顶部领域工具融入窗口控件行，画布铺满，预览卡固定于视口，属性卡仅按选择出现。设计契约见 [0009](./action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)，实施和实际验收状态见 [ZP-2026-0037](../tasks/done/ZP-2026-0037-blueprint-canvas-workspace.md)；方向认可不替代真实页面验收。

随后确认将右上角新增动作收进“交互蓝图 ▾”标题菜单，顶部继续只有一行，状态组选择器保持直接可见；菜单不恢复已移除的鼠标 / 触控板选择。见 [0011](./action-orchestration-workspace/decisions/0011-blueprint-title-menu.md)。

本轮进一步确认标题菜单与旁边状态组下拉采用同样的轻量入口和弹层样式，状态列表通过勾选标记表达当前项。

2026-10-05，维护者指出标题菜单与状态组下拉同构并置易被误读为面包屑、页面缺少标题锚点，且评审否决了“标题 + 左侧 ⋯ + 分隔线 + pill 选择器”的中间形态（元素碎、pill 过重）；最终确认窗口控件行改为「交互蓝图 › 状态组 ▾」面包屑靠左、⋯ 命令入口收右端。见 [0015](./action-orchestration-workspace/decisions/0015-title-breadcrumb-and-end-menu.md)。

2026-10-20，维护者实机评审认定 0015 的面包屑伪装使状态组筛选入口完全不可发现：移除「交互蓝图」页面标题（页面身份由侧栏导航选中项承担），状态组选择器升级为显性 pill（浅色底、细边框、纯组名加 caret），⋯ 命令入口保持右端不变。同轮评审进一步确认 pill 不宜挤在窗口 chrome 行，最终沉入画布视口：固定在预览卡右侧、与预览卡 header 同排组成画布上下文条，未绑定触发入口跟在其后，窗口控件行只留 ⋯。见 [0020](./action-orchestration-workspace/decisions/0020-explicit-state-group-picker.md) 与 [0021](./action-orchestration-workspace/decisions/0021-state-group-picker-canvas-context-bar.md)。

同日晚些，维护者确认 ⋯ 入口太不显眼且窗口控件行已无其他承载：命令入口改为齿轮图标直接浮动在画布右上角（白底细边框投影，层级高于按需 inspector），蓝图窗口控件行整体移除，macOS 顶部系统行只保留红绿灯与侧栏开关；inspector 顶部下移为齿轮让位，上下文条右端避让。见 [0022](./action-orchestration-workspace/decisions/0022-canvas-floating-gear-menu.md)。

2026-10-20，维护者进一步确认将状态组选择器移到齿轮左侧，采用固定宽度的小圆角矩形与线形下箭头；两控件同高、间距 8px，组成右上角浮动工具组。未绑定触发入口留在预览右侧并避让工具组，窄画布时下移。此决定替代先前的 pill 形态和预览旁选择器位置，见 [0023](./action-orchestration-workspace/decisions/0023-state-group-picker-canvas-toolbar.md)。

2026-10-21，维护者确认未绑定触发不应整排堆在预览右侧：当前状态组的未绑定触发与动作警告聚合为右下角带数量的警告按钮，点击后向上展开「待处理事项」，条目进入对应 Inspector；全部解决后入口隐藏。见 [0024](./action-orchestration-workspace/decisions/0024-canvas-pending-notices.md)。

2026-10-22，维护者指出左上角实时预览以白底卡片呈现碍眼，要求透明化；实现后随即否决该形态：预览完全透明后边界感丢失，进入蓝图第一眼无法识别左上角区域是实时预览，已把代码与文档一并撤回。见 [0025](./action-orchestration-workspace/decisions/0025-transparent-floating-preview.md)。

2026-10-22，维护者确认预览卡在保留容器身份前提下的减重形态：实心白底改为 45% 半透 surface 加背景磨砂，画布网格与经过内容以模糊色块透过卡片；边框、圆角、投影、「实时预览」标题栏与停靠 / 折叠 / 避让规则全部保留，容器身份不变。当前参考使用该磨砂预览卡。见 [0026](./action-orchestration-workspace/decisions/0026-frosted-preview-card.md)。

2026-10-12，维护者否决 ZP-2026-0121 新增的常驻触发源列表与端口连线交互，并决定先撤回、MVP 前暂缓。遮挡预览、重复圆圈、点击无反馈以及保存与撤销回归见 [复审报告](../material/reports/blueprint-port-binding-decision-review-2026-10-12.md)。当前参考继续使用原图示、线路试演与 Inspector 绑定；这次端口实现不属于已认可页面，未来重启先按 [0019](./action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md) 验证完整原型。

2026-09-27，维护者确认控制台页头文字操作的浅色实心胶囊作为当前 UI 基调：默认 32px 高、999px 圆角、`5px 12px` 内边距。该规则覆盖属性、AI 设置、套组和当时的图片库页头操作；正文主流程按钮仍按动作语义保留主色。2026-09-29 进一步收敛为共享按钮体系：页头文字操作使用共享 ghost button 的 surface、边界、hover 和 focus 状态；页头只保留尺寸、排列和菜单展开行为的上下文规则。

## 怎样使用

先从下面选一个与任务相近的页面，在浏览器中观察真实状态，再读对应 renderer 和 CSS。参考的是信息层级、留白、密度、操作位置与交互方式；不是要求所有页面同版式，也不表示页面中的每条文案、技术字段或历史实现都已被认可。

| 任务类型 | 真实入口（`npm run dev` 后） | 重点观察 | 代码起点 |
| --- | --- | --- | --- |
| 设置、模型、连接、对象列表、表单与二级窗口 | `http://localhost:1420/?view=console&section=ai` | 分组卡片结构：模型服务 chip、模型池、模型用途；凭据存储说明收进模型服务组头的 ⓘ 信息弹层；常驻添加；停用成员与候选区分；逐模型操作；服务选择器把四条智谱 GLM 路线集中分组；候选区合并展示 GLM 推荐 ID 并标明 API / 套餐适用范围；「管理服务商」窗口的逐配置紧凑行（名称 · 模型数 · 缺 Key 提示，编辑 / 删除）与标题栏「添加模型」；模型服务 chip 与模型来源快捷编辑；认证、地址、选模连续表单 | [ai-settings-model-overview.ts](../../src/console/ai-settings-model-overview.ts)、[ai-settings-panel.ts](../../src/console/ai-settings-panel.ts)、[ai-settings-configuration-card.ts](../../src/console/ai-settings-configuration-card.ts)、[ai-settings-form-dialog.ts](../../src/console/ai-settings-form-dialog.ts)、[console-ai-settings.css](../../src/styles/console-ai-settings.css) |
| 通用设置、快捷键录入与活动间隔 | `http://localhost:1420/?view=console&section=general` | 首项导航、短分组标题、轻边界设置行、当前平台键帽、录入焦点和行内反馈、间隔滑块和帮助、窄窗口正文滚动 | [app-rendering.ts](../../src/console/app-rendering.ts)、[app-section-interactions.ts](../../src/console/app-section-interactions.ts)、[控制台设计](./control-console-ui-design.md#通用设置) |
| 创作、画布、预览与对象检查器 | `http://localhost:1420/?view=console&section=blueprint` | 全幅画布、默认进入动作最多的状态组、可水平滚动的状态组标签、自由活动组的「调整活动间隔」入口、齿轮命令菜单与待处理警告、固定预览与按需属性 | [action-workflow-workspace.ts](../../src/action-authoring/action-workflow-workspace.ts)、[action-authoring-workflow.css](../../src/styles/action-authoring-workflow.css)、[工作区设计](./action-orchestration-workspace/README.md) |
| 主桌宠运行时与右键快捷控件（浏览器参考页） | `http://localhost:1420/` | 角色可见轮廓、左右圆形动作入口、焦点与按压状态、屏幕边缘换侧、按钮命中区域；原生窗口验收使用隔离 `npm run dev:pet:agent` 实例 | [pet-stage.ts](../../src/runtime/pet-stage.ts)、[control-surface-menu.ts](../../src/pet-app/control-surface-menu.ts)、[control-surface.ts](../../src/pet-app/control-surface.ts)、[右键菜单设计](./context-menu-ui-design.md) |
| 低频系统设置与维护操作 | `http://localhost:1420/?view=console&section=advanced` | 左侧短中文分组标题、右侧轻边界设置行、诊断报告文件导出、内容结束后留白 | [app-rendering.ts](../../src/console/app-rendering.ts)、[console.css](../../src/styles/console.css)、[console-responsive.css](../../src/styles/console-responsive.css) |

AI 设置至少看空池、停用成员、同名模型多账号、搜索与来源筛选、逐模型操作、管理服务商和完整添加 / 编辑窗口；验证仅保存、保存并验证、草稿保留及删空后重建。2026-10-18 的 ZP-2026-0127 采用 OpenBitFun v1.0.6 的流程，替代旧三页导航；2026-10-19 的 ZP-2026-0131 在保留该流程与 DOM 契约的前提下把主页重构为「模型服务 / 模型池 / 默认模型」分组卡片结构（维护者要求参考 OpenBitFun 设置页的组织方式）。本机凭据存储策略和风险说明收进「模型服务」组头的 ⓘ 信息弹层，不再独立占用设置分组或卡片内容区。蓝图至少看未选择、选择 / 关闭属性、预览折叠、试演与窄窗口。视觉数据使用本机隔离 fixture，不提交凭据或个人配置。

通用设置可通过 `?view=console-smoke&scenario=blueprint-pool-small&section=general` 使用隔离数据查看，也可在同一场景的蓝图里切到自由活动组，再打开「调整活动间隔」。浏览器用于核对设置行排布、焦点、间隔说明与滚动。全局按键的实际注册、录入反馈和保存失败使用隔离桌面实例核对。

## 稳定的共同语言

- 灰白底、细边界、青绿少量强调，真实对象和控件承担层级。
- 列表按行扫读，操作贴近对象；低频操作收进菜单或二级窗口。
- 留白服务分组与阅读，不为填满窗口添加说明、卡片、标签或统计。
- 设置页、画布和陪伴窗口可以有不同密度与布局。卡片、字号、间距和圆角由对象与空间决定，不通过全局数值上限判断审美。
- 同一组件跨页面需要统一的是含义、状态与行为；页面 CSS 可以通过已提供的变量调整尺度。

## 参考的优先级

1. 本轮用户要求与后来明确接受的页面调整。
2. 本文记录的用户认可页面，加上对应 product / design 的行为边界。
3. 当前共享 token、primitive 与实际调用代码。
4. 外部调研、历史蓝图和旧截图只用于追溯，不能覆盖前面的依据。

发现真实页面与文档冲突，先核对当前行为和用户意图，再修正文档。不要为了满足旧数值门禁把已认可页面改回去；也不要把任意新提交自动当作新的风格认可。

## Playground 的职责与维护

### 可重复的真实页面场景

UI 参考页的「真实页面场景」可直接打开隔离数据的控制台，复用生产 renderer。入口为 `http://localhost:1420/?view=console-smoke&scenario=<场景>`：

| 场景 | 初始状态 |
| --- | --- |
| `suite-list` | 默认选中官方内置小 Z，另有 6 个用户套组，包含长名称和无预览样例。可切换桌宠并对照卡片菜单和短片数量 |
| `gallery-assets` | 媒体库中的用户套组图片与锁定卡片，支持搜索、来源 / 引用筛选与图片批量选择。切回内置小 Z 可核对只读浏览 |
| `gallery-clips` | 可编辑的用户套组。「玩手机」与「扑蝴蝶」共用一段短片，前者停用。从「玩手机」进入蓝图，选择内置小 Z 的同名短片并保存，可核对引用拆分和数量更新 |
| `gallery-pages` | 媒体库的三页用户图片（24/24/10），可检查分页控件边界禁用、页码选中与直跳 |
| `action-templates` | 3 个聚合模板；长名称模板含跨状态组的 3 个 usage，包含启用 / 停用 / 同 URL 素材、disabled-only 组、空池与不可解析项；用于只读浏览和隔离预览验收 |
| `blueprint-notices` | 蓝图包含未绑定触发与动作警告，检查右下角数量入口、详情弹层和 Inspector 跳转 |
| `blueprint-pool-large` | 19 个独立单图动作随机播放，各停留 5 秒后回静息，其中一项另有摸头线路 |
| `blueprint-pool-materials` | 随机池仅含一个动作，选择动作后可在属性素材网格查看 19 张内置样本 |
| `blueprint-pool-small` / `blueprint-pool-empty` | 两条随机活动分支，以及切换到自由活动后查看空池 |
| `assistant-skills` | 39 个 Skill（内置 2、导入 1 含诊断失败、全局 36）：标题右侧计数、来源开关实时收敛计数、长列表与长名称截断 |
| `ai-empty` | 无服务，从空池进入添加模型 |
| `ai-list` | 3 个服务的模型池：无需 API Key、已保存示例 API Key、缺少 API Key；含长名称和长模型名；可打开「管理服务商」检查三种凭据状态下的服务商行 |
| `ai-overview` | 模型池总览，包含跨连接模型、排序手柄、默认项、服务商筛选、搜索和逐模型操作 |
| `ai-edit` | 从模型行直接打开完整编辑窗口 |
| `ai-models` | 经管理窗口标题栏「添加模型」复用已有服务，打开追加模型窗口，检查候选、手动添加与刷新模型 |
| `ai-single` | 单个 DeepSeek 模型，验证停用与最后一项删除 |
| `ai-accounts` | 同名服务的独立账号与同名模型，检查身份和操作目标 |
| `ai-disabled` | 已添加停用成员、失败记录与未添加候选 |
| `ai-zero-service` | 池已删空、服务和 Key 保留，检查重新添加 |

页面内正常操作，刷新恢复初始数据。套组、AI 设置、凭据与导航偏好使用每次挂载新建的内存存储；AI 连接测试和模型获取注入固定本地结果，不访问真实 provider。示例已配置连接测试成功，缺少 API Key 时失败；刷新模型返回两个示例模型。这些结果只供 UI 检查，不证明真实服务或原生文件导入导出可用。

核对内置小 Z 的只读状态时，打开 `?view=console-smoke&scenario=suite-list`，可追加 `&section=traits`、`&section=gallery` 或 `&section=blueprint` 直达对应页面。在媒体库可切到「短片」，核对片内帧、详情播放和引用动作跳转。核对同页的编辑操作时，在「我的桌宠」切换到用户套组，或直接使用 `gallery-assets`、`blueprint-notices` 等可编辑场景。

列表场景可追加 `&sidebar=expanded` 或 `&sidebar=collapsed`；窄窗口会使用真实覆盖导航。连接编辑 / 模型添加窗口优先获得焦点，忽略 sidebar 参数。`&section=gallery` 等参数可覆盖初始页面并保留同一组内存数据；未知场景回落到原有单连接 smoke 数据。三档尺寸继续用浏览器 viewport 设置，不增加产品内测试工具栏。

追加 `&theme=dark` 会在挂载前把深色偏好写入本次隔离存储，随后由生产 bootstrap / 主题订阅应用。默认使用浅色。可在该场景的「通用」页切换主题，刷新后回到 URL 指定的初值。

入口清单：[console-smoke-scenarios.ts](../../src/bootstrap/console-smoke-scenarios.ts)；数据与本地结果：[console-smoke-fixtures.ts](../../src/bootstrap/console-smoke-fixtures.ts)。只在真实验收需要时补场景。

### 应用更新的本地预览

在 `npm run dev` 的浏览器页面打开 `/?updatePreview=available`，等桌宠空闲后查看头顶短条。直接打开 `/?view=console&section=app-update&updatePreview=available` 可检查更新详情、侧栏入口和折叠提示点。此参数仅在浏览器开发态启用，使用示例版本和内存进度。「重启更新」演示任务占用时的重试提示，刷新即可重置。安装包验证走[受控更新测试通道](../ops/update-test-channel.md#验收)。

### 维护范围

`?view=playground&demo=ui-governance&frame=standalone` 是 **UI 参考入口与组件状态检查台**。它链接真实页面，色块与显示值读取当前 CSS token，仅保留小型共享控件示例。它不维护 AI 设置、聊天或控制台的第二份静态页面，也不决定产品布局。

交互蓝图的独立入口仍保留。正式 feature 位于 `src/action-authoring/`，控制台直接消费它，playground registry 提供独立审阅 adapter。Lab Blueprint、旧页面比较样板与 Wave 展示资料已退役，历史从 Git 和已完成任务查找；`?view=lab` 的冻结开发 fallback 不因此重新产品化。

维护成本按变化分配：

- 普通页面改动：验证真实页面，不要求同步制造 showcase 副本。
- 共享 token / primitive 改动：检查这里的相关状态，再检查至少一个真实消费者；只补确有复用需求的状态样本。
- 新方向尚不确定：可做临时原型，标明任务与用途；接受后接入真实页面并移除重复样板，取消后清理入口、样式与测试。
- 用户认可新的参考页面：更新本文的入口、观察点与确认日期，不增加另一套长规范。

治理与验收记录：[ZP-2026-0032](../tasks/done/ZP-2026-0032-ui-reference-refresh.md)。
