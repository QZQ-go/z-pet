# 控制面板 UI 设计参考

## 文档目的

这份文档说明独立控制面板（通过菜单里的 Settings 打开的窗口）当前采用的视觉方向和信息组织规则，避免后续继续在实现文件里反复猜测设计方向。

如果讨论里提到“控制面板”，当前默认就是指这个独立窗口，而不是右键菜单本身。

这份文档只负责控制台的视觉与信息组织，不负责偏好设置的数据结构、持久化方式或跨窗口同步策略；这些边界以 `docs/architecture/state/preferences-state.done.md` 为准。

## 参考来源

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
  .pet-console-sidebar
  .pet-console-compact-nav[data-console-compact-nav]
  .pet-console-main[data-console-main-scroll]
    .pet-console-workspace[data-console-workspace="<section>"]
      .pet-console-workspace__header
      .pet-console-workspace__status
      .pet-console-workspace__body
  dialog / toast / confirmation hosts
```

要求：

- 宽窗口使用 sidebar，窄桌面窗口使用 compact nav；compact nav 只保留当前 section 和短导航，不展示完整 sidebar intro 或长说明。
- `.pet-console-main` 是页面主滚动域。section 内部只有 list、preview 或 inspector 这类明确区域可以拥有局部滚动。
- `.pet-console-workspace__header` 是每个 section 必选的当前对象区，承接 section 标题、短摘要和主操作。
- `.pet-console-workspace__status` 是 framework-owned 状态槽；持续状态、错误、连接摘要、覆盖率或诊断摘要优先使用 `pet-ui-status-strip`、短 row 或 tag。没有持续状态时保留空 anchor，不用大块 summary card 代替。
- `.pet-console-workspace__body` 承接 section 自己的业务结构；`preview / inspector`、`list / detail`、`row group / disclosure` 只是可选模式，不能为了统一而把原本自然的全宽列表、表单或资源行硬拆成两半。
- 所有 workspace 直接子项默认 `min-width: 0`，页面级横向 overflow 视为失败。
- `1100x760`、`820x620`、`560x420` 是固定桌面窗口 QA 档位；这些规则是缩小桌面窗口保护，不是移动端产品承诺。

控制台迁移时应保留旧测试依赖的 section anchor，例如 `data-console-panel="<section>"`，并在兼容位置外层追加 `data-console-workspace`、header、status 和 body anchor。

## Workspace Layout Modes

Workspace lane 用来帮助 Agent 识别某个 section 的主要任务，不是强制版式模板。控制台应统一 shell、header、status、scroll owner 和窄窗口导航；页面内部布局必须服从业务对象和真实信息层级。

| Section | Lane | 推荐形态 |
| --- | --- | --- |
| `traits` | object detail workspace | 有真实预览需求时使用 selected pet summary + preview / inspector + field rows |
| `ai` | provider settings workspace | 连接管理优先使用全宽连接列表、行内摘要、编辑 / 模型管理 dialog 或折叠区；只有出现真正 selected provider detail 时才使用 list / detail |
| `suite` | resource library workspace | active suite toolbar + 资源管理器式 suite row list；详情区必须服务真实比较或预览，不做装饰性第二栏 |
| `assets` | authoring workspace | action group row list 为主；preview / inspector 只在编辑具体动作组或素材时出现 |
| `gallery` | asset library workspace | asset grid / row list 为主；preview detail 可作为选择后的详情、弹窗或窄窗口顺序区 |
| `advanced` | diagnostics workspace | single export action；不展示常驻摘要、inspector 或日志墙 |

通用层级：

- 当前对象优先于页面说明。
- 状态摘要优先于低频诊断。
- 可修正字段优先于内部协议、路径、payload 或原始响应。
- 主操作集中在 workspace header、toolbar 或极小窗口 sticky action row。
- 低频维护信息进入 disclosure 或诊断区，不重新进入普通主层。

诊断日志、开发 / Agent 排障摘要、AI 连接兼容详情、聊天动作 trace 和最近聊天失败摘要等低频信息不在控制台里拆成多个可见模块。当前 URL section id 继续兼容 `advanced`，但用户可见导航名降噪为 `诊断`，避免把它理解成核心高级功能区或常驻日志墙。诊断页第一层也只保留一个主路径：`导出诊断日志`，导出一份剪贴板 JSON 脱敏诊断报告；清除、局部复制、连接诊断摘要、聊天动作摘要、最近失败摘要和已保存连接兼容摘要都不作为普通生产 UI 入口展示。控制台不再保留独立概览页，默认入口是 `桌宠属性`；AI 设置只展示连接、模型和可修正字段，不把聊天诊断日志、连接诊断详情或局部复制诊断按钮作为普通设置入口平铺出来。

AI 设置页也遵循这条 summary-first 规则：连接列表和当前连接摘要第一层只展示连接名称、服务商、默认模型、API Key 状态、模型数量和基础表情反馈。provider tool-call / 结构化动作建议属于内部或后续高级能力，不应在普通用户设置层大面积展示；`providerId`、`apiFormat`、endpoint path、credential source、HTTP status 等技术字段应放进诊断详情或高级兼容设置，不应和普通连接字段平铺在同一主层。

AI 设置里的协议选择统一使用“兼容模式”这一用户可理解标签；只有在高级兼容设置或诊断详情中才展示 OpenAI Responses、OpenAI Chat Completions、Anthropic Messages、Gemini GenerateContent、SDK 兼容模式等具体模式。连接测试结果也应先给“连接正常 / 缺少 API Key / 模型不可用”等普通摘要，再通过折叠诊断详情承接排障信息。

新建 AI 连接应先进入服务商选择，再进入连接表单；编辑已有连接直接进入连接表单，不要求重新选择服务商。连接表单第一层继续围绕“连接服务商”组织：连接名称、服务商、API 密钥和默认模型是主路径。内建服务商使用默认 API 地址时，不在主表单常驻 API 地址行，也不展示实际请求路径；需要用户填写自定义 endpoint 的连接才在主层展示 API 地址输入。认证方式、默认 API 地址摘要、实际请求路径和兼容说明都属于高级兼容设置或诊断详情。

默认模型在新建 / 编辑连接表单中表现为一个选择器，候选来源可以合并当前连接模型、远端发现模型、服务商推荐模型和手动模型；打开选择器或点击刷新可以触发远端模型发现。测试连接失败时，错误应优先回到可修正字段：API Key、API 地址、默认模型或高级兼容设置；底部按钮区只保留简短阻塞原因。

模型管理弹窗也应遵循同一规则：主层只展示当前连接名称、服务商、模型数量、推荐模型、远端模型、手动添加入口、启用模型列表和默认模型。模型级兼容模式、刷新 endpoint、错误类别等排障信息应进入“高级模型设置”“刷新诊断”或“诊断详情”，避免让用户把模型管理理解成协议路由配置。所有用户可见 API 地址都必须使用脱敏后的 API 根路径，不能展示 query、hash、Authorization token 或 provider 原始响应内容。连接测试、聊天动作 trace、最近聊天失败和已保存连接兼容摘要进入统一导出的诊断日志，不在普通生产 UI 中提供摘要 row、折叠详情或局部复制按钮；导出动作统一由诊断页的 `导出诊断日志` 承接。

## Settings Workspace 结构

控制台是 `z-pet` 的长期设置中心，后续 AI 设置、模型管理和高级诊断应向 settings workspace 收敛，而不是继续扩成大表单。

推荐分层：

- Settings shell：控制台 sidebar、main scroll region、titlebar safe area 和 toast host 使用共享 app shell。
- Section metadata：设置 section 的标题、说明、排序、可见状态和入口文案应尽量由 metadata 投影，避免分散硬编码。
- Provider list / detail：连接列表和当前连接详情可以分层，但只有在存在真实“当前选中连接详情”时才使用双栏；普通连接管理默认保持全宽 row / card list，让名称、默认模型、Key 状态、测试和启用动作在同一信息块中完成扫读。
- Connection summary：第一层只展示用户可理解状态，例如已连接、缺少 API Key、模型不可用、仅文本聊天或文本与 AI 动作。
- Credential section：API key / password 只展示保存状态、输入和保存 / 清除动作，不回填明文 secret。
- Model manager：模型搜索、启用 / 禁用、默认模型、能力标签和手动添加应作为独立对象，而不是塞进连接表单中部。
- Advanced disclosure：endpoint path、headers、协议兼容、请求格式 override 和 provider-specific 参数默认折叠。
- Diagnostics panel：只展示统一脱敏导出动作；连接测试、最近错误、diagnostics SQLite retention 状态、兼容详情和刷新诊断进入导出物，不作为常驻 UI 展示。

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

`桌宠套组` section 是控制台里的本机资源库表面，而不是普通字段表单或营销式展示页。当前长期形态为顶部紧凑 active suite summary toolbar 加下方横向 suite asset row list；导入、导出、安装 Hatch 结果等主操作集中在 toolbar，单个套组行只承接当前状态、切换和更多菜单。

套组行卡应保持资源管理器式密度：固定预览列、主内容列和操作列，避免回到小竖卡网格、hero 区或卡片套卡片。第一层信息用于扫读和比较：预览、名称、当前使用状态、图片数量、图库项数量、新增动作组数量、估算体积、来源、格式、最大边尺寸和核心素材完整度。体积、格式与尺寸只从 installed asset index 中可解析的 user asset 推导；legacy data URL 或缺失 index 时显示 `未估算大小`，不能阻塞切换、导出或删除。

预览区应使用静态桌宠展示舞台，而不是小缩略图轮播或 contact sheet。舞台消费当前套组的核心静息预览素材，保持纵向桌宠比例，并复用控制台内的 runtime motion layer / pet card 结构；它不接 runtime scheduler，不在列表中常驻运动，尺寸应足够看清桌宠姿态，同时仍服务资源管理器式扫读。

## 窗口顶部

控制台窗口顶部不应展示一条独立的原生标题栏标题。macOS 上应使用系统交通灯按钮 + overlay titlebar，让控制台自身的侧栏和主内容表面延伸到窗口最上方；这样既保留系统窗口行为，也避免 `z-pet Control Console` 这类原生标题文字破坏当前低噪音的桌面工具表面语言。

这部分的实现事实以 `src/shell/pet-console-window.ts` 为准：保留 `decorations: true`，并通过 `titleBarStyle: "overlay"`、`hiddenTitle: true` 与 `trafficLightPosition` 调整顶部观感。不要为了视觉统一而改成完全自绘交通灯按钮，除非后续同时补齐拖拽、关闭、最小化、最大化、无障碍和跨平台退化策略。
