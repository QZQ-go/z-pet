# UI Governance 设计规范

## 文档目的

这份文档沉淀当前已经落地的共享 UI 治理规则，用来连接 `docs/design/ui-north-star.md` 的产品气质与前端实现中的 token、shell、primitive 和 playground 审阅入口。

它不是新的产品界面规范，也不替代控制面板、聊天窗口、右键菜单、桌宠卡片等具体 surface 文档。它只回答一件事：当一个界面属于长期设置表面或需要复用项目基础 UI 时，应优先使用哪些共享层，哪些边界不能被误用。

## 适用范围

视觉参考与使用次序见 [ui-reference-surfaces.md](./ui-reference-surfaces.md)。共享层提供复用能力，不替代真实页面的设计判断。

当前共享 UI 治理主要适用于：

- 控制台及其内部长期设置子表面。
- 聊天窗口的 shell、sidebar、菜单、route chip、dialog、composer 基础控件和微型操作按钮。
- 套组导入与安装前审阅等工具表面；App 内 Lab 仍为冻结开发 fallback。
- 后续可能转正为用户表面的设置类窗口。
- playground 中用于检查共享控件状态的小型样本。

它不直接约束：

- 主桌宠卡片和动作运行时舞台。
- 右键菜单的 Chrome-like 紧凑系统菜单语言。
- 缩放编辑态底部 toolbar。
- 聊天消息气泡、Markdown 内容、typing / error 气泡和消息时间线布局。
- 仅用于开发诊断的 playground 信息架构，或 future-only 的调试入口。

这些 surface 可以消费共享 token，但不应被强行套入设置表面 shell 或控制台 card 语言。

## 共享层级

当前样式入口以 `src/styles.css` 为准。共享层应在具体 view 样式之前加载，响应式和 motion 覆盖保持在后面：

```text
base.css
tokens.css
app-shell.css
ui-primitives.css
ui-primitive-adapters.css
pet-speech-bubble.css
pet-stage.css
console / authoring / playground / chat view styles
responsive.css
motion-keyframes.css
window-chrome.css
```

`src/styles.css` 是这条顺序的唯一入口；`pet-stage.css` 属于桌宠域表面，`window-chrome.css` 位于最后承接宿主标题栏覆盖。具体 view sheet 的完整顺序由 `src/styles.test.ts` 的 entrypoint contract 锁定，新增或移动样式必须显式更新该契约。

`src/styles.test.ts` 已把这条顺序作为低成本契约测试。调整导入顺序时，应同步确认 cascade 是否仍符合“共享基线先定义，页面语义后补充”的原则。

## Token 规则

共享 token 的事实源是 `src/styles/tokens.css`，命名使用 `--pet-ui-*`。

当前 shared token 的项目颜色卡为：

| 语义 | Token | 当前值 | 用途 |
| --- | --- | --- | --- |
| 主背景 | `--pet-ui-bg` | `#f5f6f7` | 控制台、聊天 shell 和长期工具表面的浅灰底盘 |
| 侧栏背景 | `--pet-ui-sidebar-bg` | `#fafbfb` | 设置类 shell 侧栏和低噪音导航区 |
| Surface | `--pet-ui-surface` | `#ffffff` | 内容面、卡片和表单基础底色 |
| Strong / soft surface | `--pet-ui-surface-strong` / `--pet-ui-surface-soft` | `#eceef0` / `#f1f2f3` | hover、inset、选中弱背景和状态 chip |
| 素材舞台底 | `--pet-ui-surface-media-stage` | 默认 `var(--pet-ui-surface)`（浅色纯白，深色 `#2c302d` 比周围提亮半级） | 角色图片预览、缩略图、画布节点和聊天态桌宠舞台的统一底色；页面不再各自决定素材底 |
| 主文本 | `--pet-ui-text` | `#24262a` | 标题、正文和主要控件文本 |
| 弱文本 | `--pet-ui-text-muted` / `--pet-ui-text-subtle` | `rgba(36, 38, 42, 0.66)` / `rgba(36, 38, 42, 0.46)` | 摘要、说明和低频辅助信息 |
| 边界 | `--pet-ui-border` / `--pet-ui-border-strong` | `rgba(35, 38, 42, 0.09)` / `rgba(35, 38, 42, 0.16)` | hairline、控件边界和 selected 边界 |
| 主强调 | `--pet-ui-accent` / `--pet-ui-accent-hover` | `#177d73` / `#126f66` | 主路径、选中态、focus 和少量当前对象高亮 |
| 危险 | `--pet-ui-danger` / `--pet-ui-danger-hover` | `#9f4b43` / `#873d37` | 删除、清除等危险语义；默认低权重，确认态可加重 |

这套色卡以默认灰色桌宠的灰底气质为基础，用青绿色提供轻微生命感和项目识别度。新增 shared token 或长期 surface 不应重新引入 Apple Blue 作为默认交互色。

`tokens.css` 的独立 `:root` 块只定义系统尺度；默认主题值位于 `:root, :root[data-pet-theme="light"]`，作为基础色卡与组件之间的 canonical contract：`surface-chrome/scene/raised/hover/inset/media-stage`、`content-primary/secondary/low/disabled`、`action-primary/primary-hover/pressed/quiet-hover/selected`、`action-solid/solid-hover/solid-pressed`、`on-action`、`status-danger/success/warning`、`code-surface/code-text`、overlay / scrim、field、focus 和 shadow token（含独立的 `shadow-tooltip`）。交互透明状态可从 accent、danger 或 text 派生；但阴影与 scrim 必须使用独立暗色，不能随深色主题的亮文字翻转；on-action 也独立于内容文本色。实心图标操作（如聊天发送 / 停止）使用 `action-solid` 三档底色搭配 `on-action` 文字；`code-surface` / `code-text` 是双主题同值的深底浅字代码配对，tooltip 阴影为独立 token，不从内容色派生。页面不得为单个主题复制配色。默认浅色仍由上表基础值提供；`:root[data-pet-theme="dark"]` 提供同一 canonical key 闭集的暖中性深色值。深色中亮青绿用于文本与焦点，实心主操作使用独立的较深 `action-primary` 底色搭配白色 `on-action`，不能把亮色文本直接当作按钮底色。主题偏好在应用级保存，不写入套组或 `.zpet`。运行时仅改变根 `data-pet-theme`，`color-scheme` 限定 `#app` 子树，html / body / #app 背景保持透明；2026-10-13 的浏览器、原生九视图、透明合成和剩余 surface 验收见 [UI 架构收敛验收报告](../material/reports/ui-architecture-acceptance-2026-10-13.md)；0097.4 与 .5 已完成本轮可验收范围，正式供应商 / 备份恢复 / DComp 保持非目标。

普通 hover 使用中性 surface（优先 `--pet-ui-surface-strong`，透明控件可使用其中性混合），文字保持清楚的深色；不得用 accent 与白色 / 灰色混出灰绿底作为通用悬停反馈。这条规则覆盖按钮、可点击卡片、预设选项、菜单项、聊天快捷操作和浮动入口。表单型字段（text input / textarea / search input / select trigger）属于例外：hover 不改变底色，交互反馈由边界加深与 focus ring 承担。青绿色用于主按钮、已选中 / 成功状态及键盘焦点轮廓；hover 本身不表示选中。深色发送按钮悬停时保持白字深底，危险操作继续使用危险色。焦点可复用中性底，但须有独立可辨的轮廓。

稳定 token 语义包括：

- 背景、侧栏背景、surface、strong / soft surface。
- field 输入域底色：light 与 surface 同白，由 hairline 边框承担控件边界；dark 保持 `#252a27` 内陷（ZP-2026-0133，2026-10-21 维护者定案）。
- 主文本、弱文本、辅助文本、边框和强调色。
- danger、阴影、focus ring、focus outline。
- display / body / mono / system 字体。
- 常用 spacing、radius、motion。
- 设置表面 shell 尺寸，如控制台 sidebar 宽度、主内容 padding、聊天 sidebar 展开宽度、聊天历史栏零宽隐藏 token 和 titlebar safe top。

旧页面 token 前缀中，app shell 的 `--pet-console-*` 颜色 / 字体兼容 alias 已随 ZP-2026-0097.5 终局删除：该前缀仅剩 navigation、titlebar、stage、image-preview 等几何 token，控制台与聊天外壳颜色直连 `--pet-ui-*`；`--pet-lab-*` 仍是 lab 壳的兼容转发层。新增共享 UI 应直接引用 `--pet-ui-*`；如果保留旧前缀，应能说明它代表页面专属含义，而不是历史命名惯性。

## App Shell

设置类窗口的基础骨架由 `src/styles/app-shell.css` 承接。

当前共享 shell 包括：

- 控制台 shell、可折叠 sidebar、window toolbar、main scroll region、workspace scaffold、markup host 和 toast host。
- 聊天窗口 shell、history sidebar、workspace grid、零宽折叠状态和窗口级 titlebar toolbar 定位。
- macOS overlay titlebar 所需的顶部安全区 token。

控制台是标准长期设置表面，应完整接入共享 shell。聊天窗口只共享窗口骨架、会话栏和工作区 grid；消息区仍按 companion chat 设计文档维护。

新增长期设置窗口时，应先判断是否可以复用 app shell。只有在该窗口确实需要独立信息架构或独立交互模型时，才新增页面 shell。

真实控制台 shell 的长期 DOM 合同是：

```text
.pet-console-shell
  .pet-console-window-toolbar[data-console-window-toolbar]
  .pet-console-blueprint-titlebar (blueprint only)
    .pet-console-blueprint-toolbar[data-console-blueprint-toolbar]
  .pet-console-sidebar#pet-console-sidebar
    .pet-console-sidebar__content
  .pet-console-sidebar-scrim
  .pet-console-main[data-console-main-scroll]
    .pet-console-workspace[data-console-workspace="<section>"]
      .pet-console-workspace__header
      .pet-console-workspace__status
      .pet-console-workspace__body
```

`.pet-console-main` 是页面主滚动域；section 内部只有明确的 list、preview 或 inspector 才能拥有局部滚动。所有 workspace 直接子项默认 `min-width: 0`，页面级横向 overflow 视为失败。

控制台使用同一套可折叠 sidebar，窗口级开关始终留在顶部，macOS 避让系统红绿灯。侧栏背景与分隔线延伸至窗口顶部，透明控件层与内容区标题分开，导航内容独立滚动。所有页面默认展开并共用手动折叠偏好，进入蓝图创作不自动折叠；低于 960px 时使用临时覆盖侧栏，关闭后不占宽度。折叠只修改 shell 的布局与可访问性，不重建工作区；具体导航、焦点与返回规则见控制台规范。这个 fallback 不表示移动端产品兼容目标。

蓝图不再渲染窗口控件行内容，窗口 chrome 行只服务系统层；命令菜单为浮动在画布右上角的齿轮触发器。shell 负责红绿灯、侧栏开关和拖动区域的安全边界。状态组选择器固定在齿轮左侧，未绑定触发与动作警告由蓝图 renderer 聚合到画布视口右下角的待处理弹层。其全幅画布、固定预览卡、按需属性卡和角落状态入口属于蓝图专属布局，不提升成所有设置页面的共享样板；具体契约见 [0009](./action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)、[0011](./action-orchestration-workspace/decisions/0011-blueprint-title-menu.md)、[0023](./action-orchestration-workspace/decisions/0023-state-group-picker-canvas-toolbar.md) 与 [0024](./action-orchestration-workspace/decisions/0024-canvas-pending-notices.md)。

## Primitive 与 Adapter

基础组件基线由 `src/styles/ui-primitives.css` 承接，只放纯 `.pet-ui-*` selector。这个文件不应直接承接 `pet-console-*`、`pet-chat-*`、`pet-ai-*` 等业务 selector。

当前共享 primitive 覆盖：

- button、ghost / primary / danger button，以及 `compact`、`header-pill`、`ghost-danger` 具名变体。文字菜单入口使用 ghost button；`aria-haspopup="menu"` 且 `aria-expanded="true"` 时复用共享 hover 状态，键盘焦点继续走共享 focus-visible。三点图标入口使用下述 menu trigger，不与文字按钮叠加视觉类。
- 输入与 select 支持 `--pet-ui-control-min-height`（默认 48px）；`pet-ui-compact-controls` 为 AI 设置及同密度工具窗口提供 34px / 7px / 13px 上下文（同步覆盖 `--pet-ui-search-input-*` 密度变量），不影响其他 surface。text input、textarea、select、select-menu trigger 与 search input 的静态底色统一消费 `--pet-ui-field-bg`（light 白 / dark 内陷），页面不再各自调配底色配方。
- icon button、sidebar action、sidebar row。icon button 提供具名变体 `--quiet`（低对比入口，hover 回到主文本色）与 `--solid`（`action-solid` 实心底 + `on-action` 文字，深色主题不把亮文本当底色）；sidebar row 提供 `--quiet` 变体，收窄当前项底色。
- search input、field、text input、textarea、select、compact field。`.pet-ui-search-input` 是搜索框专用 primitive：控制台与工具弹窗的搜索框必须使用它，不再用 `.pet-ui-text-input` 充当；需要放大镜图标时使用共享图标槽 `.pet-ui-search-field` 外壳 + `.pet-ui-search-field__icon`（lucide Search，经 `src/console/search-field.ts` 的 `renderPetUiSearchFieldIcon()` 渲染），图标位置 / 尺寸 / 颜色与输入左内边距走 `--pet-ui-search-field-icon-left / -icon-size / -icon-color / -input-padding-left` 变量，页面只按密度覆盖（ZP-2026-0133）。textarea 的 `--quiet` 变体默认内嵌浅底，聚焦转为 `surface-raised` 底、强调色细边与共享 focus ring，不写死白底；滚动条保持低噪音——默认透明，仅悬停 / 聚焦且内容溢出时才显形。会触发 DOM 重渲染的文本输入必须复用 `src/text-input.ts` 的组合输入提交、焦点和选区恢复行为，避免输入法组合期间重挂节点或把光标强制移到末尾；仅同步状态且不替换输入节点的表单不需要额外重挂保护。
- list row、description list、status strip、disclosure、segmented control。
- empty state、compact empty。
- modal、dialog、secondary window、dialog header / body / footer、toast；footer 的 `actions--comfortable` 变体提供 36px 胶囊按钮的舒适密度；toast 的 action / dismiss 子元素复用共享 button，子元素样式只覆盖按钮几何参数（高度、圆角、字号、padding），不自建独立外壳。`pet-ui-secondary-window--compact` 表达已认可的紧凑二级窗口密度，业务层只覆盖宽度与内容布局。
- surface card、menu trigger、menu、`menu__item`、field feedback、tag。`pet-ui-menu-trigger` 默认是低 chrome 的三点 / 更多入口：保持稳定点击热区，但不显示常驻边框或按钮底；hover、focus-visible 和展开态才显示弱背景反馈。菜单弹层本体继续保留 surface、边界和阴影。
- 紧凑菜单、回复气泡与画布浮动工具使用 `shadow-floating`；贴近裁剪边界时至少保留 20px 安全边距。图片预览内的菜单投影不得由图片裁剪外壳截断，媒体布局与菜单溢出应分别处理。
- composer surface、borderless textarea、route chip。composer surface 的 `--subtle` 变体把默认 `shadow-soft` 收敛为更轻的 `shadow-surface`；route chip 的 `--quiet` 变体透明底，hover / 展开态才出现弱包裹，不常驻灰底或描边。
- pill action、branch button。

业务旧 class 的兼容接入放在 `src/styles/ui-primitive-adapters.css`。adapter 层可以把已有业务 selector 接入 `.pet-ui-*` 基线，但不应继续膨胀成新的业务样式中心。页面 CSS 只保留页面布局、领域语义、定位、特殊状态和响应式覆盖。

后续 shared primitive 必须满足跨 surface 复用条件，不能因为某个蓝图里出现过就进入 `ui-primitives.css`。当前可复用的 primitive 包括：

- `pet-ui-disclosure`：高级参数、诊断详情、低频说明和兼容设置。
- `pet-ui-status-strip`：连接、任务、streaming、error、route 能力等低噪音状态行。
- `pet-ui-list-row`：provider、model、slot coverage、attachment mini-row 等可扫读行密度。
- `pet-ui-description-list`：概览 / 详情弹窗的键值行（`dl > div > dt + dd`），标签列 + 值列 + 行间 hairline，窄窗口折成单列堆叠；套组详情是当前消费者，新只读信息弹窗直接复用，不再自造双列统计网格；原 AI 连接概览弹窗已随 [ZP-2026-0182](../tasks/verifying/ZP-2026-0182-ai-settings-provider-management-simplification.md) 下线。
- `pet-ui-segmented-control`：少量互斥模式或视图切换，不承接复杂业务导航；已选项也应保留独立可见的键盘焦点。
- `pet-ui-search-field`：搜索框图标槽外壳——`.pet-ui-search-field` 容器 + `.pet-ui-search-field__icon` 放大镜 + 内部 `.pet-ui-search-input`，控制台与工具弹窗搜索框的统一形态（ZP-2026-0133）。
- `pet-ui-select-menu--compact`：控制台、图库、动作编辑和模型选择等工具栏 / 行内选择器使用的紧凑下拉框基线，默认保持 30px 高、7px 圆角、轻边界和低噪音 focus ring。trigger 静态底色与 field token 一致（light 白）；hover / active / focus / 展开态只加深边界（`--pet-ui-border-strong`）并保留 `--pet-ui-focus-ring`，不铺底色，与同族 text input / search input 的 hover 行为一致（2026-10-21 维护者修订 ZP-2026-0133 的中性底配方，理由见下条）。`--quiet` 变体静态无底无框，仍保留 hover / 展开态的 `--pet-ui-surface-soft` 弱包裹；该变体面向行内状态 chip（聊天 composer 工作权限），闭合态不渲染 select caret，可展开性只由 `aria-haspopup` / `aria-expanded` 与交互态包裹表达（2026-10-22 维护者要求去掉权限 chip 上的下拉箭头）。
- `pet-ui-pagination`：结果列表浏览状态的分页控件——hairline 外框 + surface 底的整体容器，chevron 翻页 + 可点击页码（窗口化 + 省略号），当前页用共享选中色；当前消费者是图片库网格状态行，动作编辑器的 `pet-action-editor-pagination` 是历史副本，后续应迁入共享控件而不是继续分叉。
- `pet-ui-secondary-window`：控制台内部二级窗口基线，适用于新建、编辑、模型管理、安装前审阅和需要短暂停留比较的配置弹窗。它使用 modal scrim + 桌面工具窗口面板 + header / body / footer 三段结构；AI 设置中的“新建 AI 连接”服务商选择与连接表单是当前真实样板。新二级窗口应复用 `pet-ui-secondary-window-modal`、`pet-ui-secondary-window-modal__scrim`、`pet-ui-secondary-window`、`pet-ui-secondary-window__header`、`pet-ui-secondary-window__body` 和 `pet-ui-secondary-window__footer`，业务 CSS 只通过变量或领域 class 覆盖宽度、内容布局和状态。紧凑窗口使用 `pet-ui-secondary-window--compact`，不再在多个页面复制同一密度变量。

选择菜单迁移默认保留隐藏原生 select 作为状态代理，沿用原字段的 change / 保存链路；自绘触发器承担可访问名称、帮助文本、展开状态和键盘入口。`src/console/select-menu.ts` 支持方向键、Home / End、Enter / Space 选择、Escape 返回入口、Tab 离开后关闭，以及按消费者启用的外点 / 外部滚动收起；同一 controller 管理的菜单互斥，卸载或表单重绘时清理监听。选择前先关闭并恢复入口焦点，重复当前值不重复派发业务 change；长列表的键盘焦点只滚动选项列表，列表自身滚动保持打开。迁移不得把空字符串选项误作缺失值，或丢失禁用与 optgroup 语义；共享 controller 支持空值与禁用同步，`renderSelectMenu` 的选项可带 `group` 标题——连续同组选项前输出一行不可选择的 `.pet-ui-select-menu__group-label`，不参与键盘选中序列（ZP-2026-0108 Wave B2）——也可带 `disabled`（对应原生 `option[disabled]`，保留在菜单里展示但不参与点击与键盘序列，例如已失效的选中项，ZP-2026-0108 Wave D）。各 surface 保留自己的业务联动和滚动 / 重绘生命周期；控制台原生 select 的普查已随 Wave D 收口，剩余可见选择器一律走本基线，范围与验收见 [ZP-2026-0108](../tasks/done/ZP-2026-0108-native-select-menu-unification.md)。

以下内容不应直接进入 shared primitive：

- Lab canvas / inspector / task summary / slot coverage 的领域布局。
- conversation context pane、artifact preview、attachment tray 的完整业务形态。
- settings provider detail、model manager 和 diagnostics panel 的完整信息架构。
- 控制台 workspace header、window toolbar、preview / inspector、list / detail 和 section lane 布局。
- 二级窗口内部的具体业务内容，例如 provider 选择卡、模型列表、资源 review、slot coverage 或危险确认文案。

这些可以先作为 surface-specific layout 或 playground blueprint 样本存在，等跨 surface 复用边界明确后再提升。

## Playground 审阅入口

```text
http://localhost:1420/?view=playground&demo=ui-governance&frame=standalone
```

该入口现名「UI 参考」，实现位于 `src/playground/pet-playground-ui-governance-demo.ts` 与 `src/styles/playground-ui-governance.css`。它链接用户认可的 AI 设置、交互蓝图与快捷键真实页面，并提供少量共享控件状态和实时 CSS 色值。

- 色块使用 `var(--pet-ui-*)`，显示值从 computed style 读取，不维护第二份硬编码色卡。
- 样本操作只影响当前 DOM，不读取凭据、不创建连接、不持久化业务状态。
- 普通页面修改直接验证真实页面；不要求复制完整页面到 showcase。
- 修改共享层时检查受影响样本与至少一个真实消费者。二级窗口、菜单、焦点与复杂状态以真实流程为准。
- 临时原型有任务归属，接受或取消后清理重复实现。旧 Wave 展示、Lab Blueprint 与无消费者的比较页已退出当前入口，历史保留在 Git。

视觉验收与维护规则统一见 [ui-agent-contract.md](./ui-agent-contract.md) 和 [ui-reference-surfaces.md](./ui-reference-surfaces.md)。截图只作本机临时产物，不提交到 Git。

## 迁移边界

控制台内部子表面可以复用 shared card、menu、tag、field、button 等基础节奏，但仍保留各自领域结构：

- 桌宠属性保留 selected pet summary、persona draft、保存语义和属性字段（ZP-2026-0140 起为全宽单列，不再常驻预览舞台；头身分割线校准落在 `高级 → 桌宠交互`）；inspector 使用与 `高级` 一致的分组 block（group header + hairline surface rows）和顶部 action row。
- AI 设置保留连接列表、credential section、model manager 和高级诊断分层；只有存在真实选中对象详情时才使用 provider list / detail，不并排渲染 overview 列表和重复详情列表。
- 套组管理保留 active suite toolbar、资源 row list、导入 / 导出和套组状态语义。
- 动作编辑保留 action group list、preview / inspector、动作字段网格和 picker。
- 图库保留图片比例、资源 grid / row、preview detail、lock badge 和素材语义。
- 属性、套组和图库的图片容器共用控制台领域样式 `pet-console-image-preview`，提供轻边界、圆角与右上角操作位置；各页面保留比例和内容布局，菜单按钮沿用 shared primitive。该样式不改变运行时桌宠或动作创作舞台。所有素材舞台（含动作编辑舞台、动作模板详情舞台、Hatch 审阅媒体区、蓝图节点与检查器预览、素材缩略图）的底色统一消费 `--pet-ui-surface-media-stage`，页面不得再各自指定图片底。同一 token 也覆盖聊天窗口的运行时桌宠舞台（`classic` 右栏与 `rail-stage` 左栏）：舞台与相邻 rail / 工作区分界只靠容器自身 hairline，不再自带灰垫层、顶部渐隐或侧边压暗。
- 诊断区只保留统一脱敏导出动作；兼容摘要、低频细节和维护信息进入导出物，不作为常驻 UI 模块。

这些真实控制台 section 都应进入统一 workspace scaffold：workspace header 表达当前对象和主操作，status anchor 承接持续状态或空锚点，body 承接 section 自己的业务结构。Scaffold 统一不等于版式统一；各 section 不应重新发明 shell 级 padding、scroll owner、窄窗口导航或大块 summary card，也不应为了套用 lane 把自然的全宽列表或表单硬拆成两栏。

聊天窗口可以复用 sidebar、row、search input、menu、route chip、composer surface、dialog、pill action 和 branch button，但消息气泡、Markdown、代码块、typing / error 状态、消息时间线和 companion opening empty state 仍由 `chat-window-ui-design.md` 约束。消息气泡的外壳铬（填充、圆角、弧形尾巴与合并剪影描边）自 2026-11 起由 `pet-speech-bubble.css` 共享层与桌面回复气泡同源承接，页面侧只通过 `--pet-speech-bubble-*` 变量表达用户 / 桌宠 / 错误 / 编辑变体。

Lab / Hatch authoring surface 应复用 shared primitive 的基础外壳，例如 button、field、input、textarea、select、empty state、surface card、tag、list row、status strip、disclosure、dialog、toast 和 menu。Lab 页面 CSS 只保留 authoring 领域布局与特殊状态，例如 task summary、persona preview、stage progress、slot coverage、package review、credential section、canvas / inspector 分区和窄窗口 fallback。App 内 Lab 当前冻结，不要求迁移旧蓝图；未来重启须先重新确认产品范围。

Conversation workspace 和 settings workspace 属于后续现代化方向，但不自动扩大当前真实 UI scope。实现时按需探索，并明确哪些只是 surface-specific layout、哪些才是 shared primitive；不强制先建 showcase。

主桌宠、右键菜单和缩放底部 toolbar 只在确有必要时消费 token；不要把它们迁移到 app shell 或 card primitive。

## 禁止事项

- 不新增大型第三方 UI 框架来替代当前共享层。
- 不把 `ui-primitives.css` 变成业务 selector 集合。
- 不把 adapter 层当作长期业务样式文件持续追加页面布局。
- 不让页面 CSS 重新定义已经共享的按钮、表单、dialog、toast、card、menu 或 tag 基础外壳。
- 不把聊天消息区过度控制台化。
- 不把 playground 当成用户产品信息架构。
- 不把窄窗口 fallback 当成移动端产品兼容目标。

## 维护约定

后续修改长期设置表面 UI 时，应先核对：

1. `docs/design/ui-north-star.md`：整体视觉方向是否仍保持轻巧、有陪伴感的桌面创作工具气质，token 与强调色是否从 `z-pet` 自身反推。
2. 本文：该改动是否应该使用共享 token、app shell、primitive 或 adapter。
3. `docs/design/modern-desktop-tool-ui-design.md`：长期设置、authoring 或工具型窗口是否仍符合现代桌面工具的结构、密度、状态表达和窄窗口 fallback。
4. 具体 surface 文档：控制台、聊天窗口、右键菜单、桌宠卡片或缩放 toolbar 是否有独立边界。
5. `src/styles.test.ts`：是否需要补充导入顺序、共享 primitive、防回流或 playground 可读性契约。
6. `?view=playground&demo=ui-governance`：共享控件改变时是否需要补充相关状态；普通页面无需镜像样板。

如果一条规则已经稳定为长期视觉 / 交互事实，应更新 `docs/design/`；如果只是迁移路径、波次记录或临时验收清单，应留在 `docs/tasks/`。
