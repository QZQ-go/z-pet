# 聊天窗口 UI 设计规范

## 文档目的

这份文档沉淀聊天窗口当前长期有效的视觉、布局和交互规范，来源于已完成的 `docs/development/done/chat-window-ui-v2.md`，但不把 development 波次计划当作当前事实。

聊天窗口的产品事实来源是 `docs/product/AI桌宠聊天产品说明.md`；AI Gateway、事件和动作建议的技术边界以 `docs/architecture/ai/ai-chat-runtime-events.done.md` 等架构文档为准。本文只约束聊天窗口这个 UI surface：它如何组织信息、如何反馈状态、哪些视觉边界不应被后续改动破坏。

## 设计定位

聊天窗口不是通用 LLM 工作台，也不是 provider 设置页。它的第一屏心智应是：用户正在和当前桌宠聊天。

因此它应保持三条长期原则：

- **当前桌宠优先**：窗口标题和头像优先表达当前桌宠身份，而不是泛化的 Chat / Assistant 标题。
- **成熟聊天交互**：会话搜索、消息操作、Markdown、重试、编辑和分支切换应具备正式聊天产品的基本完整度。
- **低噪音陪伴感**：界面采用 `ui-north-star.md` 定义的轻桌面 companion surface 气质，不把聊天窗口做成后台控制台、provider 设置页或重工具面板。

## 整体布局

当前默认聊天窗口采用左侧可切换 rail、中间聊天工作区的两栏结构。左侧 rail 可在聊天记录和桌宠舞台之间切换，既保留会话管理能力，也避免右侧只放一个桌宠舞台时显得空。它与控制面板和桌宠实验室保持同一类长期工具表面，但第一屏心智更明确地落在“桌宠在窗口里陪我聊天”。

- 左侧为白色可切换 rail：顶部保留新建会话和搜索，下面用常驻的“桌宠舞台 / 聊天记录”文字 Tab 切换内容。Tab 位于两个内容面板之外，沿用原分区标题占用的一行；切换时侧栏宽度和聊天工作区边界保持稳定。展开态顶部内容需给 macOS overlay 交通灯和窗口级 toolbar 保留安全距离。
- Tab 是局部内容标题，两个选项等分整行可用宽度，文字居中且整个半栏区域可点击；保持紧凑文字与固定字重，选中项的短青绿下划线只跟随文字宽度。不增加图标、胶囊背景、通栏分隔线或重复标题，避免和上方纵向操作形成两组同等强调的导航。桌宠舞台优先给桌宠主体让空间，聊天记录保持完整可读的会话管理侧栏。
- Tab 使用 `tablist / tab / tabpanel` 语义与明确的选中态，只有当前 Tab 进入顺序焦点；左右方向键循环切换，Home / End 跳到首尾。切换直接更新面板显隐，不重建桌宠运行时或输入框，保留草稿与当前对话；重复选择当前 Tab 不再次触发显隐动作。本窗口内新建、选择对话和搜索保留当前视图选择。
- 桌宠舞台模式下，embedded stage 不应使用固定缩放值；应根据 rail 内容区的实际宽高自适应计算桌宠 frame 尺寸，让桌宠主体吃到大部分可用舞台面积，同时保持宽高约束避免动作或阴影被裁切。当前 `rail-stage` 的缩放、subject frame、offset 和 fit 状态由共享 `PetStageViewport` contract 计算后投影到 CSS 变量，聊天 CSS 只提供外部容器、背景、floor 和响应式约束，不直接拥有桌宠内部缩放事实。
- 中间为浅灰聊天工作区：顶部常驻当前桌宠头像、名称、连接和能力摘要，中部消息时间线，底部 composer。
- 左侧桌宠舞台只显示当前激活桌宠的 embedded runtime 舞台，承接 idle、thinking、emotion、action feedback、基础触摸反馈和本体右键菜单；它不展示连接 / 能力摘要，也不是动作编辑器、素材设置面板或控制台入口。
- companion stage 不提供局部三点菜单、工具按钮或控制台导航。右键入口来自桌宠本体，菜单应复用 `.pet-context-menu` 的轻量系统菜单语言，并通过聊天态 action adapter 改写动作语义，避免聊天内舞台变成第二控制面。
- 窄窗口下左侧 rail 移动到上方；历史列表可横向滚动，桌宠舞台仍在 rail 内容区内切换，避免额外底部舞台挤压 composer。
- 会话栏折叠态应零宽隐藏，不保留白色 rail、边框或动作竖栏；红绿灯旁保留窗口级 titlebar toolbar，用于展开会话栏和新建会话。

默认 `rail-stage` 聊天布局可通过 `?view=chat&chatLayout=rail-stage` 显式进入，也会作为普通 `?view=chat` 的默认解析结果。该 variant 不渲染右侧 companion stage 栏，而是把同一个 embedded companion stage 放入左侧会话栏原本承载历史列表的位置；左侧内容区由常驻的“桌宠舞台 / 聊天记录”Tab 切换。

`rail-stage` variant 仍需遵守聊天态 Presence 边界：桌宠舞台复用同一套 embedded runtime、触摸反馈和右键菜单链路，不变成动作编辑器、素材设置面板或控制台入口；会话搜索通过独立弹窗展示近期对话和搜索结果，打开、关闭或选中结果均保留原有 Tab 选择，避免查找记录意外改变侧栏视图。

旧的 `classic` 三栏布局仍保留为可显式测试的 layout variant，可通过 `?view=chat&chatLayout=classic` 进入；它不再是右键菜单打开聊天时的默认样式。

对应代码落点：

- `src/chat/pet-chat-app.ts`：聊天状态、主要 DOM view model 组装与交互绑定。
- `src/chat/pet-chat-layout.ts`：当前 `rail-stage` 默认布局 renderer、保留的 `classic` renderer，以及后续聊天布局 variant 的扩展入口。
- `src/chat/pet-chat-layout-variant.ts`：聊天布局 variant 解析，支持 `?chatLayout=classic`、`?chatLayout=rail-stage` 与本地记忆。
- `src/chat/pet-chat-companion-stage.ts`：聊天内 embedded runtime mount、`PetStageViewport` 消费、debug stage diagnostics 导出和 presence handoff ready / failed emit。
- `src/chat/pet-chat-message-rendering.ts`：消息气泡、Markdown、代码块、图片附件和消息分支控件渲染。
- `src/chat/pet-chat-composer-rendering.ts`：composer 附件草稿和模型切换菜单渲染。
- `src/styles/chat.css`：聊天窗口视觉、布局和响应式规则。
- `src/bootstrap/chat-view.ts`：`?view=chat` 的默认挂载入口。
- `src/shell/pet-chat-window.ts`：独立 Tauri 聊天窗口尺寸、最小尺寸和 `view=chat` 路由。

独立聊天窗口的默认尺寸应跟随成熟桌面聊天客户端的紧凑工作密度，而不是控制台或全屏工作区心智。默认打开约 `1040 × 640`，最小约 `760 × 560`，高分屏初始仍保持默认目标，不随大屏继续放大；窗口可 resize，建议最大约 `1080 × 780`。这组尺寸以 Cherry Studio 的 `960 × 600` 聊天密度为参考，但为桌宠舞台、舞台 frame 和动作表现保留余量；文字密度不随窗口余量同步放大。最小高度不得回落到会让 rail-stage 完整舞台进入已知 `unfit` 风险区的旧 `500px` 合同；浏览器调试或小屏 fallback 若低于完整舞台可用高度，rail-stage 应进入 compact / hidden，而不是展示被裁切的完整桌宠。

## Conversation Workspace 候选

后续聊天窗口现代化可以在不改变 companion chat 定位的前提下，引入轻量 conversation workspace 结构。它不是当前真实 UI 的完成事实；真实实现前应先进入 playground showcase 或独立 roadmap。

候选结构：

- `conversation-shell`：承接 history sidebar、message main 和可选 context pane。
- `message-list`：只负责消息时间线、Markdown、消息操作、typing / error 和流式占位。
- `composer`：承接文本、附件 tray、发送 / 停止、轻量 provider / model 摘要。
- `attachment-tray`：承接图片 / 文件 mini-card、移除、状态和能力提示。
- `artifact-preview`：先作为消息内 preview card 或右侧轻 pane，暂不做完整 IDE。
- `context-pane`：可选，用于附件详情、桌宠记忆、生成过程或 action trace；默认不常驻挤压消息区。
- `status-strip`：低噪音表达连接、route 能力、streaming、error 或当前任务状态。

这些候选只应服务当前桌宠聊天，不应把聊天窗口扩成通用 AI 工作台。RAG 管理、terminal、pipeline、skills、provider marketplace、多模型对比和 artifact IDE 都不进入聊天主层。

## 顶部区域

顶部区域只承接当前桌宠身份和连接能力摘要，不应变成设置面板。

当前稳定结构包括：

- 桌宠圆形头像；有头像图时显示图片，没有时显示名称首字 fallback。
- 桌宠名称，来自当前 AI persona 或激活套组 fallback。
- 连接摘要，例如 `AI 已配置 · 文本与 AI 动作`、`AI 已配置 · 仅文本聊天` 或 `本地模拟 · 仅文本聊天`；就绪状态不等于最近测试成功。

顶部不放 provider 表单、API key 输入、复杂诊断详情或工具面板。需要调整当前会话的连接与模型时，当前 UI 在 composer 内提供轻量 route chip；更完整的连接配置仍属于控制台 / AI 设置表面。

聊天独立窗口顶部不应展示单独的原生标题栏标题。macOS 上应保留系统交通灯按钮，但使用 overlay titlebar 和 hidden title，让聊天会话栏与聊天工作区直接铺到窗口顶部；这样窗口心智保持为“和当前桌宠聊天”，而不是一条系统标题栏上的泛化 `z-pet Chat`。

聊天窗口顶部允许使用轻量 titlebar toolbar 作为 window chrome。该 toolbar 与 `.pet-shell-titlebar-drag-region` 同属窗口层，按钮必须显式退出 Tauri drag region；它只承接折叠 / 展开、新建会话这类窗口级入口，不展示“聊天记录”标题、不承接会话列表、不做 provider 或数据库管理面板。会话搜索入口保留在展开后的会话栏中。

## 桌宠空间

2026-09-18 确认空间采用「右上角轻入口 + 独立小窗」。聊天标题行右侧放文件夹图标和“空间”，完整桌宠名称只放在空间窗口标题与入口可访问名称中；入口明确退出窗口拖动区域并位于其上方。连接能力异常摘要独占标题下方一行，不挤入操作按钮。

空间使用可移动、可关闭、可调整大小的非模态独立窗口。重复打开聚焦已有单例，最小化后恢复；可用屏幕空间足够时摆在聊天旁边，否则保持在当前屏幕工作区内。打开、关闭或轮询空间不重建聊天消息、草稿或更改聊天滚动位置，也不改变聊天宽度。返回聊天时恢复当前空间入口焦点，关闭空间不取消聊天工作。

窗口主体优先展示按修改时间倒序的文件行，包含文件名、修改时间、体积与必要的相对子目录，行内提供打开和定位。窗口正文独立滚动，标题和底部入口保持可用；加载、空、读取失败和打开失败均有明确反馈，失败时保留已读文件与重试入口。更多菜单承接刷新与空间位置，完整物理路径默认隐藏；底部提供“在 Finder / 文件管理器中打开”。文件快照最多列最近扫描到的 100 项，达到上限时数量标注“最近”，完整浏览交给系统文件管理器。

最近真实工作放在文件列表后的折叠区，保留执行结果与产物入口；普通聊天不计入。工作权限、审批和停止仍在聊天控制器中处理。聊天只保留本次工作的成果条目，不再插入整块空间浏览卡。

代码入口：`src/shell/pet-assistant-space-window.ts`、`src/bootstrap/assistant-space-view.ts`、`src/assistant/assistant-space-app.ts`、`src/styles/assistant-space.css`。实施与验证见 [ZP-2026-0048](../tasks/done/ZP-2026-0048-assistant-space-window.md)。

## 会话栏

会话栏的目标是让用户能快速回到一段陪伴记录，而不是管理数据库。

应保持：

- 紧凑标题区和圆形新建按钮。
- 本地搜索框，覆盖会话标题、预览和消息文本。
- 最近会话按更新时间排序。
- 当前会话用左侧蓝色短条和浅色选中底表示。
- 每条会话显示标题，列表保持接近控制面板侧栏的紧凑导航密度。
- 重命名 / 删除通过会话行右键菜单进入；删除必须有确认弹窗。
- 空状态文案保持轻量，不写成后台管理系统提示。

会话操作在有回复进行中时应禁用或保持不可执行，避免切换、删除或改名打断当前消息链路。

每个会话保留自己的连接与模型选择，重新打开时恢复；从会话建立分叉时继承原选择。新会话采用 AI 设置中的“新会话默认模型”，未指定时采用最近使用模型；尚未选模的旧会话也按该规则初始化一次。聊天内切换只更新当前会话与最近使用记录，不改写其他会话或显式的新会话默认设置。

会话标题的 UI 只展示标题文本，不展示 `default`、`first-user-message`、`ai-generated` 或 `user-renamed` 这类内部来源。新建空会话可以短暂使用默认标题；首条用户消息进入后，侧栏应立即显示确定性兜底标题，图片-only 消息使用图片对话类兜底。若用户在 AI 设置中配置了标题优化模型，首轮 assistant 回复完成后标题可以在后台替换为更自然的短标题；这个替换不需要 toast、错误气泡或独立状态条。用户通过菜单手动重命名后，侧栏继续只显示用户标题，后续自动标题结果必须被丢弃。

## 消息区

消息区应让文本、动作反馈和错误都保持可读且可恢复。

当前消息视觉规则：

- 用户消息靠右，使用项目蓝色强调底和白色文字。
- 桌宠消息靠左，使用白色气泡、桌宠头像和浅阴影。
- 错误消息仍作为桌宠消息出现，但使用低饱和红色背景和边框提示。
- 空会话显示居中的一句陪伴式开场。
- 回复进行中显示桌宠侧 typing 气泡：`正在想怎么回答…`。
- 普通聊天不显示助理“正在处理 / 已完成”任务卡，也不进入空间里的最近工作记录。只有真实文件操作或访问授权出现后才展示工作卡；授权处理期间保留该卡及结果入口，下一轮普通聊天清除上一轮工作卡。

当前消息交互规则：

- 消息操作栏默认隐藏，在 hover / focus-within 时出现。
- 所有消息支持复制。
- 用户消息支持编辑后重新发送，并形成新分支。
- 普通 assistant 消息支持重新生成。
- 错误 assistant 消息支持重试。
- 代码块提供独立复制按钮。
- Markdown 支持成熟聊天所需的基础可读子集：段落、强调、无序 / 有序列表、链接、inline code 和 fenced code block；不渲染未净化 HTML、图片或不安全链接。

分支对话通过 `parentId` 与 `currentMessageId` 表达。UI 只渲染当前可见链路；当同一父消息下存在多个 sibling 时，在对应消息附近显示 `上一条 / 下一条` 分支切换控件和 `n / total` 计数。切换分支不删除旧消息。

## 文件执行摘要

文件工具执行在消息流中使用一行轻量摘要，借鉴 OpenClaw 的聚合活动 disclosure：状态、工具名或操作次数放在同一行，默认收起，不重复用户原话、任务标题或完整路径，也不再使用独立的大白色任务卡片。普通聊天不产生工具摘要。

点击摘要展开紧凑记录列表，逐项显示动作、文件名和结果；点击记录可查看完整路径与备份。长列表内部滚动，长路径换行，不撑破消息列。失败在摘要上明确显示，授权范围、允许 / 拒绝按钮和生成文件的打开 / 定位仍处于主层，不被收起的记录隐藏。

原生 details 支持键盘操作。后台轮询保留展开状态；数据没有变化时不替换 DOM，有新操作时恢复同一控件的焦点，避免阅读过程被刷新打断。实现位于 `src/chat/pet-chat-assistant-controller.ts` 与 `src/styles/chat-assistant.css`。

## Composer

Composer 是发送消息和查看当前聊天链路的底部表面，不承担 provider 配置表单。

当前稳定结构包括：

- 多行 textarea。
- `Enter` 发送，`Shift+Enter` 换行，并兼容输入法 composing 状态。
- 空输入且无附件，或回复进行中时禁用发送。
- 发送按钮是圆形图标按钮，文字标签只保留给可访问性。
- 输入框内的 `+` 统一承接「添加图片 / 选择文本文件 / 选择目录」，顶部不再单独放「添加资料」。菜单向上展开，支持方向键、Home / End、Escape 关闭并返回焦点，点击外部或 Tab 离开时收起。
- 工作权限紧挨 `+`，以小盾牌和「需审批 / 完全开放」选择器呈现，不再占用顶部空间；默认低对比，完全开放使用克制的橙色表达权限状态。权限切换仍作用于当前桌宠，原有审批与持久化规则保持不变。
- 图片附件支持 PNG / JPEG / WebP，多选后在 composer 内显示缩略图、文件名、大小和移除按钮。文本文件与目录沿用桌面文件助理的选择器，把路径加入当前草稿；选择资料不等于授权读取，工作权限和任务审批仍由原有流程处理。浏览器中这两项禁用，图片入口继续可用。
- 当前模型不支持 vision、图片类型 / 数量 / 大小不符合限制或附件保存失败时，应在 composer 附近显示可恢复提示，并保留用户输入草稿。
- 当前会话的模型切换入口位于 composer toolbar 右侧，标签同时显示模型与连接名称；默认应像普通文本一样直接露出，不常驻灰底或描边，并优先完整展示标签；只有 hover、focus-visible 或菜单打开时才出现一层浅灰包裹；只有存在可切换项且没有回复进行中时才可打开菜单。

模型选择器按连接分组展示所有已保存且启用的模型，并提供“搜索模型或连接”输入；搜索匹配连接名称、模型名称和模型 ID。当前选择使用单选状态标记，支持键盘导航和确认，无匹配项时显示轻量空状态。同一模型 ID 在不同连接或账号下是独立选项，选择时一起确定连接与模型。切换保留会话历史、草稿与附件；正在回复时禁止切换。

模型切换入口是轻量文本操作，不等同于完整设置中心。涉及 API 根路径、API key、连接诊断、模型管理和请求格式 override 的表单，应继续放在 AI 设置相关界面。设置中保存、编辑或测试其他连接，不改变已有会话的选择。

所选连接被删除、模型被移除或禁用时，保留会话引用与用户输入，显示“此会话的模型已不可用，请重新选择”，在重选前阻止发送；不能自动换到另一条连接。连接未测试或上次测试失败本身不隐藏候选，也不永久阻止聊天。

如果后续引入 attachment tray 或 status strip，应保持 composer 的输入优先级：textarea、发送 / 停止和当前附件状态必须比工具入口更清晰。工具按钮应收敛为低噪音 action row，不把 Open WebUI / Cherry Studio 级工具密度搬进 `z-pet` 小窗。

## 状态反馈

当前 UI 没有独立的常驻 `runtime status` 状态条；不要把 `chat-window-ui-v2.md` 中的计划描述直接写成已经存在的表面。

当前可见状态主要落在：

- 顶部连接摘要：表达本地模拟、当前 AI 配置就绪状态，以及 `文本与 AI 动作` / `仅文本聊天` 能力，不把配置存在写成服务已测通。
- composer route chip：表达当前会话的模型和连接，并在可用时支持跨连接选择。
- 会话栏标题：表达当前会话可识别名称；默认标题、首条消息兜底标题和 AI 优化标题不使用不同徽标区分。
- typing 气泡：表达正在等待或流式回复。
- 错误消息气泡：表达脱敏错误，并提供重试入口。
- 左侧 rail companion stage：聊天窗口内舞台 ready 时优先承接 thinking presence、emoji emotion、结构化 action suggestion 和用户 touch；不可用时 AI feedback 才 fallback 到主窗口 transport。

实现中 `src/chat/pet-chat-app.ts` 仍维护 runtime status 数据，用来承接 thinking、streaming、emotion、action 和 error 等事件语义；但这些状态当前没有单独 DOM 表示。后续如果增加状态条，应保持低噪音、只展示应用级脱敏事件，并继续避免暴露 provider 原始响应。

## 视觉边界

聊天窗口沿用 `docs/design/ui-north-star.md` 的 companion conversation surface 方向：

- 背景、surface、选中态和强调色应从 shared token 与 `z-pet` 自身气质反推，不默认继承 Apple Blue。
- 窗口整体不再把分栏做成漂浮卡片；左侧 rail 应贴边白底，中间聊天工作区应是整块浅灰背景，companion stage 应作为 rail 内容区里的安静舞台出现。
- 信息层级依赖排版、间距和浅色面，而不是厚重描边或多色状态。桌宠普通回复采用无卡片背景的正文，用户消息使用淡青绿底与深色文字；错误保留独立提示面。消息不使用投影，composer 仅保留很轻的边界阴影。
- 会话栏和顶部区域可以使用轻度材质感，但不应加入装饰性渐变、纹理或大面积插画。
- 卡片、气泡、菜单和弹窗应保持紧凑，避免把聊天窗口变成大卡片堆叠页面。
- `.pet-context-menu` 视觉 primitive 服务会话行菜单、composer route menu、主桌宠右键菜单、聊天态桌宠本体右键菜单和其它明确菜单表面；companion stage 不恢复局部三点菜单或舞台工具栏。
- 交互按钮优先保持低噪音：默认透明或浅灰，hover / focus 时才出现更明确的边框、蓝色 ring 或浅蓝混合底。

聊天窗口的默认密度应接近成熟桌面聊天客户端，而不是营销页或控制台大表单。Cherry Studio 可作为密度参考，但 `z-pet` 有 embedded 桌宠舞台，因此只在窗口尺寸和舞台区域保留少量余量，不把正文、输入框和会话列表整体放大：

- 主消息文字默认约 `14px / 1.45`；消息气泡 padding 控制在约 `8px 11px`，气泡间距约 `9px`。
- 会话 rail 使用 `12px-13px` 标题和列表文字；会话标题约 `13px`；顶部动作行高约 `34px`，聊天记录行高约 `38px`，列表行之间保留约 `4px` 间隙，使历史话题列表比工具导航更宽松，但不变成大卡片列表。
- 顶部桌宠身份区是状态栏，不是页面 hero；头像约 `32px`，桌宠名约 `18px`，连接摘要约 `12px`。
- 空会话开场文案可以保留陪伴感，但不使用 hero 级字号；默认约 `24px`。
- Composer 是底部输入栏，不是大卡片；textarea 默认应呈现接近两行的高度，输入文字约 `14px / 1.4`，发送、附件和 route chip 控件约 `32px`；composer surface 可有轻微玻璃感和阴影，但不应显得像悬浮大卡片。
- 会话列表滚动条不应深色常驻；默认应隐藏或接近透明，只在 hover / focus / 滚动交互时以低对比浅灰出现。

当前 CSS 变量集中定义在 `.pet-chat-shell`，样式测试位于 `src/styles.test.ts`，其中应约束聊天窗口保持安静、可陪伴、不过度控制台化的 companion surface。

## 响应式与可读性

聊天窗口应始终优先保证消息可读：

- 桌面默认两栏布局，左侧 rail 的聊天记录宽度约束在 252-276px；桌宠舞台模式默认与聊天记录宽度对齐，让两种 rail 内容切换时边界稳定、主聊天工作区获得更多空间，同时 embedded stage 继续按 rail 内容区自适应缩放；折叠态 `.pet-chat-history` 保留在 DOM 中但宽度为 0，设置 `aria-hidden="true"` 与 `inert`，不显示背景、边框或历史动作 rail。
- 折叠态中间工作区应真正贴近窗口左侧，只通过顶部安全 padding 避开 titlebar toolbar，不通过左侧 padding 伪造透明 rail。
- 聊天态 Presence 被隐藏时，左侧 rail 内容区切回聊天记录，companion stage 不占用主聊天交互空间；后续显示动作由系统级入口、聊天态右键菜单、左侧切换按钮或 presence command 展开，不额外放出桌面主窗口。
- 窄窗口断点为 `720px`；展开态会话栏转为上方区域，会话卡片横向滚动，折叠态同样隐藏 history 区域，不能退化成顶部横向 history 条。
- 中间工作区使用 `grid-template-rows: auto minmax(0, 1fr) auto`，保证消息区在 header 与 composer 之间滚动。
- 窄窗口下 companion stage 仍在上方 rail 内容区内切换，不额外生成底部舞台行；展开态 rail 最大高度约束为 `min(360px, 42vh)`，避免 composer 被舞台遮挡。
- companion stage 不为局部工具栏、品牌区或占位标题预留顶部点击区；舞台视觉重心应落在桌宠主体、floor 和阴影上，桌宠 frame 应随 rail 内容区放大或缩小，避免桌宠主体、floor 或阴影被裁切。右键菜单应在触发点附近打开，并在窗口边界内保持可用，不遮挡 composer 到不可输入。
- 消息、会话标题、更新时间、route chip 和代码块都必须处理长文本溢出。
- 代码块应横向滚动，不应撑破消息列或窗口。
- companion stage 内的 embedded pet stage 必须服从左侧 rail 或窄窗口上方 rail 的容器尺寸，不得按固定 subject frame 宽度撑出窗口或裁切主体。窗口放大、rail 拖宽后再缩小这类组合路径必须重新计算 viewport fit；visual rect 应保持在 runtime 可用区域内，subject frame 可以因透明边界安全区局部超出但不能导致可见主体被裁切。

Tauri 独立聊天窗口当前最小尺寸由 `src/shell/pet-chat-window.ts` 控制；样式仍需要能在浏览器 `?view=chat` 和窗口尺寸变化下保持布局稳定。

## 边界与非目标

聊天窗口 UI 不负责：

- 保存或展示明文 API key、Authorization header 或 provider 原始响应。
- 绕过 runtime adapter、trigger binding、duration、fallback 或 dispatcher 直接执行桌宠动作。
- 配置 AI provider 的完整表单、模型管理、连接诊断和请求格式覆盖。
- 把 assistant 普通文本解析成情绪或动作。
- 做成通用 agent 工作台、插件中心、RAG 面板或多模型对比工作台。
- 定义聊天历史持久化 schema 或直接访问 SQL；该边界由 `ConversationStore`、聊天数据库架构和 native repository command 负责。UI 只消费 summary / preview / active session 等 typed store 结果。

聊天窗口可以展示当前能力和可恢复错误，但必须保持脱敏、用户可理解，并服务于“当前桌宠正在陪我聊天”的体验。

图片附件 UI 只表达聊天上下文，不应被设计成素材导入、图库管理或套组 authoring 入口。附件缩略图不得遮挡 textarea、发送按钮或 provider / model chip；历史消息中的图片附件应作为消息内容的一部分渲染，而不是进入全局素材库。

## 维护约定

后续修改聊天 UI 时，应先核对：

1. `docs/product/AI桌宠聊天产品说明.md`：产品定位是否仍是 companion chat。
2. `docs/design/ui-north-star.md`：视觉语言是否仍保持轻桌面 companion surface、当前桌宠优先和低噪音陪伴感。
3. `docs/design/ui-governance.md`：sidebar、history row、search input、menu、dialog、route chip、composer surface、icon button、pill action 和 branch button 是否应继续复用共享 primitive；消息气泡、Markdown、typing / error 和时间线布局是否仍保持聊天专属。
4. `src/chat/pet-chat-app.ts`、`src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-layout-variant.ts`、聊天 rendering helper 与 `src/styles/chat.css`：当前 DOM class、状态反馈和响应式实现是否仍与本文一致。
5. `docs/architecture/ai/ai-chat-runtime-events.done.md`：如果状态、动作建议或错误展示涉及事件边界，确认 UI 只消费应用级事件。

如果后续新增独立状态条、附件能力、完整设置入口或新的消息格式，应同步更新本文，避免重新回到只能阅读 development 历史计划的状态。

## 小Z异闻独立窗口

桌宠桌面态与聊天态右键菜单都提供“异闻簿”，这是异闻的唯一定位入口，聊天工作区不再保留行内快捷按钮。入口打开或聚焦独立单例 `pet-story` 窗口，普通聊天/工作保持运行。两窗关闭和取消互不接管。复用 AI 连接、人格、共享按钮和 composer，不复用日常消息与忙碌状态。当前 Demo 撤去异闻桌宠舞台及其素材/动画加载，完整窗口宽度用于剧情和交谈。

故事书以有边界的图文双栏突出《风铃镇的第一盏灯》，窄窗口上下排列，短窗口改用紧凑图文排布，让主入口首屏可达。接通页将新旅途与存档分区，已有存档按最近更新时间排序；紧凑窗口优先展示存档，键盘顺序也优先进入存档。第一篇《零点后的第七条提醒》及原存档在“第一篇与旧存档”保留。第一篇保持原有固定章节与自由对话。故事书、两篇故事和异常页均不提供页面内“关闭异闻”，也没有“收起桌宠”；用户直接关闭窗体，顶部仅保留原生窗口按钮与拖动所需空间。

风铃镇顶部常驻篇名、第一夜时段、地点与当前目标，“旅途存档 / 故事书”集中在右上角。宽度超过 760px 时，左侧阅读场景、规则见闻和 NPC 原话，右侧只有用户与小Z的交谈；一个轻边界包住两区，各自具有固定栏头和独立滚动。“当前场景 / 旅途手记”在阅读区栏头切换内容，展示地点、物品、铜币、事实、可编辑笔记及带来源的历史事件；不会把整本手记插进聊天流。人物说法与笔记不等于世界已经发生的事实。

阅读区先展示本轮最新见闻与 NPC 答复，再展示剧情插画：普通状态显示地点，刚发生的观察、物件获得、帮工、炉边夜话与正式收尾优先展示对应画面。使用完整构图，不裁掉灯具、面容或物件；短窗口缩小图片并可点击放大。人物独立显示，手记用小图库承接已见人物、持有物、观察和经历，不显示未解锁占位项。图库与正文共用左侧滚动，不改变聊天草稿或滚动位置。原生图片对话框支持 Escape、Tab 焦点限制、背景 inert 与关闭后焦点返回；图片不可用时仍可读文字和推进剧情。故事书与接通页使用仅包含初始事实的封面/开场图。

聊天区栏头提供“听听小Z的主意”，输入框上方保留两条说法建议；建议与征求意见继续走聊天理解流程。未配置 AI 的空态提示先阅读故事，配置入口留在输入区。底部独立剧情操作如“等阿澈回来”“准备睡了”“道晚安，结束这一夜”提交明确行动。按钮说明解释等待的出口或完成本篇的结果，结局状态明确没有第二天。取消、失败可重试，失败保存可重写当前结果；未保存结果时阻止关闭窗口。删除存档使用共享对话框，支持 Escape 和键盘循环。

窄窗口在“场景与手记 / 与小Z聊天”之间切换，进入或恢复旅途先呈现场景，手记继续在阅读区内切换。阅读切换保留两区滚动位置、聊天草稿和未保存的笔记。聊天或手记中产生新的见闻时，场景入口标记“新见闻”，实际打开当前场景后清除，不自动切换阅读面板。剧情操作和停止始终可达，短窗隐藏重复说明；异闻各尺寸都不显示舞台。三档核验为 1100×760、820×620、560×420（桌面窗口回退，非移动产品）。未配置 AI 可以阅读开场和存档，操作不可发送，提供配置入口。

实现见 `src/story/`、`src/bootstrap/story-view.ts`、`src/shell/pet-story-window.ts`、`src/styles/chat-story.css` 与 `src/styles/story-window.css`；产品范围见[小Z剧情体验](../product/小Z剧情体验.md)。

## 未配置与不可用状态（普通聊天）

未配置 AI 时保留聊天窗口骨架、桌宠舞台和历史；空消息区不显示“今天想聊什么？”这类可立即聊天的暗示。Composer 内显示一行简短缺项状态和“配置 AI”按钮，直接进入控制台 AI 设置。模型按钮显示“未配置模型”并禁用，菜单无推荐占位项，发送 / 重试 / 重新生成不可用。正文草稿和附件保留。

读取配置或凭据失败时提供“重试”；配置完整且必需凭据存在时恢复普通 composer。顶部摘要表达“AI 已配置”，不把 responder 已初始化等同于服务已连接。状态行复用 shared button、13px 文本与 8px gap，窄窗口允许换行，不添加独立设置卡片或 provider 表单。

低于正式最小尺寸的 `720px` 宽 / `560px` 高窗口中，未就绪状态缩减 rail-stage 主区重复 titlebar 留白并保留单行 composer toolbar，保证配置入口和发送按钮留在视口内；折叠侧栏时仍保留真正的 titlebar 安全区。
