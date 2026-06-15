# Modern Desktop Tool UI Design

## 文档目的

这份文档补充 `docs/design/ui-north-star.md`，专门约束 `z-pet` 中长期设置、authoring 和工具型桌面窗口的现代桌面工具气质。

它不是新的第三方设计系统，也不是要求把项目改成某个品牌的克隆。它的作用是把 `getdesign.md` 样本中的可借鉴视觉规律转译成 `z-pet` 自己的 UI 判断标准，让 Agent 在调整控制台、聊天共享控件、桌宠实验室和后续工具窗口时有更具体的方向。

## 来源与取舍

本轮参考了 `getdesign.md` 中以下公开设计分析样本：

- `apple`：低噪音、浅色 / 黑色节奏、单一蓝色交互强调。
- `linear.app`：精确、克制、surface ladder、状态 badge 和产品 UI 截图作为视觉锚点。
- `raycast`：命令面板式工具 chrome、紧凑半径、hairline border、真实产品界面作为主视觉。
- `vercel`：近白画布、精细灰阶、hairline + 极轻阴影、技术标签和清晰状态色。
- `cal`：白底现代 SaaS、真实产品 UI 片段、轻灰卡片、直接清楚的表单和预约工作流表达。

这些样本主要提供视觉语言、token 和组件外壳。它们不能替代 `z-pet` 自己的产品气质和信息架构：例如桌宠实验室应该分成人设图、槽位素材、安装前审阅和配置页，这类结构必须由 `z-pet` 的 product、`ui-north-star.md` 和具体 surface 文档定义。

## 适用范围

适用：

- 控制台及其长期设置子表面。
- 桌宠实验室 / Hatch authoring surface。
- 聊天窗口的 shell、sidebar、composer 基础控件、route chip、dialog 和菜单。
- 图库详情、安装前 review、模型管理等工具型窗口或弹窗。
- playground 中用于审阅真实用户表面的静态蓝图。

不适用或只作轻量参考：

- 主桌宠卡片和动作运行时舞台。
- 右键菜单的 Chrome-like 紧凑系统菜单语言。
- 缩放编辑态底部 toolbar。
- 聊天消息气泡、Markdown 内容和消息时间线。
- 营销页式 hero、全屏品牌展示、产品发布页和大型官网 section。

## 总体气质

`z-pet` 的工具窗口应读起来像一个轻巧、可信、可长时间停留的桌面 authoring 工具，而不是营销站、provider 调试台或素材批处理器。

稳定关键词：

- 浅色为主，低噪音，少量有 `z-pet` 识别度的交互强调；不默认继承 Apple Blue。
- 信息密度适中，标题短，摘要短，状态明确。
- 用真实对象或当前任务作为视觉锚点，而不是装饰性背景。
- 分区清晰：sidebar / toolbar / inspector / canvas / task summary / review。
- chrome 精致但克制：hairline、轻灰 surface、8px 左右圆角、极轻阴影。
- 页面 CSS 只表达领域布局，不重新发明基础按钮、输入框、dialog、toast、tag 或 card。

## 可借鉴模式

### Apple（历史参考）

旧 Apple-inspired 文档已经归档，不再作为主视觉事实源。可保留的只是很小一部分纪律：

- 浅色 surface、充足留白和克制文本层级。
- UI chrome 服务内容，不喧宾夺主。

避免：

- 把桌面工具做成营销式 full-viewport hero。
- 让大标题和空白占据工具窗口的第一屏。
- 用产品发布页式文案代替可操作工作区。
- 无条件沿用单一 Apple Blue、官网 CTA、产品发布页排版或大面积黑白场景节奏。

### Linear

保留：

- 用精确的层级和状态 badge 表达进度、连接状态、任务状态。
- 使用 surface ladder 区分主背景、panel、选中态和 hover 态。
- 控制色彩预算，accent 不做装饰。

避免：

- 直接照搬 near-black marketing canvas 到整个应用。
- 让深色豪华感压过桌宠工具的轻巧与可读性。

### Raycast

保留：

- 命令面板式的紧凑工具 chrome。
- 6-10px 的紧凑圆角、hairline border、低阴影。
- 用真实工作区片段、当前对象和快捷操作构成视觉中心。

避免：

- 全局暗色模式作为默认产品气质。
- 饱和渐变、品牌横幅或大面积暗背景装饰。

### Vercel

保留：

- 近白画布 + 精细灰阶 + hairline 的工程感。
- 状态色只用于语义状态：success、warning、danger、link。
- 技术信息使用更小层级、mono 或 label 化，不和普通用户主路径平铺。

避免：

- 把彩色 mesh gradient、巨大 pill CTA 或营销卡片节奏带入工具窗口。
- 用过多技术标签污染普通用户主层。

### Cal

保留：

- 白底、清晰表单、真实产品 UI 片段作为内容。
- 轻灰功能卡片和直接的工作流表达。
- 按任务阶段组织页面，而不是把所有功能平铺。

避免：

- 大面积营销 feature grid。
- 把 authoring 工作面做成产品介绍页。

## 结构规则

### 窗口第一屏

长期工具窗口第一屏应优先展示当前用户能操作的工作区，而不是介绍性 hero。

推荐结构：

- 左侧或顶部：当前 surface 导航。
- 顶部：当前对象、任务或连接摘要。
- 主区：表单、预览、列表、任务状态或 review。
- 辅助区：inspector、slot coverage、最近状态或低频配置。

禁止结构：

- 第一屏只有大标题、长说明和一个按钮。
- 所有 section 都是同级卡片，没有主次。
- 主路径按钮散落在多个卡片内部，用户无法判断下一步。

### 标题与摘要

标题应短，表达对象或阶段；摘要应说明当前状态或下一步，不解释系统原理。

推荐：

- `人设图`
- `槽位素材`
- `等待审阅`
- `已保存凭据`
- `生成素材 8 / 17`

避免：

- 长标题解释完整流程。
- 用 provider、payload、run folder、task snapshot 这类内部词作为主层标题。
- 每个卡片都配一段长说明。

### 状态 Chip

状态 chip 用于扫读，不用于装饰。

适合：

- `等待生成`
- `生成中`
- `需要审阅`
- `已安装`
- `缺少凭据`
- `可重试`

规则：

- 使用低饱和背景和短文本。
- 成功、警告、危险色只表达语义状态。
- 不把普通分类、品牌词或装饰标签伪装成状态 chip。
- chip 不替代详细错误；详细诊断进入折叠区或高级区。

### 工具栏与 Action Row

主路径动作应集中，靠近当前任务摘要或当前工作区标题。

推荐：

- 顶部 action row：创建任务、继续生成、打开审阅。
- 任务卡片 action row：取消、重试、清理。
- 底部 sticky action row：极小窗口下保持主操作可达。

避免：

- 多个卡片各自放主按钮。
- 危险操作和成功操作同等视觉权重。
- pending 状态下重复提交按钮仍可用。

### Inspector / Canvas / Summary

authoring surface 应尽量区分三类区域：

- Canvas / Preview：当前生成对象、图片、contact sheet 或可视结果。
- Inspector：名字、描述、画风、参考图、provider 配置等输入。
- Summary：当前任务、阶段、覆盖率、review 摘要和下一步。

如果窗口空间不足，优先保留 Summary 和主操作，再把 Inspector / Preview 顺序折为单列。

### Conversation Workspace

AI 聊天类窗口可以借鉴现代 conversation workspace，但 `z-pet` 的长期定位仍是 companion chat，而不是通用 AI 工作台。

推荐结构：

- History sidebar：会话搜索、最近会话和当前会话状态。
- Message list：只负责消息时间线、消息操作、Markdown 和流式占位。
- Composer：文本、附件 tray、发送 / 停止和轻量 provider / model 摘要。
- Context pane：可选，不常驻；用于附件详情、桌宠记忆、生成过程、action trace 或小型 artifact preview。
- Status strip：只表达连接、streaming、error、route 能力等低噪音状态。

不应采用：

- 把 RAG、terminal、pipeline、skills、插件中心和多模型对比全部放进第一层。
- 让 composer 挤满工具按钮，导致输入和发送动作不再清晰。
- 把 artifact / context pane 做成完整 IDE 或后台控制台。

### Settings Workspace

设置类窗口应像可扫读的桌面设置工作台，而不是一张巨型表单。

推荐结构：

- Settings shell：sidebar / main / titlebar safe area 保持稳定。
- Section metadata：导航 label、说明、排序和可见性由 metadata 投影，避免散落硬编码。
- Provider list / detail：左侧或上方是连接列表，右侧或下方是当前 provider detail。
- Credential section：API key / 凭据状态独立承接，只展示保存状态和可修正字段。
- Model manager：模型搜索、启用 / 禁用、默认模型和能力标签是独立对象。
- Advanced disclosure：endpoint path、headers、协议兼容和 provider-specific override 默认折叠。
- Diagnostics panel：只展示统一脱敏导出动作；连接测试、最近错误和兼容详情进入导出物，不作为常驻 UI 模块。

不应采用：

- 单个 settings 大组件承接所有字段。
- 把 provider 技术字段、HTTP status、原始响应和 credential source 与普通连接字段平铺。
- 复制服务端 admin console 的用户、数据库、pipeline、权限和后台 IA。

## 组件规则

### Surface

- 主背景使用 `--pet-ui-bg` 或接近的浅灰。
- 内容 surface 使用白色或接近白色。
- inset / hover / selected 使用轻灰 surface ladder，不使用大阴影制造层级。
- 边界优先用 hairline border；阴影只用于 modal、toast 或确实浮起的 review / dialog。

### Card

卡片只用于：

- 任务摘要。
- 安装前 review。
- 重复项列表。
- 明确需要边界的工具面板。
- 空状态或错误恢复区域。

不要把每个页面 section 都包成卡片，也不要做卡片套卡片。

### Button

- 主路径按钮使用共享 primary。
- 次级操作使用 ghost / neutral。
- 危险操作使用 danger，但避免和主路径并列抢视觉。
- 图标按钮用于工具动作；文字按钮用于明确命令。
- 按钮文本应短，不在按钮里解释条件。

### Form

- 表单字段应像 inspector，不像问卷。
- 每组字段要有短 label，可选 helper 只在需要消除误解时出现。
- 密码、API key、provider 内部字段不回填明文，不进入普通摘要。
- 长文本输入要有稳定高度，不能挤掉主操作。

### Empty / Loading / Error

- Empty state 告诉用户下一步，而不是解释全部能力。
- Loading state 显示阶段、进度和可取消性。
- Error state 优先给可执行修复动作：重试、回到配置、清理、重新选择参考图。
- 低敏诊断可以折叠，不放在主层。

## Lab 专项规则

桌宠实验室应表现为 authoring 工作面。

Lab 的 hardened 视觉参考收敛为 `Chatbox + Cherry Studio + Open WebUI` 三个开源主参考。Chatbox 主要提供 compact shell / sidebar / toolbar 心智，Cherry Studio 主要提供 provider object header / credential section / row density，Open WebUI 主要提供 split pane / artifact canvas / status strip / disclosure 心智。Raycast / Linear 只能作为 `inspiration-only`，用于校准 hairline、surface ladder、紧凑圆角和低噪音状态层级，不能单独决定真实实现。

具体证据链和 visual translation table 见 `docs/navigation/2026-06-07-lab-ui-hardening-visual-reference.md`。

第一层页面至少包括：

- 人设图：输入 + 参考图 + persona preview。
- 槽位素材：任务摘要 + 阶段进度 + slot coverage。
- 安装前审阅：package 摘要 + 覆盖状态 + 预览 + 安装动作。
- 配置：凭据状态 + 保存 / 清除 + 本机环境摘要。

Lab Blueprint 应先在 playground 中静态审阅，再迁移真实业务 UI。standalone 审阅入口固定为：

```text
http://localhost:1420/?view=playground&demo=lab-blueprint&frame=standalone
```

当前可执行审美基线是 Lab Blueprint `v2`，DOM 锚点为 `data-lab-blueprint-version="v2"`。`v2` 是在人工审阅认为第一版蓝图观感不足后，基于最新 visual hardening 调查修订的版本；它比第一版更强调现代桌面系统感：轻 sidebar、编号式阶段导航、topbar / breadcrumbs、短状态 chip、强 canvas、inspector object header、附件 dock、阶段 timeline 和低阴影 hairline surface。后续如果继续改 Lab 或 Hatch UI，应优先让真实界面接近 `v2` 的密度、chrome 和对象组织，而不是回到大卡片、表单堆叠或说明页式首屏。

真实 Lab 不应自由重定义基础视觉，而应组合 shared primitive 与本文结构规则。

真实 Lab 的长期结构应优先采用：

- 左侧或顶部阶段导航。
- 顶部任务摘要和 action row。
- 中间 canvas / preview，承接 persona preview、slot contact sheet 或 package preview。
- 右侧或下方 inspector，承接名字、描述、画风、参考图和凭据状态。
- Summary / coverage 区，承接阶段进度、slot coverage、needs-review、失败恢复和安装前 review。

真实 Lab 不应继续以 section card stack 作为默认页面骨架；卡片只用于任务、review、重复项或确实需要边界的工具面板。

Hardened Lab 验收时还应检查：

- `1100x760` 标准窗口保持侧栏 + 主工作区 + inspector，不被 playground 外壳压缩。
- `820x620` 和 `560x420` 可单列 fallback，但页面级横向 overflow 必须为 false。
- 第一眼视觉重心应在 canvas / preview，而不是大标题或说明卡片。
- 主操作集中在 toolbar / action row；危险动作降权。
- slot coverage、stage progress 和环境摘要应优先使用 row / status strip / disclosure，不回退为 tag pile。
- `.pet-lab-hero`、`.pet-lab-grid`、`.pet-lab-panel` 不应作为真实 Lab 主结构重新出现。

## 窄窗口规则

窄窗口是桌面 fallback，不是移动端产品承诺。

建议验收尺寸：

- 标准：`1100x760`
- 紧凑：`820x620`
- 极小：`560x420`

规则：

- 极小尺寸下优先单列。
- 主操作必须可达。
- 标题、状态 chip、按钮组和输入框不能互相遮挡。
- 长中文文案和 slot 名称必须换行或截断，不撑破容器。
- 滚动区域必须明确，不能让 titlebar 安全区和内容互相覆盖。

## 与 getdesign.md 的关系

`getdesign.md` 样本适合作为视觉参考输入，但不应直接成为 `z-pet` 的产品结构事实源。

可直接借用：

- token 粒度。
- 色彩、半径、阴影、边框和字体层级。
- Do / Don't 的表达方式。
- badge、input、card、command palette、empty state 等组件外壳启发。

必须由 `z-pet` 自己规划：

- 页面分区。
- 用户任务路径。
- 哪些信息进入主层，哪些进入高级 / 诊断。
- 任务状态、安装前审阅、Hatch 阶段和错误恢复。
- Lab / 控制台 / 聊天 / 右键菜单之间的边界。

## 维护约定

后续修改工具型 UI 时，应按顺序核对：

1. `ui-north-star.md`：当前页面是否仍符合轻巧、有陪伴感的桌面创作工具气质。
2. 具体 surface 文档，例如 `hatch-generation-ui-design.md` 或 `chat-window-ui-design.md`。
3. 本文：现代桌面工具的结构、密度和状态表达是否符合。
4. `ui-governance.md`：是否应复用 shared shell / primitive / adapter。

如果某条 getdesign 样本中的规则被长期采用，应先转译成本项目语言，再进入本文或对应 surface 文档；不要把外部品牌 markdown 直接复制为仓库事实。
