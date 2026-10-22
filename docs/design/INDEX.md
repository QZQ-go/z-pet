# Design Index

这个索引页用于说明 `docs/design/` 目录下各篇文档分别约束哪个界面或视觉表面，以及这些文档应该写到什么边界为止。

## 先看这里

当前 UI 设计原则首先服务 Tauri 桌面端桌宠应用。移动端浏览器和移动端壳层不是正式产品目标；设计文档中的窄 viewport、单列或折叠规则只用于桌面窗口缩放、浏览器 playground 预览和开发期排查时保持可读，不应被理解为移动端兼容验收要求。

如果你是从产品叫法进入文档，可以先按下面这组对应关系找：

- 用户认可的 AI 设置、交互蓝图、快捷键风格与代码地图：先看 `ui-reference-surfaces.md`
- 共享 UI token / shell / primitive / 组件状态检查台：对应 `ui-governance.md`
- 当前 UI 最高层产品气质、参考组合和逐页治理原则：对应 `ui-north-star.md`
- 应用图标与系统托盘图标的视觉事实、资产职责和重建方式：对应 `app-icon.md`
- Agent 做 UI 前的开工契约、现代简约原则、参考选择与交互质量要求：对应 `ui-agent-contract.md`
- 长期设置 / authoring / 工具窗口的现代桌面工具气质：对应 `modern-desktop-tool-ui-design.md`
- 桌宠动作创作入口收敛、编排工作区、线路与节点交互：先进入 `action-orchestration-workspace/README.md`、`action-orchestration-workspace/authoring-convergence-principles.md` 与 `action-orchestration-workspace/INDEX.md`
- 右键菜单：对应 `context-menu-ui-design.md`
- 控制面板：对应 `control-console-ui-design.md`，这里特指从右键菜单点 `Settings` 后打开的那个独立窗口
- Hatch 生成 / `.zpet` 安装前审阅：对应 `hatch-generation-ui-design.md`；App 内 Lab 产品入口已冻结，当前只保留控制台套组面板的 `.zpet` / Hatch 结果导入审阅
- 桌宠卡片本体：对应 `desktop-pet-ui-design.md`
- 聊天窗口：对应 `chat-window-ui-design.md`
- 早期 Apple-inspired 视觉参考历史归档：对应 `history/apple-inspired-design-reference.md`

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

### [action-orchestration-workspace/](./action-orchestration-workspace/README.md)

ComfyUI 式桌宠动作编排工作区的专门设计空间。

主要内容：

- 把跨波次的工作区交互事实从单次 demo 路线和实现记录中独立出来
- 明确交互蓝图是动作创作唯一一级入口，并约束素材 / 行为子流程的状态连续性与迁移纪律
- 约束线路、节点、选中态、执行态、回落反馈和 inspector 的对象角色
- 当前 accepted 基线为：默认静止，线路代表一次触发事件，点击线路触发单次链路，点击节点只选择 / 检查对象
- 使用独立 decision log 记录设计取舍、替代关系和开放问题
- 明确当前 standalone demo 的代码状态仍以 active development 路线为准，设计决定不等于已经实现

### [ui-north-star.md](./ui-north-star.md)

当前项目 UI 设计的最高层视觉 / 交互事实源。

主要内容：

- 定义 `z-pet` 是轻巧、有陪伴感的桌面创作工具，而不是官网、后台或通用 AI 工作台
- 明确 Notion、Figma、Airtable、Intercom、Raycast、Primer / Polaris / Atlassian 等参考各自的证据层用途
- 规定色彩和 token 应从 `z-pet` 自身产品气质反推，不再默认继承 Apple Blue
- 给出控制台、Hatch / 动作编辑、图库 / 套组、聊天窗口、主桌宠 / 右键菜单的 surface 方向
- 固定逐页治理流程和全局禁止模式

### [app-icon.md](./app-icon.md)

已应用的打包图标与系统托盘图标的资产规范。

主要内容：

- 记录「猫娘小电视」的图形构成与深墨配色，以及白色 squircle 底板的作用
- 区分图标美术源、`tauri icon` 打包输入、托盘字形和平台产物各自的职责
- 固定 macOS 图标网格（1024 画布内 824）、底板圆角口径与托盘字形的子路径取舍
- 给出改动图形后重建各平台产物的步骤与已知副作用

### [history/apple-inspired-design-reference.md](./history/apple-inspired-design-reference.md)

早期 Apple-inspired 视觉参考的历史归档。

主要内容：

- 保存曾经从 getdesign.md 提取的 Apple 官网式视觉语言
- 用于追溯旧 token、蓝色强调、hero、产品展示页节奏等来源
- 不再作为当前 UI 事实源，不决定 token、强调色、排版比例或页面构图

### [ui-governance.md](./ui-governance.md)

共享 UI token、app shell、primitive、adapter 和 playground 审阅入口的长期规范。

主要内容：

- 说明 `src/styles/tokens.css`、`app-shell.css`、`ui-primitives.css` 与 `ui-primitive-adapters.css` 的职责边界
- 约束长期设置表面如何复用共享 shell / primitive，以及页面 CSS 应保留哪些领域语义
- 记录 `pet-ui-disclosure`、`pet-ui-status-strip`、`pet-ui-list-row`、`pet-ui-segmented-control` 等 shared primitive 的提升边界
- 保留 `?view=playground&demo=ui-governance` 作为真实页面导航与组件状态检查台
- 明确控制台、聊天窗口、主桌宠、右键菜单和缩放 toolbar 的迁移边界

### [ui-reference-surfaces.md](./ui-reference-surfaces.md)

维护者认可的真实页面入口、观察区域、代码起点与适用范围。Agent 的日常 UI 参考由这些实际页面承接；playground 只保留链接、小型状态样本和有明确用途的交互原型。

### [ui-agent-contract.md](./ui-agent-contract.md)

Agent 做 UI 时的短契约：先选相近真实参考，再核对产品边界与共享层，最后验证可读性、交互、焦点、滚动和窄窗口。字号、圆角、间距等由设计任务决定，不作为通用数值门禁。

### [modern-desktop-tool-ui-design.md](./modern-desktop-tool-ui-design.md)

长期设置、authoring 和工具型桌面窗口的现代桌面工具视觉补充规范。

主要内容：

- 把 `ui-north-star.md` 的产品气质转译为长期设置、authoring 和工具窗口的结构、密度与状态表达规则
- 将用户认可的真实设置、创作与快捷键页面作为结构参考，外部品牌资料留在证据层
- 约束工具窗口应优先呈现可操作工作区，而不是营销式 hero 或 provider 调试台
- 定义短标题、摘要、状态 chip、toolbar、inspector / canvas / summary 分区、empty / loading / error 和窄窗口 fallback 的规则
- 按连接管理、简单设置、画布、资源与陪伴对话选择结构
- 明确旧 Lab Blueprint 已退役，未来重启须重新确认产品范围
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

- 说明控制面板当前应先服从 `ui-north-star.md`，再按控制台自身 settings workspace 规则落地
- 约束控制面板应保持轻桌面创作工具、summary-first、低噪音且有 `z-pet` 自身识别度的整体方向
- 定义 settings workspace、连接列表、credential section、model manager、advanced disclosure 和 diagnostics panel 的分层边界，并说明 list/detail 只是有真实选中详情时的可选模式
- 说明这份参考目前只适用于菜单中 Settings 打开的独立控制面板
- 明确这份文档只负责控制台的视觉与信息组织，不负责偏好设置的持久化边界

### [hatch-generation-ui-design.md](./hatch-generation-ui-design.md)

Hatch 生成入口和安装前审阅 surface 的 UI 设计规范。

主要内容：

- 明确 App 内 Lab 冻结，当前有效 UI 为套组导入与安装前审阅
- 约束生成输入、provider 凭据状态、任务进度、取消 / 重试 / 清理和安装前 review 的信息层级
- 保留历史 Lab 结构供按需追溯，不作为未来迁移门禁
- 记录冻结 Lab 的 DOM anchor、开发 fallback 与共享 primitive 边界
- 说明 provider polling 计数只作为低敏辅助进度，不展示 provider job id、payload、prompt 或本机路径
- 明确安装成功后应衔接套组切换和动作编辑，而不是在 Hatch 表面内扩成完整动作编辑器

### [chat-window-ui-design.md](./chat-window-ui-design.md)

AI 桌宠聊天窗口的 UI 设计规范。

主要内容：

- 定义聊天窗口应保持为面向当前桌宠的 companion chat 表面，而不是通用 LLM 工作台或 provider 设置页
- 约束会话栏、轻量角色名兜底、无头像消息区、composer、消息操作和分支切换的长期视觉与交互规则
- 记录 conversation workspace、attachment tray、artifact / context pane 和 status strip 的后续候选边界
- 说明当前状态反馈落在 composer 条件提示（同一时刻一条最高优先级阻断原因）、模型入口身份披露、`+` 菜单内的文件助理原因、跟随用户轮次的上下文预算提示、typing / error 消息和动作建议桥接链路，而不是独立常驻状态条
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

先通过 `ui-reference-surfaces.md` 选择最接近当前任务的真实参考。

如果你涉及控制面板 UI，建议先读：

1. `ui-north-star.md`：先确认当前产品气质、参考组合、色彩原则和逐页治理流程
2. `ui-agent-contract.md`：确认 Agent 的参考选择、信息边界与交互验收
3. `control-console-ui-design.md`：确认控制面板的 settings workspace 结构和适用范围
4. `ui-governance.md`：再确认共享 token、shell、primitive 和 adapter 边界

如果你涉及 Hatch 生成入口或安装前 review，建议先读：

1. `ui-north-star.md`：先确认 Hatch / 动作编辑作为 authoring surface 的产品气质
2. `ui-agent-contract.md`：确认 Agent 的参考选择、信息边界与交互验收
3. `hatch-generation-ui-design.md`：确认生成输入、任务状态和 review 的界面边界
4. `modern-desktop-tool-ui-design.md`：确认它作为 authoring 工具窗口应遵守的现代桌面工具结构、密度和状态表达
5. `control-console-ui-design.md`：再确认它作为控制台功能区应遵守的整体信息组织
6. `../product/Hatch一键生成桌宠产品说明.md`：确认用户目标和产品范围
7. `../architecture/assets/zpet-hatch-authoring-pipeline.done.md`：如果涉及 task runner、snapshot 或 native 边界，再进入架构文档

如果你涉及动作编排画布、线路或节点交互，建议先读：

1. `ui-north-star.md`：确认 authoring surface 的产品气质
2. `ui-agent-contract.md`：确认参考选择、画布与 inspector 的交互验收
3. `action-orchestration-workspace/README.md`：确认专门文档空间的边界与事实层级
4. `action-orchestration-workspace/authoring-convergence-principles.md`：确认唯一入口、子流程、状态连续性和迁移门槛
5. `action-orchestration-workspace/INDEX.md`：确认当前 accepted 决策与开放问题
6. `action-orchestration-workspace/interaction-model.md`：确认默认状态、线路触发和节点选择契约
7. `../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md`：再核对当前实现波次和代码现状

如果你涉及聊天窗口 UI，建议先读：

1. `ui-north-star.md`：先确认聊天窗口作为 companion conversation surface 的气质
2. `ui-agent-contract.md`：确认 Agent 的参考选择、信息边界与交互验收
3. `chat-window-ui-design.md`：确认聊天窗口布局、交互、状态反馈和代码落点
4. `ui-governance.md`：确认聊天窗口哪些控件共享 primitive，哪些消息区样式保持专属
5. `../product/AI桌宠聊天产品说明.md`：再确认 companion chat 产品定位
6. `../architecture/ai/ai-chat-runtime-events.done.md`：如果涉及事件、错误或动作建议边界，再进入架构文档

如果你涉及主桌宠窗口右键菜单，建议先读：

1. `context-menu-ui-design.md`：先确认菜单应保持的定位、层级与交互边界
2. `ui-north-star.md`：如需统一整体气质，再回看当前产品气质与右键菜单 surface 方向

如果你同时涉及桌宠视觉表现和素材结构，建议先读：

1. `desktop-pet-ui-design.md`：先确认桌宠卡片本身应该如何呈现
2. `../architecture/INDEX.md`：再进入真正的技术边界文档
3. 按需继续阅读 `../architecture/runtime/pet-orchestrator-design.done.md` 与 `../architecture/assets/pet-image-manager-design.done.md`
