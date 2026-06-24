# Control Console Settings UI Framework Research

> 类型：navigation research report
> 调查日期：2026-06-15
> 适用范围：为 `z-pet` 控制台整体 UI 框架、settings workspace、窄桌面窗口 fallback 和后续控制台重构提供外部参考与项目内规则草案
> 状态：research

## 结论摘要

本轮问题不是 `桌宠属性` 某个 grid 写坏了，而是控制台缺少一套稳定的 settings workspace 框架。当前现象在多个页面复现，说明局部 CSS 修补只能止血，不能防止后续页面继续脆化。

推荐把控制台从“sidebar + 任意 section 内容”升级为统一的 **desktop settings workspace**：

```text
Console shell
  -> navigation rail / compact nav
  -> workspace header / selected object summary
  -> workspace body
       -> list / detail
       -> preview / inspector
       -> row groups / disclosure
  -> status strip / diagnostics disclosure
```

核心治理点：

- 控制台必须有统一的 shell、导航、内容滚动域和窄窗口 fallback，不允许每个页面自行决定窗口缩小时如何挤压。
- 页面第一层应围绕“当前对象 + 当前任务 + 主操作”组织，而不是堆 section card。
- 窄窗口 fallback 是桌面窗口缩放保护，不是移动端产品目标；目标是可读、可操作、不重叠。
- Cherry Studio 的 Provider Settings 是最适合借鉴的 primary reference：左侧 provider list，右侧 selected detail，detail 内分 header、authentication、model list 和高级项。
- VS Code Settings Editor 适合作为“大量设置的搜索 / scope / row 化”参考。
- Open WebUI 适合作为 provider connection / models / admin settings 的大型反例和分层参考；它证明高级诊断可以存在，但不应进入普通桌面工具主层。
- Raycast Preferences / extension preferences 适合作为“配置项来自 manifest / metadata，UI 自动投影”的轻量参考。

## 当前症状

用户在 `桌宠属性` 页面缩小控制台窗口时观察到：

- sidebar 覆盖或穿插到页面头部与内容区域；
- 桌宠预览和右侧属性卡片互相挤压；
- 页面横向 / 纵向滚动边界不清楚；
- 导航、标题、预览、表单像各自独立布局，没有统一的缩放优先级。

结合当前 CSS，可推断这不是单点问题：

- `src/styles/app-shell.css` 中 `.pet-console-shell` 是两列 grid，`.pet-console-main` 独立滚动，但窄窗口后 shell 切为单列。
- `src/styles/responsive.css` 在 `max-width: 980px` 把 sidebar 变为 `position: static` 并放到主内容上方，但没有把 sidebar 降级为紧凑横向导航；完整 intro + 分组导航会占据大量垂直空间。
- `src/styles/console-traits.css` 中 `桌宠属性` 使用预览 / inspector 两列 grid，虽然 `max-width: 780px` 会改成单列，但 780-980px 的中间区间仍可能出现内容、导航和主区最小尺寸抢空间。
- 很多控制台子页面各自有 card、grid、preview、toolbar 和 field 规则，缺少统一的 workspace contract。

因此应从控制台框架层建立规则，再让各页面迁移到同一套规则。

## 调研对象与证据

### Cherry Studio

证据：

- 官方文档：[Model Service Settings](https://docs.cherry-ai.com/docs/en-us/pre-basic/settings/providers)
- 官方文档：[Custom Provider](https://docs.cherry-ai.com/docs/en-us/pre-basic/providers/zi-ding-yi-fu-wu-shang)
- 项目内源码级调查：[Cherry Studio 调查与 z-pet 演化判断](./2026-05-25-cherry-studio-research.md)
- 项目内源码级 UI 调查：[Modern AI Conversation and Settings UI Reference](./2026-06-07-modern-ai-conversation-and-settings-ui-reference.md)

可借鉴点：

- Settings 是一级入口，具体 provider 设置是 settings 内的 workspace。
- Provider 设置不是单个巨型表单，而是 `provider list + selected provider detail`。
- 左侧 list 负责搜索、选择、分组和状态扫读；右侧 detail 承接当前 provider header、认证、API host、模型列表和相关操作。
- 内建 provider 通常只要求填写 secret / API key；API 地址、模型 fetch、连接检查和自定义 provider 是按需出现。
- 模型管理是连接下的对象，不是连接表单里的长字段组。

对 `z-pet` 的判断：

- `AI 设置` 应走 Cherry Studio 的 provider workspace 范式，而不是继续把 provider、apiFormat、endpoint、diagnostics、模型覆盖和动作能力平铺在一层。
- `桌宠套组` 也可以借鉴 list/detail：左侧或上方是套组列表 / 当前套组 summary，右侧或下方是 selected suite detail、导入导出和资源状态。
- `桌宠属性` 可以借鉴 selected detail：顶部当前桌宠 summary，主体是 preview / inspector，而不是 sidebar 后面直接接一组大卡片。

不迁移：

- 不迁移 Cherry Studio 的完整 provider marketplace、多 key、批量健康检查、assistant/topic 工作台复杂度。
- 不引入 Ant Design、Redux、Electron 工作台结构。

### VS Code Settings Editor

证据：

- 官方文档：[User and workspace settings](https://code.visualstudio.com/docs/configure/settings)
- 官方文档：[User interface](https://code.visualstudio.com/docs/getstarted/userinterface)
- 官方文档：[Personalize VS Code](https://code.visualstudio.com/docs/getstarted/personalize-vscode)

可借鉴点：

- Settings Editor 是 JSON 设置的图形投影，用户也可以直接编辑 JSON；这证明 UI 可以是结构化配置的 projection，而不是每个设置手写页面。
- 设置页提供搜索、scope 切换和 row 化编辑，适合大量设置项。
- settings UI 的主任务是快速定位和修改，不是展示功能。

对 `z-pet` 的判断：

- 控制台 section metadata 应继续收敛，页面标题、说明、排序、可见性和入口文案尽量由 metadata 投影。
- 控制台应提供统一的 settings row / field row / list row 密度，而不是每页重新定义卡片外壳。
- 将来可考虑控制台内搜索，但当前更重要的是先固定 workspace 骨架。

不迁移：

- 不把 `z-pet` 控制台做成 VS Code 级全局设置搜索器。
- 不暴露 JSON 编辑作为普通用户主路径。

### Open WebUI

证据：

- 官方文档：[Connect a Provider](https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/)
- 官方文档：[OpenAI-Compatible](https://docs.openwebui.com/getting-started/quick-start/connect-a-provider/starting-with-openai-compatible/)
- 官方文档：[Direct Connections](https://docs.openwebui.com/features/chat-conversations/direct-connections/)
- 项目内源码级 UI 调查：[Modern AI Conversation and Settings UI Reference](./2026-06-07-modern-ai-conversation-and-settings-ui-reference.md)

可借鉴点：

- provider connection 的普通路径非常短：URL / Base URL、API Key，必要时填写 Model IDs / filter。
- Admin Settings 的 Connections / Models / advanced 能力证明复杂配置应分层。
- 模型 autodetect 是普通路径；手动模型列表是 fallback。

对 `z-pet` 的判断：

- `AI 设置` 主层只应展示用户能理解和修正的字段：连接名称、服务商、API Key、API 地址、默认模型、模型列表、连接状态。
- endpoint path、apiFormat、credential source、HTTP status、原始响应和 provider route 应进入高级兼容设置或诊断页。
- 诊断页可以强，但不能污染普通设置页。

不迁移：

- 不迁移 Open WebUI 的 admin 后台密度、权限模型、pipeline、RAG、database、code execution 设置。

### Raycast Preferences / Extension Preferences

证据：

- 官方文档：[Preferences API](https://developers.raycast.com/api-reference/preferences)
- 官方文档：[Manifest preference properties](https://developers.raycast.com/information/manifest)
- 官方手册：[Extensions](https://manual.raycast.com/extensions)

可借鉴点：

- extension preferences 由 manifest 定义，UI 根据 preference metadata 自动形成配置入口。
- 必填 preference 可在命令打开前要求用户补齐，避免用户进入功能后才遇到不可修正错误。
- Raycast 的偏好设置心智是轻量、可搜索、围绕 extension / command 对象。

对 `z-pet` 的判断：

- 控制台 section 和具体设置项应尽量 metadata-driven：label、description、required、secret、default、advanced、diagnostic 等属性应成为 UI 投影输入。
- 未来 Hatch、AI provider、桌宠套组导入这类能力可以用“缺少必要配置 -> 引导补齐”机制，而不是在主层常驻解释。

不迁移：

- 不把 `z-pet` 做成 command launcher。
- 不把所有设置都抽象成泛型 preferences，桌宠预览、套组资源和动作编辑仍需要领域 workspace。

## 推荐的 z-pet 控制台框架

### 1. Shell 层

控制台 shell 应成为所有 section 的稳定容器：

```text
.pet-console-shell
  .pet-console-sidebar / .pet-console-compact-nav
  .pet-console-main
    .pet-console-workspace
```

规则：

- shell 拥有窗口级 grid 和 overflow 策略。
- main 是唯一主滚动域，sidebar / compact nav 有自己的滚动或折叠策略。
- 页面内部可以有局部滚动，但必须是明确的 list、preview 或 inspector，不允许无意横向撑开。
- 所有主 workspace 子项必须 `min-width: 0`，避免 grid / flex 子项撑破容器。

### 2. Navigation 层

宽窗口：

- 左侧 sidebar 保持轻量导航。
- sidebar row 高度 32-40px。
- sidebar 可滚动，但不能覆盖主区。
- sidebar intro 只用于宽窗口。

窄窗口：

- 不建议继续把完整 sidebar 作为单列大块压在页面顶部。
- 改为 compact top nav：隐藏长说明，保留 brand / 当前 section / 分组导航。
- section 数量多时使用横向 scroll tabs 或 menu trigger，而不是把所有按钮竖向堆满第一屏。

建议断点：

| 宽度 | 导航策略 | 主区策略 |
| --- | --- | --- |
| `>= 1040px` | 左侧 sidebar | 两列 / list-detail / preview-inspector 可用 |
| `820px - 1039px` | 紧凑 sidebar 或 compact top nav | 优先 list-detail；大预览缩小 |
| `560px - 819px` | compact top nav | 单列 workspace，主操作 sticky |
| `< 560px` | 极小桌面 fallback | 只保证可读和可滚动，可降低预览高度 |

这些断点不是移动端承诺，只是可缩放桌面窗口保护。

### 3. Workspace 层

每个控制台页面必须声明 workspace lane：

| 页面 | 推荐 lane | 默认布局 |
| --- | --- | --- |
| 桌宠属性 | object detail workspace | selected pet summary + preview / inspector |
| 桌宠套组 | resource library workspace | active suite toolbar + suite row list + selected actions |
| AI 设置 | provider settings workspace | provider list + selected provider detail |
| 动作编辑 | authoring workspace | action group list + preview / inspector + coverage rows |
| 图片广场 / 图库 | asset library workspace | asset row / grid + preview detail |
| 诊断 | diagnostics workspace | export action + grouped disclosure rows |

通用结构：

```text
workspace header
  current object
  short status
  primary action row

workspace body
  list / preview / inspector / rows

low-frequency area
  disclosure / diagnostics / advanced
```

禁止：

- 页面首屏只有大标题、长说明和卡片堆。
- 每个 section 都包成独立浮动大卡片。
- 低频诊断、内部 ID、路径、协议和原始响应进入普通主层。

### 4. Content Primitive 层

应优先提升或复用以下 primitive：

- `pet-ui-list-row`：provider、model、suite、slot coverage、diagnostics summary。
- `pet-ui-field` / compact field：表单输入和只读属性。
- `pet-ui-status-strip`：连接、保存、生成、错误摘要。
- `pet-ui-disclosure`：高级设置、兼容详情、诊断。
- `pet-ui-segmented-control`：少量互斥模式，不做主导航。
- `pet-ui-icon-button`：明确工具动作，不用文字胶囊替代图标。

页面 CSS 只负责领域布局：

- preview / stage 尺寸；
- inspector / canvas / list 的 grid 比例；
- 领域状态 tone；
- 当前对象特有的空状态。

### 5. Scroll 与 Overflow 合同

所有控制台页面必须满足：

- `document.scrollingElement.scrollWidth <= clientWidth`。
- `.pet-console-main` 是主滚动域。
- sidebar / compact nav 不覆盖 `.pet-console-main`。
- preview、list、inspector 只能在自己的盒子里滚动或缩放。
- 横向滚动只允许出现在明确的 tab row / chip row / code block / table，不允许整页横向滚动。
- grid / flex 子项默认 `min-width: 0`。

### 6. 窄窗口降级优先级

窗口变窄时优先级应固定：

1. 保留当前对象和主操作。
2. 保留可修正字段。
3. 缩小或折叠预览。
4. 折叠高级设置和诊断。
5. 隐藏长说明、metadata 和低频辅助文案。
6. 极小窗口下只保留单列可滚动，不追求并排比较。

不允许：

- 导航覆盖内容。
- 预览和 inspector 硬挤到不可读。
- 按钮文字撑破按钮。
- 大卡片继续保持原始 padding / radius / shadow。

## 推荐开发路线

### Wave 0：调查与方向确认

状态：本文。

产物：

- 新增本 research。
- 更新 `docs/navigation/README.md`。
- 明确 Cherry Studio / VS Code / Open WebUI / Raycast 各自可借鉴边界。

### Wave 1：提升为设计合同

建议更新：

- `docs/design/control-console-ui-design.md`
- `docs/design/ui-governance.md`
- `docs/design/ui-agent-contract.md`

目标：

- 把控制台 settings workspace shell、compact nav、workspace lane、scroll contract 和三档 QA 写成长期设计规则。
- 明确控制台窄窗口 fallback 不是移动端产品兼容，只是桌面窗口缩放保护。

### Wave 2：Control Console Blueprint

建议在 playground 新增或收敛：

```text
?view=playground&demo=control-console-framework&frame=standalone
```

蓝图必须覆盖：

- 宽窗口 sidebar + workspace；
- 中等窗口 compact nav + list/detail；
- 小窗口 compact top nav + single column；
- 桌宠属性 object detail；
- AI 设置 provider list/detail；
- 诊断 disclosure。

### Wave 3：Shell 与 primitive 迁移

建议代码落点：

- `src/styles/app-shell.css`
- `src/styles/ui-primitives.css`
- `src/styles/ui-primitive-adapters.css`
- `src/styles/responsive.css`
- `src/styles/console.css`

目标：

- 统一控制台 shell 和 compact nav。
- 固定 main scroll region。
- 提升 list row / field row / status strip / disclosure 的控制台使用约束。
- 给真实控制台加三档 DOM overflow 检查。

### Wave 4：页面逐步迁移

推荐顺序：

1. `桌宠属性`：因为截图暴露最明显，且 object detail workspace 可以做样板。
2. `AI 设置`：迁移为 provider list/detail，降低内部协议暴露。
3. `桌宠套组`：迁移为 resource library workspace。
4. `动作编辑`：迁移为 authoring workspace。
5. `图库 / 图片广场 / 诊断`：按 lane 收口。

每个页面迁移都需要记录：

- 当前 lane；
- 宽 / 中 / 小三档布局；
- 主滚动域；
- 当前对象 anchor；
- 主操作位置；
- 高级 / 诊断如何降级。

## 验收建议

沿用现有 UI governance 三档：

- `1100x760`
- `820x620`
- `560x420`

每档记录：

| 项 | 通过条件 |
| --- | --- |
| 横向 overflow | 整页无横向 overflow |
| 导航 | sidebar / compact nav 不覆盖主内容 |
| 当前对象 | 首屏能识别当前 section 或 selected object |
| 主操作 | 集中在 header / toolbar / action row |
| 内容 | list、preview、inspector 不互相重叠 |
| 低频信息 | advanced / diagnostics 默认折叠或降级 |
| 文本 | button、chip、row label 不溢出 |

建议补自动化：

- Playwright 打开控制台 standalone / dev URL。
- 读取关键 rect：nav、main、workspace header、body。
- 检查 rect overlap。
- 检查 `scrollWidth > clientWidth`。
- 检查最大字号、card-like 节点数、shadow 节点数是否超过 lane 预算。

## 待提升到长期文档的规则

如果本调查方向确认，应提升这些规则：

- `docs/design/control-console-ui-design.md`：控制台 settings workspace 总框架、导航降级、页面 lane。
- `docs/design/ui-governance.md`：shell / primitive / adapter 边界，尤其 list row、field row、status strip、disclosure。
- `docs/design/ui-agent-contract.md`：控制台 UI shape brief 增加 `scroll owner`、`compact nav behavior`、`narrow fallback`。
- `docs/development/done/2026-06-08-control-console-ui-refactor-blueprint-roadmap.md`：历史蓝图路线已经完成，真实页面迁移由 `docs/development/done/2026-06-15-control-console-framework-refactor-roadmap.md` 承接。

## 非目标

- 本文不要求本轮立即改代码。
- 本文不把外部产品视觉当成 `z-pet` 必须复刻的设计。
- 本文不引入新的 UI 框架。
- 本文不把控制台改成移动端响应式产品。
- 本文不把 AI 设置升级成 Open WebUI 级后台，也不把控制台变成 Cherry Studio 完整工作台。
