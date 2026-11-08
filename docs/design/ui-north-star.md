# Z-Pet UI North Star

## 文档目的

这份文档是 `z-pet` 当前 UI 设计的最高层视觉 / 交互事实源。它回答的是：

- `z-pet` 的界面应该像什么。
- 哪些外部参考只能作为证据层，不能直接套皮。
- shared token、surface 文档和逐页 UI 审计应从什么原则反推。

旧的 Apple-inspired `DESIGN.md` 已归档为 `docs/design/history/apple-inspired-design-reference.md`。它只保留为历史参考，不再决定当前 token、强调色、排版比例或页面构图。

## 当前视觉依据

维护者于 2026-09-15 明确认可 AI 设置、交互蓝图、快捷键 / 高级的风格。具体入口、参考区域与代码地图见 [ui-reference-surfaces.md](./ui-reference-surfaces.md)。这些真实页面优先于旧 playground 静态样板与外部品牌参考；按任务借鉴，不要求所有页面同版式。

## 产品气质

`z-pet` 是一个轻巧、有陪伴感的桌面创作工具。

它不是：

- 官网或产品发布页。
- 服务端后台、SaaS admin console 或 provider 调试台。
- 通用 AI 工作台。
- 纯玩具化、过度可爱化的装饰界面。

它应该像：

- 一个安静但有性格的桌面工作台。
- 一个能长期停留、比较、编辑和审阅的 pet authoring surface。
- 一个围绕当前桌宠展开的 companion app，而不是围绕 provider、日志或内部协议展开的管理系统。

## 设计原则

### 1. 当前对象优先

每个界面第一眼必须能回答：用户现在正在操作哪只桌宠、哪个套组、哪个动作、哪段聊天或哪个生成任务。

页面标题、工具栏、状态行、预览和主操作都应服务当前对象。不要用大标题、宣传文案、功能说明卡片或抽象 dashboard 作为首屏重心。

### 2. 工具清楚，性格轻微

`z-pet` 需要有一点陪伴感和角色感，但这些性格应落在：

- 桌宠预览、当前对象摘要、轻量插画或素材本身。
- 柔和但有识别度的强调色。
- 空状态、错误恢复和聊天语气中的短文本。

不要把性格变成大面积装饰背景、渐变光斑、夸张圆角、过度拟物或彩色标签堆。

### 3. 界面自明优先

正式 UI 中应尽量减少解释性文案。用户应该主要通过对象、位置、状态、控件形态和操作反馈理解界面，而不是依赖灰字说明或引导段落。

允许出现的文字应优先是：

- 当前对象名、字段 label、短状态、短按钮命令。
- 必要的错误修复提示、空状态下一步和不可逆操作确认。
- 只在确实会消除误解时出现的 helper。

不要用长说明、功能介绍、流程讲解或“这是什么页面”的文案弥补信息结构不清。若页面需要大量解释，优先重排层级、状态和操作区，再考虑补充文字。

### 4. 创作界面要像工作台

控制台、Hatch、图库、动作编辑和模型管理都属于桌面工具 surface。它们应使用紧凑、可扫读、可比较的结构：

- sidebar / compact nav
- workspace header
- status strip
- toolbar / action row
- canvas / preview
- inspector
- row list
- disclosure

不要用 section card stack、营销式 feature grid 或多个同级大卡片替代真实工作区。

### 5. 陪伴界面要有呼吸

聊天窗口和桌宠本体可以比控制台更柔和，但仍应保持明确结构：

- 聊天窗口围绕当前桌宠、会话和 composer。
- 桌宠本体围绕 stage、runtime state 和贴身操作。
- 低频 provider、诊断、payload、路径和协议信息不进入陪伴主层。

### 6. 色彩从 z-pet 反推

不再默认继承 Apple Blue 或单一蓝色强调。色彩 token 应从 `z-pet` 的产品人格和素材生态反推。

当前项目颜色卡固定为 **灰底 + 青绿主强调 + 静音危险色**：

- 灰色底盘：`#f5f6f7` 背景、`#fafbfb` 侧栏、`#ffffff` surface、`#eceef0` / `#f1f2f3` surface ladder。它承接默认灰色桌宠的项目气质，保持轻、干净、可长时间停留；2026-11-01 起中性色去黄转微冷——旧暖黄灰（`#f6f6f3` 系）与纯白卡片并置时显脏。
- 文本与边界：`#24262a` 主文本、`rgba(36, 38, 42, 0.66)` 弱文本、`rgba(35, 38, 42, 0.09)` / `rgba(35, 38, 42, 0.16)` hairline。层级通过灰阶和边界表达，而不是装饰。
- 主强调色：`#177d73`，hover 为 `#126f66`。它用于主路径、选中态、focus 和少量当前对象高亮，表达有陪伴感但仍克制的 `z-pet` 识别度；该定深保证实心主操作上白字的 WCAG AA 对比（2026-10-02 由 `#1fa99a` 调暗）。
- 危险色：`#9f4b43`，hover 为 `#873d37`。危险操作默认应低饱和、低权重；真正删除确认等打断性动作才允许提高视觉强度。
- success / warning / danger 只表达语义状态，不做品牌装饰。

不要把任何外部品牌色当作默认事实；历史 Apple Blue 只能作为归档参考，不再进入 shared token 默认值。

## 参考组合

这些参考只作为证据层，用来校准方向；不能直接复制品牌、色值、组件或整套信息架构。

| 参考 | 用途 | 不复制 |
| --- | --- | --- |
| Notion | 温和、可停留的 workspace；文档 / 设置 / 属性编辑的轻量组织 | 大面积文档编辑器心智、品牌黑白极简 |
| Figma | 创作工具的活力、多人创作感、专业但不死板的彩色系统 | 高密度设计软件 chrome、完整 canvas IDE |
| Airtable | 结构化资源、列表、图库、状态和轻量数据管理 | 数据库产品 IA、表格优先心智 |
| Intercom | 对话产品的亲近、可信和状态反馈 | 客服后台、营销站和企业 messaging 品牌色 |
| Raycast | 桌面工具密度、命令式 chrome、紧凑行与 hairline | 全局暗色、高冷 premium 气质 |
| Primer / Polaris / Atlassian | 组件治理、表单、列表、状态、可访问性和设计系统纪律 | 企业后台视觉调性 |

Apple-inspired 旧文档只能作为历史材料，不再作为主参考。它对 `z-pet` 的风险是：容易把桌面工具带向官网 hero、单一蓝色、大片留白和产品发布页节奏。

## Surface 方向

### 控制台

控制台是长期设置和资源工作台。默认方向：

- 当前对象 + 状态摘要 + 主操作。
- 全宽 row list、preview / inspector、disclosure 按真实任务使用。
- 少量卡片只用于任务摘要、安装前审阅、重复项或错误恢复。
- AI provider、HTTP、payload、诊断、路径和兼容信息默认降级。

### Hatch / 生成 / 动作编辑

这些是 authoring surface。默认方向：

- task toolbar + canvas / preview + inspector + coverage rows。
- 生成进度、slot 覆盖、失败恢复和安装动作可扫读。
- provider job id、prompt、run folder 和本机路径不进入普通主层。

### 图库 / 套组

这些是资源管理 surface。默认方向：

- 资源行、缩略预览、使用状态、锁定状态和当前套组关系优先。
- 需要比较时使用 preview detail；不要把资源做成营销卡片网格。

### 聊天窗口

聊天窗口是 companion conversation surface。默认方向：

- 当前桌宠身份、消息时间线、composer 和轻量 route 状态优先。
- 附件、动作建议和 context pane 可以出现，但不把窗口变成通用 AI 控制台。

### 主桌宠 / 右键菜单 / 缩放工具

这些是贴身 runtime surface。默认方向：

- 桌宠主体是视觉中心。
- 菜单和缩放工具保持轻、短、可立即操作。
- 不接入完整 app shell、settings card 或后台式工具结构。

## 逐页治理流程

后续 UI 治理按页面推进，而不是从某个品牌参考套皮。

新页面或较大重排时简要说明当前对象、主任务、参考页面、布局与操作位置，再进入实现；普通修复可直接沿用已有结构。

1. 从已认可页面选择最近的任务类型，并在浏览器中观察真实状态。
2. 按具体 surface 文档确认产品信息与交互边界。
3. 按 `ui-governance.md` 复用适用 token、shell 与 primitive。
4. 用 `ui-agent-contract.md` 检查交互、可读性和窗口缩小行为；数值预算不作为审美裁判。
5. 有意义的视觉变化在 `1100x760`、`820x620`、`560x420` 三档桌面窗口验证真实页面。

## 禁止模式

除非具体 surface 文档明确豁免，当前 UI 默认禁止：

- Apple 官网式 hero 或产品发布页节奏。
- 单一 Apple Blue 作为无条件主强调色。
- 没有对象边界或主次的 section card stack。
- 没有功能用途的层层卡片嵌套；画布节点、资源与检查器可按对象边界分组。
- 装饰性 radial-gradient、orbs、blob、mesh background。
- 过大的圆角、大阴影、漂浮卡片。
- 灰字长说明替代结构层级。
- 正式 UI 中用长说明、引导段落或功能介绍代替直觉可理解的对象、状态和控件。
- provider id、HTTP raw response、payload、prompt、本机敏感路径进入普通主层。
- 为了“统一”强行把自然的全宽列表、表单或资源行拆成双栏。

## 与其他设计文档的关系

- `ui-north-star.md`：当前最高层 UI 气质和治理原则。
- `ui-agent-contract.md`：Agent 执行 UI 工作时的参考顺序与交互质量要求。
- `ui-reference-surfaces.md`：用户认可的真实页面、代码地图与参考维护方式。
- `ui-governance.md`：shared token、app shell、primitive 和组件状态审阅入口。
- `modern-desktop-tool-ui-design.md`：长期设置、authoring 和工具窗口的结构规则。
- 具体 surface 文档：控制台、聊天、Hatch、右键菜单、桌宠卡片等页面级边界。
- `history/apple-inspired-design-reference.md`：旧 Apple-inspired 参考，仅作历史追溯。
