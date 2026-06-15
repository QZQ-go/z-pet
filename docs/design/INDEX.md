# Design Index

这个索引页用于说明 `docs/design/` 目录下各篇文档分别约束哪个界面或视觉表面，以及这些文档应该写到什么边界为止。

## 先看这里

当前 UI 设计原则首先服务 Tauri 桌面端桌宠应用。移动端浏览器和移动端壳层不是正式产品目标；设计文档中的窄 viewport、单列或折叠规则只用于桌面窗口缩放、浏览器 playground 预览和开发期排查时保持可读，不应被理解为移动端兼容验收要求。

如果你是从产品叫法进入文档，可以先按下面这组对应关系找：

- 共享 UI token / shell / primitive / playground 审阅入口：对应 `ui-governance.md`
- Agent 做 UI 前的开工契约、surface lane、密度预算和 anti-pattern 门禁：对应 `ui-agent-contract.md`
- 长期设置 / authoring / 工具窗口的现代桌面工具气质：对应 `modern-desktop-tool-ui-design.md`
- 右键菜单：对应 `context-menu-ui-design.md`
- 控制面板：对应 `control-console-ui-design.md`，这里特指从右键菜单点 `Settings` 后打开的那个独立窗口
- Hatch 生成 / `.zpet` 安装前审阅：对应 `hatch-generation-ui-design.md`；App 内 Lab 产品入口已冻结，当前只保留控制台套组面板的 `.zpet` / Hatch 结果导入审阅
- 桌宠卡片本体：对应 `desktop-pet-ui-design.md`
- 聊天窗口：对应 `chat-window-ui-design.md`
- 通用视觉语言：对应 `DESIGN.md`

如果你找的是这些问题，请不要优先从 `design/` 开始：

- 桌宠调度器 / 触发时机 / 持续时间 / 打断资格
- 桌宠编排器 / 动作组语义 / 回退上下文
- 图片管理器 / 语义槽位 / 资源解析边界

这些内容本质上更偏 `architecture/`，当前应直接去 `docs/architecture/INDEX.md` 与对应架构文档中查阅。

## 目录用途

`design/` 只记录视觉语言、UI 布局、界面交互与组件外观层面的长期规范，重点是：

- 组件应该呈现出的视觉与交互特征
- 页面、面板、菜单和卡片应该如何组织信息层级
- 不同实现方案都不能破坏的视觉 / 交互边界

这里不负责沉淀以下内容：

- 技术层职责划分与代码边界
- 状态触发条件、编排时机、运行时裁决逻辑
- 持久化结构、migration 或数据流整理方式
- 面向某次需求的实现步骤与 agent 计划

如果一段内容开始讨论“什么时候进入某状态”“某条自动流程怎么跑”“运行时谁负责裁决”“配置如何共享与持久化”，通常更适合放在 `architecture/` 或 `development/`，而不是 `design/`。

## 文档索引

### [DESIGN.md](./DESIGN.md)

当前项目内收口后的通用视觉参考文档。

主要内容：

- 保存当前采用的 Apple-inspired 设计语言，作为控制面板视觉语言的事实来源
- 用于回查配色、氛围、层级、排版与组件气质
- 明确通用视觉参考中的响应式规则只是窄桌面窗口 fallback，不是移动端产品规范

### [ui-governance.md](./ui-governance.md)

共享 UI token、app shell、primitive、adapter 和 playground 审阅入口的长期规范。

主要内容：

- 说明 `src/styles/tokens.css`、`app-shell.css`、`ui-primitives.css` 与 `ui-primitive-adapters.css` 的职责边界
- 约束长期设置表面如何复用共享 shell / primitive，以及页面 CSS 应保留哪些领域语义
- 记录 `pet-ui-disclosure`、`pet-ui-status-strip`、`pet-ui-list-row`、`pet-ui-segmented-control` 等 shared primitive 的提升边界
- 固定 `?view=playground&demo=ui-governance` 作为共享 UI 人工审阅入口
- 明确控制台、聊天窗口、主桌宠、右键菜单和缩放 toolbar 的迁移边界

### [ui-agent-contract.md](./ui-agent-contract.md)

Agent 修改 `z-pet` UI 前必须遵守的短契约。

主要内容：

- 固定 UI 任务的开工阅读顺序，避免直接从 navigation 调研或历史 spec 推断当前规则
- 定义控制台、Lab / Hatch、聊天窗口、AI 设置、右键菜单和主桌宠的 surface lane
- 提供 UI shape brief 模板，要求先明确当前对象、主任务、层级、状态、操作区和视觉禁区
- 约束工具 surface 的字号、间距、圆角、阴影、卡片和 blueprint standalone QA 规则
- 列出后续 deterministic detector 应覆盖的 Agent UI anti-pattern

### [modern-desktop-tool-ui-design.md](./modern-desktop-tool-ui-design.md)

长期设置、authoring 和工具型桌面窗口的现代桌面工具视觉补充规范。

主要内容：

- 把 `getdesign.md` 中 Apple、Linear、Raycast、Vercel、Cal 等样本的可借鉴视觉规律转译成 `z-pet` 自己的 UI 判断标准
- 约束工具窗口应优先呈现可操作工作区，而不是营销式 hero 或 provider 调试台
- 定义短标题、摘要、状态 chip、toolbar、inspector / canvas / summary 分区、empty / loading / error 和窄窗口 fallback 的规则
- 补充 conversation workspace、settings workspace、Lab authoring workspace 的结构规则和反模式
- 记录 hardened Lab 的主参考收敛、standalone blueprint 入口和三档视觉验收规则
- 明确 getdesign 样本只能作为视觉参考输入，不能替代 `z-pet` 的产品信息架构和具体 surface 文档

### [desktop-pet-ui-design.md](./desktop-pet-ui-design.md)

桌宠卡片 UI 的视觉与交互规范。

主要内容：

- 约束桌宠切换视觉时必须遵守的翻牌体验
- 定义双面翻牌结构的长期稳定形态
- 说明视觉结果与 hit-test 必须如何保持一致

### [control-console-ui-design.md](./control-console-ui-design.md)

独立控制面板窗口的 UI 参考说明。

主要内容：

- 说明控制面板当前直接引用 `docs/design/DESIGN.md` 作为视觉参考来源
- 约束控制面板应保持 Apple-leaning、低噪音、summary-first 的整体方向
- 定义 settings workspace、连接列表、credential section、model manager、advanced disclosure 和 diagnostics panel 的分层边界，并说明 list/detail 只是有真实选中详情时的可选模式
- 说明这份参考目前只适用于菜单中 Settings 打开的独立控制面板
- 明确这份文档只负责控制台的视觉与信息组织，不负责偏好设置的持久化边界

### [hatch-generation-ui-design.md](./hatch-generation-ui-design.md)

Hatch 生成入口和安装前审阅 surface 的 UI 设计规范。

主要内容：

- 定义 Hatch 表面应保持为控制台内的 authoring 工作面，而不是营销页或 provider 调试台
- 约束生成输入、provider 凭据状态、任务进度、取消 / 重试 / 清理和安装前 review 的信息层级
- 定义 Lab 真实迁移应采用 task summary toolbar、canvas / preview、inspector、coverage 和 action row 的 authoring workspace 结构
- 记录当前真实 Lab 的 hardened DOM anchor、控制台 embedded 入口和 shared primitive 接入范围
- 说明 provider polling 计数只作为低敏辅助进度，不展示 provider job id、payload、prompt 或本机路径
- 明确安装成功后应衔接套组切换和动作编辑，而不是在 Hatch 表面内扩成完整动作编辑器

### [chat-window-ui-design.md](./chat-window-ui-design.md)

AI 桌宠聊天窗口的 UI 设计规范。

主要内容：

- 定义聊天窗口应保持为面向当前桌宠的 companion chat 表面，而不是通用 LLM 工作台或 provider 设置页
- 约束会话栏、顶部桌宠上下文、消息区、composer、消息操作和分支切换的长期视觉与交互规则
- 记录 conversation workspace、attachment tray、artifact / context pane 和 status strip 的后续候选边界
- 说明当前状态反馈落在顶部连接摘要、route chip、typing / error 消息和动作建议桥接链路，而不是独立常驻状态条
- 明确聊天 UI 不直接执行桌宠动作、不保存敏感凭据、不承接完整 provider 配置表单

### [context-menu-ui-design.md](./context-menu-ui-design.md)

主桌宠窗口右键菜单的 UI 设计规范。

主要内容：

- 定义右键菜单应保持为轻量快捷入口，而不是迷你控制面板
- 约束菜单采用 Chrome-like 半透明紧凑系统菜单语言，以及其动作分组、打开/关闭与编辑态衔接方式
- 明确它与桌宠本体、缩放编辑层、独立控制台之间的设计边界
- 明确 `Settings` 应路由到独立控制台，而不是和局部重设置面板竞争

### [resize-bottom-toolbar-design.md](./resize-bottom-toolbar-design.md)

缩放编辑相关底部工具栏的界面设计规范。

主要内容：

- 定义工具栏在缩放编辑态中的视觉定位与交互角色
- 说明它如何与桌宠本体、控制台和主窗口编辑态协同

## 建议阅读顺序

如果你涉及控制面板 UI，建议先读：

1. `ui-agent-contract.md`：先确认 Agent 开工契约、surface lane 和密度 / 卡片门禁
2. `control-console-ui-design.md`：确认当前控制面板采用哪一份参考，以及适用范围
3. `ui-governance.md`：再确认共享 token、shell、primitive 和 adapter 边界
4. `DESIGN.md`：最后回看当前收口后的设计资料本身

如果你涉及 Hatch 生成入口或安装前 review，建议先读：

1. `ui-agent-contract.md`：先确认 Agent 开工契约、surface lane 和密度 / 卡片门禁
2. `hatch-generation-ui-design.md`：确认生成输入、任务状态和 review 的界面边界
3. `modern-desktop-tool-ui-design.md`：确认它作为 authoring 工具窗口应遵守的现代桌面工具结构、密度和状态表达
4. `control-console-ui-design.md`：再确认它作为控制台功能区应遵守的整体信息组织
5. `../product/Hatch一键生成桌宠产品说明.md`：确认用户目标和产品范围
6. `../architecture/assets/zpet-hatch-authoring-pipeline.done.md`：如果涉及 task runner、snapshot 或 native 边界，再进入架构文档

如果你涉及聊天窗口 UI，建议先读：

1. `ui-agent-contract.md`：先确认 Agent 开工契约、surface lane 和密度 / 卡片门禁
2. `chat-window-ui-design.md`：确认聊天窗口布局、交互、状态反馈和代码落点
3. `ui-governance.md`：确认聊天窗口哪些控件共享 primitive，哪些消息区样式保持专属
4. `../product/AI桌宠聊天产品说明.md`：再确认 companion chat 产品定位
5. `../architecture/ai/ai-chat-runtime-events.done.md`：如果涉及事件、错误或动作建议边界，再进入架构文档

如果你涉及主桌宠窗口右键菜单，建议先读：

1. `context-menu-ui-design.md`：先确认菜单应保持的定位、层级与交互边界
2. `DESIGN.md`：如需统一整体气质，再回看当前视觉参考

如果你同时涉及桌宠视觉表现和素材结构，建议先读：

1. `desktop-pet-ui-design.md`：先确认桌宠卡片本身应该如何呈现
2. `../architecture/INDEX.md`：再进入真正的技术边界文档
3. 按需继续阅读 `../architecture/runtime/pet-orchestrator-design.done.md` 与 `../architecture/assets/pet-image-manager-design.done.md`
