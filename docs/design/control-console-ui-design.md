# 控制面板 UI 设计参考

## 文档目的

这份文档说明独立控制面板（通过菜单里的 Settings 打开的窗口）当前采用的视觉方向和信息组织规则，避免后续继续在实现文件里反复猜测设计方向。

如果讨论里提到“控制面板”，当前默认就是指这个独立窗口，而不是右键菜单本身。

这份文档只负责控制台的视觉与信息组织，不负责偏好设置的数据结构、持久化方式或跨窗口同步策略；这些边界以 `docs/architecture/state/preferences-state.done.md` 为准。

## 参考来源

2026-09-15 维护者认可的 AI 设置、交互蓝图、快捷键 / 高级现为当前实际参考，入口与适用区域见 [ui-reference-surfaces.md](./ui-reference-surfaces.md)。按任务复用其结构与交互，旧静态 showcase 不再指导整页样式。

控制台中的 Cherry Studio、Open WebUI 等引用只覆盖 provider 设置 IA、信息密度和管理界面布局。Agent 产品、运行时、工具、权限、持久化与诊断的一级开源对标是 [ADR 0006](../KB/decisions/0006-agent-product-benchmark-baseline.md) 确认的 OpenBitFun、OpenClaw、OpenCode，不能从局部设置页参考反推整体架构。

控制面板 UI 当前首先服从 `docs/design/ui-north-star.md`。旧的 Apple-inspired `DESIGN.md` 已归档为 `docs/design/history/apple-inspired-design-reference.md`，只作为历史追溯，不再作为控制台视觉事实源。

本项目在落地时主要吸收其中这几类特征：

- **轻巧、有陪伴感的桌面创作工具**，而不是官网、后台或 provider 调试台
- 以当前桌宠、套组、资源、连接或任务为第一视觉锚点
- 更依赖 workspace header、状态行、row list、preview / inspector 和 disclosure，而不是厚重卡片和多层描边
- 强调色、状态色和 surface ladder 应从 `z-pet` 自身产品气质和 token 治理反推，不默认继承 Apple Blue

## 适用范围

这份参考当前只约束：

- 菜单中 Settings 打开的独立控制面板窗口
- 控制台内部的 summary-first 信息组织与低噪音表面语言

它不直接约束：

- 桌宠主卡片本体
- 右键菜单
- 其他未切到同一视觉语言的界面
- 偏好设置字段如何持久化
- 运行时如何消费这些配置

## 使用约定

如果后续继续调整控制面板 UI，应优先回看 `docs/design/ui-north-star.md`，再判断实现是否仍然保持 **轻桌面创作工具、summary-first、低噪音、当前对象优先** 的目标；涉及共享 token、app shell、primitive、adapter 或 playground 审阅入口时，还应同步核对 `docs/design/ui-governance.md`，确认实现仍遵守共享 UI 治理边界。若出现明显不同的新方向，应继续更新本文，而不是让实现和参考文档再次漂移。

当前还应额外保持一条长期规则：控制台是主要的长期设置表面，因此更适合承接可停留、可比较、需要分 section 的配置；如果主窗口出现局部设置面板，它也不应在定位上与控制台竞争“默认设置中心”。

独立控制台窗口应比聊天窗口略大，但不应按屏幕比例自动放成接近全屏的工作台。当前尺寸以聊天窗口 Cherry Studio 对标后的 `1040 × 640` 为下限参考，控制台默认打开约 `1180 × 720`，最小约 `960 × 600`，最大约 `1280 × 860`；高分屏或 1K / 1080p 桌面初始仍保持默认目标，不继续随可用屏幕放大。屏幕尺寸只用于小屏保护，避免窗口超过可用高度或宽度。

控制台内短暂、非阻塞的保存、失败和状态反馈应优先使用全局 toast；需要用户停留比较或持续感知的状态，仍应放回对应 section summary、表单字段或详情面板内。

## Framework Contract

控制台真实界面采用统一 desktop settings workspace，而不是 `sidebar + 任意 section markup`。长期结构为：

```text
.pet-console-shell
  .pet-shell-titlebar-drag-region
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
  dialog / toast / confirmation hosts
```

公共外壳首轮优化的实现与验收见 [ZP-2026-0033](../tasks/done/ZP-2026-0033-console-shell-refinement.md)；2026-09-27，维护者确认本轮页头操作区视觉作为当前控制台 UI 基调。

要求：

- 所有 section 使用同一套左侧导航，分组、顺序、图标与当前项保持一致；不再将蓝图或窄窗口的全局导航切成横栏。侧栏顶部保留品牌与当前套组入口。
- 窗口级导航入口按平台落在合适的 chrome：macOS 放在系统红绿灯右侧、与其垂直中心对齐并退出拖拽区域；Windows 放在与页面同色的定制顶栏左侧，与右侧窗口按钮共用一行，不叠加原生标题栏。展开 / 折叠时入口保持可见、可聚焦，侧栏设置 `aria-hidden` / `inert`；导航内容单独滚动，工具行不随侧栏内容滚动。
- 控制台侧栏默认展开并记住手动选择，普通设置、交互蓝图和内部创作子流程共用同一折叠偏好；切换页面或直接打开蓝图不自动折叠。动作创作分组中，`动作模板` 位于 `交互蓝图` 上方。
- 蓝图使用全幅画布与按需 inspector 卡。“交互蓝图 ▾”标题菜单与状态组选择器靠左融入窗口控件所在行，新增动作、重置及预览折叠收进菜单；不保留右上角主色新增按钮或额外菜单栏行（见 [0011](./action-orchestration-workspace/decisions/0011-blueprint-title-menu.md)）。侧栏展开时工具位于分隔线右侧，收起后让出红绿灯和开关的位置；保留可拖动空白，交互控件不作为窗口拖动热区。一级页面之间统一通过侧栏切换，不记录来源页面或提供历史返回按钮。
- 蓝图顶部工具区兼顾平台安全区和紧凑操作高度；画布紧接其下，不叠加独立画布工具栏行、空白行或内容上边距。缩放与重置位于画布角落，不再提供输入方式菜单；滚动平移，Ctrl/⌘＋滚动或捏合缩放。预览停靠在画布视口左上角、属性停在右上角，两者都不占布局列；预览可折叠，属性仅在选中对象时出现，初始适配不再为预览预留宽度（见 [0009](./action-orchestration-workspace/decisions/0009-canvas-first-workspace.md) 与 [0014](./action-orchestration-workspace/decisions/0014-preview-dock-top-left.md)）。
- 低于 960px 的浏览器 / 异常小窗口以临时覆盖侧栏承接导航：默认关闭，打开后主区域 inert，焦点进入当前导航项，Tab 留在导航与开关之间；Escape、点击遮罩或选择导航项收起并妥善恢复焦点。临时展开不覆盖正常窗口的偏好。
- 侧栏开关只更新 shell，不重建工作区、不停止试演、不清空表单；保留节点、手动缩放、平移和 inspector 滚动。处于自动适配模式时画布通过容器尺寸观察器适配剩余宽度；窄画布工具栏允许换行，标签不可被压没。
- 顶部开关独立于侧栏的动画布局，整个展开 / 折叠过渡中保持可见；macOS WebView 下保留工具条的独立合成层，避免移动中的侧栏短暂遮住开关。此类瞬时遮挡需以原生窗口录屏逐帧检查，浏览器静态截图不足以验收。
- 侧栏折叠偏好保存在本机 `z-pet:console-layout:v1`，不进入桌宠套组或导出包；临时覆盖状态只存在当前窗口，读取 / 写入布局偏好失败不阻塞导航。
- 动作创作分组展示 `动作模板`、`交互蓝图`；`assets`、`action-editor`、`action-create` 是内部子 route，不进入全局导航。侧栏改造与验证见 [ZP-2026-0034](../tasks/done/ZP-2026-0034-console-collapsible-navigation.md)。
- 从蓝图进入内部动作创作子 route 时，普通 workspace 页头必须提供“返回交互蓝图”，全局导航继续高亮交互蓝图。返回后恢复状态组、所选动作、缩放和局部滚动；试演保持静息。
- `.pet-console-main` 是页面主滚动域。section 内部只有 list、preview 或 inspector 这类明确区域可以拥有局部滚动。
- `.pet-console-workspace__header` 是每个 section 必选的当前对象区，使用单一页面标题和同一行的主操作；窗口较小时允许换行。不重复英文 eyebrow 和导航已说明的摘要。属性页的复制人设 / 编辑操作也由此承接，正文从统一间距开始。
- 页头文字操作和文字菜单入口统一使用轻量色块胶囊：默认 32px 高、999px 圆角、`5px 12px` 内边距，操作组间距为 8px；纯图标菜单入口使用 32×32 点击区域。`添加连接`、`复制人设`、`编辑`、`完成`、`管理套组` 与 `图片库操作` 等页头动作只通过文案和菜单行为表达语义，统一接入共享 ghost 按钮的 surface、边界、hover 和 focus 状态，不再以页面专属颜色、硬边框、齿轮图标或阴影制造视觉分叉；页头只保留尺寸、排列和菜单展开行为的上下文规则。主色按钮保留给正文主流程和对话框 footer 等需要强调的动作。窗口缩小时保留操作顺序并允许换行。
- `.pet-console-workspace__status` 是 framework-owned 状态槽；持续状态、错误、连接摘要、覆盖率或诊断摘要优先使用 `pet-ui-status-strip`、短 row 或 tag。没有持续状态时保留空 anchor，不用大块 summary card 代替。
- `.pet-console-workspace__body` 承接 section 自己的业务结构；`preview / inspector`、`list / detail`、`row group / disclosure` 只是可选模式，不能为了统一而把原本自然的全宽列表、表单或资源行硬拆成两半。
- 所有 workspace 直接子项默认 `min-width: 0`，页面级横向 overflow 视为失败。
- `1100x760` 和 `960x600` 是正式控制台窗口 QA 档位；`960px` 以下 viewport 只验证浏览器 / 异常小窗口 fallback 的可读性，不作为 MVP 产品适配承诺。

控制台迁移时应保留旧测试依赖的 section anchor，例如 `data-console-panel="<section>"`，并在兼容位置外层追加 `data-console-workspace`、header、status 和 body anchor。

## Workspace Layout Modes

Workspace lane 用来帮助 Agent 识别某个 section 的主要任务，不是强制版式模板。控制台应统一 shell、header、status、scroll owner 和窄窗口导航；页面内部布局必须服从业务对象和真实信息层级。

| Section | Lane | 推荐形态 |
| --- | --- | --- |
| `traits` | object detail workspace | 有真实预览需求时使用 selected pet summary + preview / inspector + field rows |
| `ai` | provider settings workspace | 连接管理优先使用全宽连接列表、行内摘要、编辑 / 模型管理 dialog 或折叠区；只有出现真正 selected provider detail 时才使用 list / detail |
| `suite` | resource library workspace | 右上角文字菜单承接全局套组操作 + 舞台优先的 suite gallery；卡片承接对象摘要、当前状态、切换和单卡低频菜单 |
| `blueprint` | primary action authoring workspace | 顶部标题菜单 / 状态组 + 全幅线路画布 + 固定预览卡 + 按需 inspector 卡；动作素材、行为编辑与新增动作从当前上下文进入 |
| `assets`（内部） | focused authoring child workspace | 正式路径只进入单动作素材池并返回原蓝图上下文；旧 row list 地址保留兼容 |
| `action-templates` | read-only template exhibit workspace | 舞台优先的浏览页：左侧模板浏览列（独立滚动）+ 右侧实时预览查看器；宽窗口锁定可视高度，切换模板无需滚动页面；只读理解与显式试演，不承接编辑 |
| `gallery` | asset library workspace | asset grid / row list 为主；preview detail 可作为选择后的详情、弹窗或窄窗口顺序区 |
| `advanced` | advanced maintenance workspace | 分组设置行承接快捷键、省电模式、备份导出/导入及统一诊断复制；不展示常驻日志墙 |

通用层级：

- 当前对象优先于页面说明。
- 状态摘要优先于低频诊断。
- 可修正字段优先于内部协议、路径、payload 或原始响应。
- 主操作集中在 workspace header、toolbar 或极小窗口 sticky action row。
- 低频维护信息进入 disclosure 或诊断区，不重新进入普通主层。

## Console Page Patterns

高级页「备份」沿用分组设置行，仅提供导出、导入两个入口。二级窗口复用公共 header/body/footer：导出展示数量、默认关闭的「包含 AI 凭据」及按需密码/确认密码；导入先选择文件再展示数量、凭据状态和新增保留策略。密码仅保护凭据；忙碌时禁用提交与关闭，失败保留可重试上下文。窗口内部滚动，窄窗口不隐藏底部操作；Escape、Tab 焦点循环和关闭后返回入口遵守 modal 规则。

控制台按任务从 [当前参考页面](./ui-reference-surfaces.md) 选择合适结构：AI 设置的行列表、快捷键的分组设置、交互蓝图的画布与检查器。新页面或较大重排简要说明对象、任务、布局和操作位置即可；普通修复不要求固定模板。

通用规则：

- 每个 pattern 都使用统一 framework contract：workspace header、status slot、body、主滚动域和低于正式最小宽度的覆盖侧栏 不重新发明。
- 页面首屏优先回答“用户正在操作什么对象”和“现在能做什么”，不使用介绍性 hero、功能说明卡片或概览中转页。
- Body 内部只保留真实任务需要的布局：preview / inspector、row list、toolbar、dialog、disclosure 都是工具，不是为了统一而套用的装饰。
- 视觉层级优先使用 hairline、surface ladder、合适间距和短状态文本；圆角与密度参考相近页面，按对象和空间调整，在真实窗口验收。
- 主路径动作集中在 header、toolbar、inspector action row 或极小窗口 sticky action row；危险操作和低频维护操作降权到 menu、disclosure 或确认 dialog。
- 正式 UI 不用长说明、灰字段落或多张 summary card 弥补结构不清。若用户需要读一段话才理解页面，先重排对象、状态和控件。

## Secondary Window Pattern

控制台内的二级窗口用于承接从当前 workspace 派生出来的短流程，而不是另一个完整设置中心。当前真实基准是 AI 设置中点击“新建 AI 连接”后出现的服务商选择和连接表单：用户先选择服务商，再进入紧凑表单；窗口有稳定 scrim、短 header、可滚动 body 和集中 footer action row。

适用场景：

- 新建或编辑一个有明确父对象的配置，例如 AI 连接、模型管理、资源安装前审阅、当前对象局部编辑。
- 需要短暂停留比较、选择或确认，但不值得占用控制台主 workspace。
- 需要遮罩当前页面以避免用户在半完成状态下切换上下文。

结构规则：

- 外层必须使用共享 `pet-ui-secondary-window-modal` / `pet-ui-secondary-window-modal__scrim` / `pet-ui-secondary-window` primitive；业务 class 只保留领域布局和变量覆盖。
- Header 只放短 eyebrow、对象 / 任务标题和关闭按钮，不放介绍段落、统计卡或二级导航。
- Body 是唯一主要滚动域，承接 provider 选择列表、表单、模型列表、review 内容或低频 disclosure。
- Footer 集中主操作、取消和必要的阻塞原因；主路径动作放在最右，危险或返回动作降权。
- 窄窗口 fallback 由 shared primitive 负责铺满窗口、收紧 padding；业务内容只处理自身 grid / row 折行。

禁止：

- 为每个二级窗口重新定义一套 modal / dialog / topbar / footer 外壳。
- 把二级窗口做成 section card stack、营销式介绍页或完整控制台子应用。
- 在 footer 之外散落多个同等权重的主按钮。
- 常驻展示 provider id、payload、原始响应、本机路径或其他诊断信息；这些内容进入 disclosure、诊断导出或不展示。

### Object Detail Workspace

已验证样板是 `桌宠属性`。适用于当前对象明确、需要查看和轻量编辑属性的 section，例如桌宠属性、当前套组详情、选中资源详情或模型详情。

结构：

- Header 表达当前对象类别和短状态，不做大标题 hero。
- Status slot 承接保存状态、可持续错误或对象摘要；没有持续状态时保持空 anchor。
- Body 在有真实视觉对象时使用 `preview + inspector + field rows`；没有真实预览需求时改成全宽属性行或 selected detail，不强行双栏。
- Preview 只展示当前对象本身，例如桌宠静息舞台、资源预览或模型能力摘要；它不是宣传图、缩略图墙或装饰背景。
- Inspector 优先提供读态摘要，再通过局部编辑态或 dialog 展开可修正字段。
- Inspector 字段超过一组时使用分组标题 + 轻边界设置行；当前属性 / 新增动作页保留 accent eyebrow + 短标题的 group header，叠在 hairline block 上方，block 内是 hairline 分隔的属性行；不要把全部字段平铺成无分组的单列列表。`桌宠属性` 当前分为「基本资料」（头像 / 名称 / 身份简介）和「人设与记忆」（灵魂设定 / 记忆 / 偏好）两组。`新增动作` 创建表单已复用同一分组语言：preview 列带 `Preview / 预览` group header，inspector 分「基本资料」「行为身份」「表演参数」三组 hairline block，主操作集中在 inspector 底部 footer action row。
- Inspector 主操作集中在顶部 action row，例如 `桌宠属性` 的 `复制人设` + `编辑 / 完成`；action row 横跨 preview + inspector 两列顶部并右对齐，让两列主体从同一水平线开始；不要把主操作藏进字段行末尾、伪装成字段 label 列，或只放在 inspector 列内导致左右列错位。
- Preview 列使用与 inspector 分组一致的 group header（如 `桌宠属性` 的 `Preview / 预览`），让 preview 框体与 inspector 第一个 block 顶边对齐；header 宽度跟随 stage 宽度，窄窗口断点下两者同步收缩。

视觉与交互：

- 主体可以透明或轻 surface，避免每个字段套卡片；分组 block 使用 hairline 边界和 8px 圆角的轻 surface，不算卡片。
- Preview 与 inspector 之间用间距和各自 surface 边界建立层级，不使用大阴影或额外竖向分隔线。
- 字段行保持 36px 左右的可扫读密度；长文本用稳定高度、line clamp 或编辑态 textarea，不能把主操作挤出首屏。
- 编辑态只打开当前对象的可修正字段；复制、重置、校准等低频动作进入 menu、ghost action 或 disclosure。

禁止：

- 把对象详情改成 summary card stack。
- 在 preview 旁边放与当前对象无关的说明卡。
- 为了“高级感”使用大圆角、大阴影或装饰渐变。
- 读态和编辑态同时堆满一屏，导致用户不知道当前是否正在修改。

### Provider Settings Workspace

适用于 `AI 设置`、模型管理和后续 provider 连接配置。它应像连接工作台，而不是 provider 调试台或单个巨型表单。

结构：

- Header 表达当前连接范围和主路径，例如新增连接、管理模型或测试当前连接。
- Status slot 展示连接摘要、API Key 状态、测试中 / 测试失败 / 模型不可用等用户可修正状态。
- Body 默认使用全宽连接 row list、credential section、model manager 入口和 advanced disclosure。
- 只有存在真正选中的连接详情，并且详情会持续停留供比较时，才使用 list / detail；不要并排渲染 overview 列表和重复详情列表。
- 新建连接先选择服务商，再进入连接表单；编辑已有连接直接进入连接表单。

视觉与交互：

- 连接 row 第一层只展示连接名称、服务商、Key 状态、模型数量与摘要、最近测试状态 / 模型 / 时间，以及状态驱动的主动作（开始聊天或修复连接）、测试、编辑和模型管理入口。
- API Key、API 地址、测试模型和兼容模式是可修正字段；provider id、HTTP status、credential source、原始响应和实际请求路径默认进入高级兼容设置或诊断导出。
- 模型管理作为独立对象处理，主层展示推荐模型、远端模型、手动模型、启用状态和测试模型；新会话默认模型在高级会话设置中独立选择。

禁止：

- 把所有 provider 参数平铺在主层。
- 常驻展示 payload、prompt、endpoint path、原始 response 或本机敏感路径。
- 用多张同级大卡片分别放“连接”“模型”“诊断”“兼容”，让主路径动作分散。

### AI 设置的当前流程

AI 设置沿用一个 workspace 页头，下方以「连接 / 高级设置」同级导航切换；不再叠加第二套页头。新增连接集中在连接页右上角，不使用悬浮加号。

连接列表共用一个 hairline 边界，每行展示名称、必要的服务商区别、凭据短状态、模型数量与简短摘要，以及最近测试的状态、模型和时间。名称与服务商相同时只显示一次。所有连接平等展示，不设置激活排序、强调底或「使用中」标签。测试与编辑为行内操作，模型区域提供管理模型入口；概览与删除进入更多菜单。凭据已保存不等于连接已验证；无需 / 可选密钥的本地服务不能误报「缺少 Key」。

连接行的主动作按当前状态回答“能不能聊、下一步做什么”（ZP-2026-0091）：可聊天状态（未验证 / 已验证 / 凭据不可读）显示「开始聊天」，缺 Key 显示「填写 API Key」，智谱端点与所选服务模式不符显示「修复地址」并就地给出两行内的地址错误说明，最近测试失败显示「修复连接」并展示来自统一失败契约的修复方向。修复动作进入编辑表单并直接聚焦可修正字段（Key 输入、API 地址、测试模型或高级兼容设置）；「开始聊天」主动作与更多菜单均传递所点击连接的显式意图，进入该连接的空会话或限定选模，成功后更新会话与最近使用，不改固定默认或标题模型（[ZP-2026-0114](../tasks/done/ZP-2026-0114-connection-scoped-chat-entry.md) 修订原“只打开窗口”语义）。原聊天忙碌或有未发送输入时保留并提示重试，目标不可用时明确阻断；普通桌宠 / 托盘入口仍恢复当前会话。更多菜单的删除项明确为「删除并清除本机 Key」，删除确认框继续提供保留本机 Key 的选项与保留原因。

新增服务商首屏只呈现推荐服务短列表，完整目录通过搜索或「更多服务」进入（ZP-2026-0091）。搜索索引覆盖服务名、服务说明、推荐 / 默认模型、认证方式和本地 / 云端 / 自定义标签，不包含 provider id 或 preset id；搜索时收起入口让位给过滤结果。展开后的完整目录仍按云端、本地、自定义分组，整行可选择。服务介绍、推荐模型标签和文档链接不占据每个候选行；服务文档留在选定服务后的表单。选定服务后聚焦凭据或连接名称，兼容字段默认折叠。测试模型的候选自带分组，不额外重复推荐模型长句；刷新结果只在实际发生后显示。模型管理先显示已启用模型，推荐、远端发现和手动添加合并在「添加模型」折叠区；模型元数据和协议覆盖放在单模型高级设置。

高级设置按用户行为呈现紧凑设置行。当前「会话 / 自动命名」用一个按连接分组的模型选择器承接关闭与模型选择；未配置时以首条消息命名，并明确选择模型会为每次新会话增加一次调用。该设置独立于当前聊天模型，不增加额外状态卡或说明页。

二级窗口沿用 shared primitive，通过变量使用 720px 最大宽度、10px 圆角、16px body padding 和 34px 输入框；窄窗口保持 body 滚动、footer 可操作。搜索及表单入口获得焦点，Tab 限制在二级窗口内，取消后返回连接操作入口。

连接表单的服务商、自定义兼容服务的认证方式、连接级兼容模式（请求格式）已采用共享紧凑选择菜单；隐藏原生 select 只承接值与 change 链路，可见触发器关联字段 label 和帮助文本，并同步禁用状态。菜单根据二级窗口 body 的可用空间向上展开或限高；方向键 / Home / End、Enter / Space、Escape / Tab、外点关闭与外部滚动收起沿用共享行为，选项列表自身滚动保持打开。重绘保留高级兼容设置展开、body 滚动和新触发器焦点；同一连接按原规则临时保留未保存 Key，切换服务商继续清理旧 Key。该切片不包括默认聊天模型、自动命名模型或每模型兼容模式，后续范围与验收见 [ZP-2026-0108](../tasks/doing/ZP-2026-0108-native-select-menu-unification.md)。

同一表单内切换模型或刷新模型发现结果时，保留尚未保存的密钥输入；密钥只临时回填输入框，不进入可序列化草稿或 HTML 属性。更多菜单支持方向键、Home / End 与 Escape 返回触发按钮。

### 助理 Skill

已注册 Skill 使用共享边界的行列表。是否扫描外部来源只由来源区的总开关控制；行背景保持中性，名称、`$name` 调用标识、来源和诊断在同一标题行，说明文字保持紧凑。

不为单个 Skill 提供持久化的调用模式选择器。启用来源后，发现且诊断通过的 Skill 默认进入助理上下文；用户需要指定某个工作流时，在消息中使用 `$skill-name` 即可。正常项省略「可用」及空的状态行；缺失依赖、格式错误、同名冲突等异常仍显示原因并保持不可加载。

### Resource Library Workspace

适用于 `桌宠套组`、图片库和本机资源管理。它应像资源管理器，而不是营销式展示页。

结构：

- Header 或 toolbar 表达当前 active suite、导入 / 导出 / 安装等主操作。
- Status slot 展示当前使用状态、缺失素材、估算体积失败或导入错误。
- Body 以 row list、asset grid 或 resource table 为主；详情区只在选择对象后用于真实预览、比较或修复。
- 套组行保持固定预览列、主内容列和操作列；图库可用 grid，但仍要保留使用状态、锁定状态和当前套组关系。

禁止：

- 回到小竖卡营销网格。
- 把套组或资源详情做成卡片套卡片。
- 用缩略图轮播、contact sheet 或大展示舞台取代可扫读的资源行。

### 桌宠图片容器

桌宠属性、套组和图片库共用 `pet-console-image-preview` 外观：浅灰 `--pet-ui-surface-soft` 底、轻边界和共享控件圆角，不用渐变或外部阴影。更多按钮统一在图片区右上角，复用菜单按钮的 hover、展开和键盘焦点反馈；图片完整居中显示，不能靠额外放大溢出容器。

三处保留各自的用途和尺度：属性页使用大预览及分割线编辑层；套组保留纵向图片区与下方白色信息区，外框承接边界，不重复添加内框；图片库使用正方形缩略图、下方名称与左上角锁定状态。套组的切换操作留在信息区底部，当前套组保留与其他卡片对齐的操作区，以禁用的「正在使用」对应其他卡片的「切换」。

### Authoring Workspace

适用于 `动作编辑`、Hatch 和素材生成 / 审阅这类创作任务。它应呈现任务、预览、覆盖率和下一步，而不是大表单。

结构：

- Header / toolbar 承接任务名称、阶段和主操作。
- Status slot 展示生成中、失败、等待审阅、覆盖率或安装状态。
- Body 优先使用 task toolbar + canvas / preview + inspector + coverage rows；空间不足时顺序折为单列。
- Action group、slot coverage、素材 picker 和安装前 review 都应保持 row / inspector 密度，避免卡片墙。

禁止：

- 首屏是长说明和一个生成按钮。
- 每个槽位一张大卡片并各自放主按钮。
- 把 provider job id、run folder、本机路径或 prompt 放进普通主层。

### 动作模板展览页（action-templates）

`动作模板` 是动作创作分组下的只读浏览工作区，回答“选中的动作模板具体怎么动”；交互蓝图仍是唯一动作创作一级入口，本页不承接任何编辑。页面遵守统一 framework contract 与 `.pet-console-main` 主滚动域：宽窗口（>900px）下页面锁定在主区可视高度内，不产生页面滚动，左侧浏览列（视图切换、状态组筛选、独立滚动的模板列表）承接全部模板切换，右侧查看器承接标题行、舞台、状态与播放控制行和一行注解；900px 以下折为单列并回到主滚动域，浏览列保持在上，切换操作仍无需查找。

- 当前对象是“正在查看的模板 / 动作组”：舞台是第一视觉锚点；注解行只保留一条备注与浏览上下文（节奏、当前动作组、素材来源、不可用原因与修复方向）；不使用介绍性 hero、假进度条、营销卡片墙或与浏览无关的状态行。
- 左侧视图切换使用“模板库 / 当前桌宠动作”两个标签。模板库按模板列出行并标注播放类型、默认桌宠素材状态和试演入口；当前桌宠动作按动作组列出行并携带动作组名、状态组、当前生效模板、播放语义和素材状态。缺失素材、模板失效和系统回退保留在列表中，并用可理解的状态说明，不静默借用其他动作组配置。
- 模板库素材操作收进右侧查看器控制条：“替换素材”“恢复默认”接在播放、重播、停止之后，以细分隔线与播放命令分组；左侧浏览列只保留视图切换、状态组筛选和模板列表，不铺设素材卡片或候选小图墙。当前素材名由舞台下方注解行携带（临时素材「名字」/ 默认桌宠素材 · 仅用于预览）。初始预览随模板展示默认桌宠 bundled 示例；选图后是一张页面级临时图片，跨模板、状态组筛选及浏览分区切换保留。“恢复默认”清空整页选择，各模板恢复自己的默认示例。当前桌宠动作分区使用真实素材，不显示这组素材按钮。
- “替换素材”打开的图库复用已有图库缩略图与名称搜索网格，并接入共享二级窗口；候选来自当前套组图库的全部可用图片，不按模板基础视觉槽位限制。当前选中态、空图库、搜索无结果和图片加载失败可辨识。点击图片后关闭窗口并立即重播当前模板；取消、Escape 或遮罩关闭保留原选择、当前模板和列表位置，焦点回到入口。上传由图片库管理页承接，不在弹窗内增加管理流程。
- 临时图片只作用于模板库隔离预览，停止及动作自然结束后的静息回落仍显示所选图片；切到当前桌宠动作时显示真实素材，切回模板库后恢复临时图片。离开页面、刷新或切换套组清空选择，不写入套组图库或偏好。
- 选择列表项更新选择并自动首播当前模板；播放、重播、停止仍是显式命令。loop 由预览 session 的 presence lease 心跳维持并显式停止，once 按原速回落；页面隐藏与离开即停止预览。
- 模板库中的静息类模板可以使用页面合成的预览动作组保持舞台可理解，但该合成组不出现在当前桌宠动作列表，也不改变 runtime 或套组事实；当前桌宠动作中的静息 fallback 没有可执行 applied action 时显示不可试演。
- action id、motion token、required duration 等技术事实由蓝图 Inspector 的 disclosure 承接，不进入本页。

### Advanced Maintenance Workspace

适用于 `高级`。它承接低频系统级入口和必要维护动作，不是日志墙，也不是第二个控制台。

结构：

- Header 表达高级维护范围即可，不需要概览统计。
- 复制成功 / 失败通过短 toast 反馈，无持续状态时 status slot 留空。
- Body 保留左侧短中文分组标题、右侧轻边界设置行；不重复英文 eyebrow。标题列保持紧凑，各组设置行使用一致内边距与对齐方式；窄窗口分组标题置于设置行上方。
- 快捷键只显示当前系统的组合：macOS 为 `⌘ ⌥ P`，Windows / Linux 为 `Ctrl Alt P`；使用轻边界独立键帽和完整无障碍名称，不并列展示其他平台或 Tauri 注册值。注册失败仍通过原生诊断事件排查。
- 外观组的 `界面主题` 使用共享紧凑原生选择器，仅提供浅色 / 深色；应用于所有窗口，不影响桌宠素材。保存确认后生效，失败保留旧选择并通过 toast 反馈；不另设页面主题分支。
- 性能组承接低频的 `省电模式` 开关，说明它会降低待机动画刷新率与视觉效果；使用标准次级行内开关，不把性能调节展开成独立配置表。
- 诊断行标题为 `诊断报告`，辅助文字为 `已脱敏，用于排查问题`；唯一操作为标准次级按钮 `复制诊断报告`，写入剪贴板，按钮尺度与其他设置页行内操作一致。低频细节进入报告，不常驻页面。
- 关于组以紧凑设置行展示应用版本、代码 MIT 与角色素材 CC BY-NC-SA 4.0 摘要；`打开许可证目录` 定位安装包内的完整许可文本与第三方声明，不使用首次启动弹窗或强制同意流程。

禁止：

- 常驻展示最近错误摘要、连接 trace、聊天动作 trace、局部复制按钮或原始日志。
- 重新引入高级概览页作为控制台入口。
- 把快捷键展示扩成自定义快捷键、关闭开关或前端注册器；这类能力必须先进入 App State / Preferences 与 Host Shell 边界。

诊断日志、开发 / Agent 排障摘要、AI 连接兼容详情、聊天动作 trace 和最近聊天失败摘要等低频信息不在控制台里拆成多个可见模块。当前 URL section id 继续兼容 `advanced`，用户可见导航名为 `高级`；该页可以展示当前固定的系统级显示 / 隐藏快捷键，但不提供快捷键自定义或开关。诊断区第一层也只保留一个主路径：`复制诊断报告`，将一份 JSON 脱敏诊断报告复制到剪贴板；清除、局部复制、连接诊断摘要、聊天动作摘要、最近失败摘要和已保存连接兼容摘要都不作为普通生产 UI 入口展示。控制台不再保留独立概览页，默认入口是 `桌宠属性`；AI 设置只展示连接、模型和可修正字段，不把聊天诊断日志、连接诊断详情或局部复制诊断按钮作为普通设置入口平铺出来。

AI 设置页也遵循这条 summary-first 规则：连接列表第一层展示连接名称、服务商、API Key 状态、模型数量与简短模型摘要，以及最近测试的短状态、所测模型和时间。卡片保留全宽行结构，行内提供“测试”“编辑”和“管理模型”；不展示互斥的“使用 / 使用中 / 停止使用”，不按激活状态着色或排序，也不放默认聊天模型下拉。测试记录只说明某个模型的一次历史结果，未测试或失败不构成聊天门禁。基础表情反馈来自文本聊天通用的本地生命周期与 assistant emoji 情绪路由，不作为连接卡片里的 provider / model 能力标签展示；provider tool-call / 结构化动作建议属于内部或后续高级能力，不应在普通用户设置层大面积展示。`providerId`、`apiFormat`、endpoint path、credential source、HTTP status 等技术字段应放进诊断详情或高级兼容设置，不应和普通连接字段平铺在同一主层。

AI 设置里的协议选择统一使用“兼容模式”这一用户可理解标签；只有在高级兼容设置或诊断详情中才展示 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages、Gemini GenerateContent、SDK 兼容模式等具体模式。连接测试结果也应先给“连接正常 / 缺少 API Key / 模型不可用”等普通摘要，再通过折叠诊断详情承接排障信息。

新建 AI 连接应先进入服务商选择，再进入连接表单；编辑已有连接直接进入连接表单，不要求重新选择服务商。连接表单第一层继续围绕“连接服务商”组织：连接名称、服务商、API 密钥和测试模型是主路径。“测试并保存”与“仅保存”都不切换已有会话模型。内建服务商使用默认 API 地址时，不在主表单常驻 API 地址行，也不展示实际请求路径；需要用户填写自定义 endpoint 的连接才在主层展示 API 地址输入。认证方式、默认 API 地址摘要、实际请求路径和兼容说明都属于高级兼容设置或诊断详情。

测试模型在新建 / 编辑连接表单中表现为一个选择器，候选来源可以合并当前连接模型、远端发现模型、服务商推荐模型和手动模型；打开选择器或点击刷新可以触发远端模型发现。该选择只决定用哪个模型测试连接。测试连接失败时，错误应优先回到可修正字段：API Key、API 地址、测试模型或高级兼容设置；底部按钮区只保留简短阻塞原因。

模型管理弹窗也应遵循同一规则：主层只展示当前连接名称、服务商、模型数量、推荐模型、远端模型、手动添加入口、启用模型列表和测试模型。模型级兼容模式、刷新 endpoint、错误类别等排障信息应进入“高级模型设置”“刷新诊断”或“诊断详情”，避免让用户把模型管理理解成协议路由配置。所有用户可见 API 地址都必须使用脱敏后的 API 根路径，不能展示 query、hash、Authorization token 或 provider 原始响应内容。卡片保留普通用户可理解的测试记录；完整连接测试诊断、聊天动作 trace、最近聊天失败和已保存连接兼容摘要进入统一导出的诊断日志，不在普通生产 UI 中提供技术摘要 row、折叠日志或局部复制按钮；复制动作统一由高级页的 `复制诊断报告` 承接。

AI 设置的“高级设置 / 会话”提供彼此独立的“新会话默认模型”和“自动命名”设置行。前者为空时显示“最近使用的模型”，只决定新会话或尚未选模的旧会话的初始选择；后者为空时关闭额外标题模型调用。两者都通过连接与模型共同标识候选，不改写已有会话选模，也不与连接表单的测试模型互相替代。

## Settings Workspace 结构

控制台是 `z-pet` 的长期设置中心，后续 AI 设置、模型管理和高级诊断应向 settings workspace 收敛，而不是继续扩成大表单。

推荐分层：

- Settings shell：控制台 sidebar、main scroll region、titlebar safe area 和 toast host 使用共享 app shell。
- Section metadata：设置 section 的标题、说明、排序、可见状态和入口文案应尽量由 metadata 投影，避免分散硬编码。
- Provider list / detail：连接列表和当前连接详情可以分层，但只有在存在真实“当前选中连接详情”时才使用双栏；普通连接管理默认保持全宽 row / card list，让名称、模型摘要、Key 状态、测试、模型管理和编辑动作在同一信息块中完成扫读，不设置互斥连接激活状态。
- Connection summary：第一层展示独立的凭据状态与最近测试记录，避免把“密钥已保存”“测试通过”和“当前会话正在使用”合并为同一种状态。
- Credential section：API key / password 只展示保存状态、输入和保存 / 清除动作，不回填明文 secret。
- Model manager：模型搜索、启用 / 禁用、测试模型、能力标签和手动添加应作为独立对象，而不是塞进连接表单中部；新会话默认模型属于独立会话设置。
- Advanced disclosure：endpoint path、headers、协议兼容、请求格式 override 和 provider-specific 参数默认折叠。
- Advanced maintenance panel：展示当前系统级快捷键和统一脱敏导出动作；完整连接测试诊断、最近错误、diagnostics SQLite retention 状态、兼容详情和刷新诊断进入导出物，不作为常驻 UI 展示。

可借鉴但不照搬：

- Cherry Studio 的 provider detail / authentication / model list 分层可作为结构证据，但不要复制 provider marketplace、多 key、批量同步和全量健康检查。
- Open WebUI 的 Connections / Models / Admin Settings 可作为大型后台 IA 的分层参考，但不要复制用户权限、数据库、pipeline 和服务端管理密度。
- LobeHub 的 route metadata / component map 可作为控制台 section 投影参考，但不要把大型 monorepo 包边界搬进本仓库。

反模式：

- 单个 settings 大组件承接所有设置。
- 所有 provider 参数在主层平铺。
- 普通用户设置页直接展示 `providerId`、`apiFormat`、HTTP status、credential source、原始响应和内部请求路径。
- 把诊断按钮、日志复制、局部复制入口和兼容详情放回普通设置主层，或重新引入概览作为默认中转页。

## Suite Library Surface

`桌宠套组` section 是控制台里的本机资源库表面，而不是普通字段表单或营销式展示页。当前长期形态为舞台优先的套组画廊：页面右上角文字菜单承接全局操作，例如添加默认套组、导入文件、导入目录和安装 Hatch 结果；单个套组卡片承接名称、资源摘要、套组详情、当前状态、就地切换和单卡低频菜单。

套组卡片应保持工具型资源库密度，而不是营销卡片墙。大窗口默认约三列，中等窗口两列，窄窗口单列；每张卡顶部使用静态桌宠展示舞台作为第一视觉锚点，下方按名称、来源与图片 / 动作组数量组织紧凑摘要。名称单行省略，完整名称可通过悬停或详情查看，不为短名称预留空的第二行。图库项数量、六个核心槽位的素材覆盖数量放入“套组详情”二级窗口，不在卡片上常驻显示；核心覆盖表示已配置的素材数量，不代表运行时可用性或套组质量评级。导入时间、新增动作组数量、估算体积、格式和最大边尺寸也保留在“套组详情”二级窗口。图片按外观、图库和未移除动作组的素材去重，同一资源 ID、解析地址及内置素材别名只计一次；动作组优先统计 V2 中未移除的组。估算体积、格式与尺寸只从 installed asset index 中可解析的 user asset 推导，legacy data URL 或缺失 index 时显示 `未估算大小`，不能阻塞切换、导出或删除。

单张套组卡片只保留一层细外框；图片区以极浅中性灰铺满上半区并贴合外框的顶部圆角，文字与操作区保持白底，通过内边距组织信息。两区仅靠轻微底色差区分，不加分隔线、独立预览描边或灰色渐变。当前套组通过青绿色边框和标题右侧轻量的 `当前使用` 标签识别，不把卡片整体染成强调色。预览容器负责比例、裁切与素材排布，是卡片自身的上半部分，不再形成缩进的第二层卡片。

预览区应使用静态桌宠展示舞台，而不是小缩略图轮播或 contact sheet。舞台消费当前套组的核心静息预览素材，保持纵向桌宠比例，并复用控制台内的 runtime motion layer / pet card 结构；它不接 runtime scheduler，不在列表中常驻运动，尺寸应足够看清桌宠姿态，同时仍服务资源管理器式扫读。底部操作行始终保留两个位置：左侧 `套组详情`，右侧为非当前套组的 `切换` 主操作，或当前套组禁用的 `正在使用` 状态按钮。卡片内容与操作区对齐，当前状态不改变按钮宽度。恢复默认、删除等低频或危险操作进入单卡更多菜单。

套组详情窗口限制在可见窗口高度内，长名称或较多信息通过内部滚动完整查看。打开时焦点进入详情面板，Tab / Shift+Tab 从初始焦点及首尾按钮均留在窗口内，Escape 关闭后回到对应卡片的详情入口。

## 窗口顶部

控制台窗口顶部按平台处理。macOS 上使用系统交通灯按钮 + overlay titlebar，让侧栏和主内容表面延伸到窗口最上方；Windows 使用 40px 定制顶栏，左侧导航图标、蓝图工具栏与右侧三枚窗口按钮共用一行。窗口按钮各宽 46px，右侧 138px 为固定安全区，关闭按钮触达窗口右边缘。聊天和普通设置页不再显示额外的“聊天 / 控制台”标题文字；蓝图页由自身工具栏占用标题位置。

创建参数由 `src/shell/pet-console-window.ts`、`src/shell/window-chrome-policy.ts` 和 Rust windowing 保持一致：Windows 为 `decorations: false`、原生阴影与 resize，macOS 仍为 `decorations: true` + overlay。共享 `src/shell/windows-window-chrome.ts` 承接拖拽、最小化、最大化 / 还原、关闭及状态监听，`src/styles/window-chrome.css` 负责内容高度与工具栏安全区。蓝图工具栏仍在原 DOM slot 内，以保留事件与焦点；窄窗口抽屉展开时暂时隐藏蓝图工具栏，导航和窗口按钮仍可用。自绘按钮暂不支持悬停 Snap Layout 菜单，原生验收边界见 [ZP-2026-0095](../tasks/done/ZP-2026-0095-windows-custom-titlebar.md)。
