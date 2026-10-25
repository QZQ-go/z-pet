# 动作编排工作区索引

本页是 ComfyUI 式桌宠动作编排 UI 的设计入口。它只汇总当前有效结论和文档状态；实现进度与视觉 QA 记录继续放在 active development 路线中。

## 当前基线

- 工作区默认静止，不自动轮播线路或阶段。
- 一条可执行线路代表一次明确的触发事件，不只是节点之间的装饰连接。
- 点击线路触发该线路对应的单次链路，并显示触发、动作、回落反馈；触发与回落两次迁移由沿线飞行的光点表达，不再使用虚线回边（见 [0013](./decisions/0013-traveler-execution-feedback.md)）。
- 单次链路回落完成后恢复静止，不自动切换到下一条线路。
- 点击动作节点只选择 / 检查对象并显示单张 inspector 卡，不触发链路。初次进入与切换状态组无默认选择；关闭、空白轻点或 Escape 清除选择，拖动不误关闭。
- 预览标题栏保持两个播放控制：节点刚选中且存在可执行绑定时，主按钮播放该节点的第一条线路；完成播放或直接触发线路后，主按钮恢复为重播最近一次试演；停止按钮保持独立。
- 选中态和执行态是两个独立维度，必须使用不同视觉反馈。
- 编辑器内常驻一个隔离 runtime；预览卡停靠在画布视口左上角，可折叠，节点仅展示静态状态或封面（见 [0014](./decisions/0014-preview-dock-top-left.md)）。预览去卡片化的透明悬浮方案已验证并否决，卡片 chrome 继续有效（见 [0025](./decisions/0025-transparent-floating-preview.md)）；实心白底经 [0026](./decisions/0026-frosted-preview-card.md) 调整为 45% 半透 surface 加背景磨砂，边框、圆角、投影与标题栏不变。
- 窗口控件行已整体移除，蓝图成为画布全覆盖工作区，macOS 顶部系统行只保留红绿灯与侧栏开关；命令入口为浮动在画布视口右上角的齿轮按钮（白底细边框投影，z-index 高于按需 inspector），承接新增动作、重置和预览折叠命令，inspector 顶部下移为其让位；状态组选择器采用小圆角矩形，固定在齿轮左侧，同高并排组成右上角工具组（见 [0023](./decisions/0023-state-group-picker-canvas-toolbar.md)）；当前状态组的未绑定触发与动作警告聚合为右下角带数量的警告按钮，点击后向上展开详情，条目进入对应 inspector（见 [0024](./decisions/0024-canvas-pending-notices.md)）；非静息状态组的画布底部另有浅色圆形“添加动作组”入口（见 [0011](./decisions/0011-blueprint-title-menu.md)、[0015](./decisions/0015-title-breadcrumb-and-end-menu.md)、[0017](./decisions/0017-floating-create-action-affordance.md)、[0020](./decisions/0020-explicit-state-group-picker.md)、[0021](./decisions/0021-state-group-picker-canvas-context-bar.md)、[0022](./decisions/0022-canvas-floating-gear-menu.md)），缩放和重置保留在画布角落，不提供输入方式选择。画布铺满工作区，初始适配不为预览预留右上角宽度，预览与属性不占布局列、不随画布变换；初始视图与重置把图内容包围盒居中（内容高于视口时保持顶部对齐），手动平移或缩放后取景归用户，预览卡避让只作兜底；窄窗口预览默认折叠，属性局部滚动（见 [0027](./decisions/0027-initial-view-centers-content.md)、[0009](./decisions/0009-canvas-first-workspace.md)）。
- 试演使用真实翻牌、动作生命周期和时长；重触发先回落，再执行最新目标。
- 控制台只保留 `交互蓝图` 一个动作创作一级入口；全量动作独立为节点，多入口共享节点，未连接动作仍可编辑与试演。素材总览退出正式路径。
- 同组的 `动作模板` 页是只读理解 / 浏览入口（2026-10-02 裁决、已实现 MVP）：可试演模板但不保存任何配置，蓝图 inspector 的“查看动作模板”只是携带上下文跳转，不改变唯一创作入口结论。方案见 [模板展览页方案](../../tasks/done/ZP-2026-0100-action-template-effect-viewer.md)。
- 蓝图 inspector 就地编辑停留时长、动作模板与触发方式；未绑定线路点击后就地修复，不再跳转编辑页（见 [0005](./decisions/0005-inline-behavior-and-trigger-editing.md)）。
- 正式控制台的普通已绑定线路支持右键“解除触发绑定”，解除关系后保留动作节点与其他绑定；standalone 保持只读（见 [0016](./decisions/0016-edge-binding-context-menu.md)）。
- MVP 前使用 Inspector 创建或修改触发关系；端口连线实现已经撤回并暂缓。未来须先验证完整交互原型和可靠的保存/撤销边界，不能照搬旧实现重新开工（见 [0019](./decisions/0019-defer-port-binding-before-mvp.md) 与 [复审报告](../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md)）。
- 动作节点卡只保留封面、名字、素材计数与异常状态标记；素材明细、模板、时长、回落目标与常态状态 chip 统一由 inspector 承接，hub 节点为一行标题加一行角色说明（见 [0012](./decisions/0012-node-card-visual-first.md)）。
- inspector 内部按「身份与触发 chips → 异常修复提示 → 动作素材 → 行为参数 → 折叠的动作信息 → 试演命令」排序：触发入口不再单列摘要章节，回落目标、播放类型与技术 token 收进默认收起的 `动作信息` disclosure，避免在可编辑控件之前重复陈述同一批事实（见 [0028](./decisions/0028-inspector-action-first-hierarchy.md)）。
- inspector 动作素材使用三列等宽图像网格：正常素材只显示图像，封面与禁用由角标表达，超过三张自然换行；素材名留在悬停提示、无障碍名称与预览标题中，点击大图和「管理素材」的既有分工不变（见 [0029](./decisions/0029-inspector-material-thumbnail-grid.md)）。
- 素材管理页的素材池复用桌宠套组卡：媒体区在上、信息与操作在下，默认三列并排（960px 两列、760px 单列 340px 居中）；媒体区通栏高 260px，图片约 179×240，点击打开大图预览，Escape 先关预览并恢复焦点。管理页保留常驻编辑操作，不照搬 inspector 的三列纯图卡（见 [0030](./decisions/0030-material-pool-suite-style-grid.md)）。
- 画布采用统一输入：滚动平移、Shift＋滚轮横向平移、Ctrl/⌘＋滚动或捏合缩放，均支持左键或中键拖动；不区分设备或平台（见 [0010](./decisions/0010-unified-canvas-input.md)）。缩放围绕指针，拖动结束不触发节点或线路，重置恢复初始视图。
- 内部编辑子页保持蓝图导航选中并提供返回命令；返回后恢复状态组、所选动作、缩放、画布平移和 inspector 滚动。

这些规则的完整约束见 [收敛纲领](./authoring-convergence-principles.md) 与 [interaction-model.md](./interaction-model.md)，决策依据见 [decision 索引](./decisions/README.md)。当前控制台一级工作区与 standalone 验证帧共用线路和试演基线，入口收敛只作用于正式控制台；代码与阶段性路线以 [开发路线](../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md) 为准，本次画布布局实施与验收见 [ZP-2026-0037](../../tasks/done/ZP-2026-0037-blueprint-canvas-workspace.md)。

## 文档地图

| 文档 | 状态 | 用途 |
| --- | --- | --- |
| [README.md](./README.md) | active | 目录职责、事实层级、阅读顺序和维护触发 |
| [authoring-convergence-principles.md](./authoring-convergence-principles.md) | active | 动作创作唯一入口、对象层级、迁移纪律和验收门槛 |
| [interaction-model.md](./interaction-model.md) | active | 工作区对象、默认状态、输入与反馈契约 |
| [decisions/README.md](./decisions/README.md) | active | 决策日志索引与格式约定 |
| [decisions/0001-edge-triggered-execution.md](./decisions/0001-edge-triggered-execution.md) | accepted | 线路点击触发、节点点击选择、默认静止 |
| [decisions/0002-single-runtime-preview.md](./decisions/0002-single-runtime-preview.md) | accepted | 单一 runtime 预览、真实阶段、重触发与停止 |
| [decisions/0003-blueprint-as-primary-console-surface.md](./decisions/0003-blueprint-as-primary-console-surface.md) | accepted / partial superseded | 交互蓝图替代动作总览，成为正式控制台一级工作区 |
| [decisions/0004-single-action-authoring-entry.md](./decisions/0004-single-action-authoring-entry.md) | accepted | 动作创作只保留交互蓝图一个一级入口，编辑页降为内部子流程 |
| [decisions/0005-inline-behavior-and-trigger-editing.md](./decisions/0005-inline-behavior-and-trigger-editing.md) | accepted | 行为参数与触发绑定就地进入 inspector，未绑定线路就地修复 |
| [decisions/0006-independent-action-nodes.md](./decisions/0006-independent-action-nodes.md) | accepted | 独立动作节点、多入口与素材总览退场 |
| [decisions/0007-material-manager-secondary-window.md](./decisions/0007-material-manager-secondary-window.md) | accepted | 蓝图内素材管理使用二级窗口 |
| [decisions/0008-selected-node-route-preview.md](./decisions/0008-selected-node-route-preview.md) | accepted | 选中节点后从预览标题栏播放其绑定线路 |
| [decisions/0009-canvas-first-workspace.md](./decisions/0009-canvas-first-workspace.md) | accepted / partial superseded | 全幅画布、窗口控件行工具、固定预览与按需属性卡 |
| [decisions/0010-unified-canvas-input.md](./decisions/0010-unified-canvas-input.md) | accepted | 统一滚动平移与修饰键 / 捏合缩放，移除设备选择 |
| [decisions/0011-blueprint-title-menu.md](./decisions/0011-blueprint-title-menu.md) | accepted / partial superseded | 标题下拉菜单承接新增动作、重置和预览折叠 |
| [decisions/0012-node-card-visual-first.md](./decisions/0012-node-card-visual-first.md) | accepted | 节点卡只保留封面 / 名字 / 素材计数 / 异常标记，细节折叠进 inspector |
| [decisions/0013-traveler-execution-feedback.md](./decisions/0013-traveler-execution-feedback.md) | accepted | 光点沿线飞行表达触发与回落迁移，移除虚线回边 |
| [decisions/0014-preview-dock-top-left.md](./decisions/0014-preview-dock-top-left.md) | accepted / partial superseded | 预览卡停靠画布左上角，初始适配不再预留右侧宽度 |
| [decisions/0015-title-breadcrumb-and-end-menu.md](./decisions/0015-title-breadcrumb-and-end-menu.md) | accepted / partial superseded | 标题归位为面包屑，命令入口收至标题行右端 |
| [decisions/0016-edge-binding-context-menu.md](./decisions/0016-edge-binding-context-menu.md) | accepted | 既有触发线路提供解除绑定上下文菜单 |
| [decisions/0018-controlled-trigger-port-binding.md](./decisions/0018-controlled-trigger-port-binding.md) | superseded by 0019 | 已撤回端口连线方案，保留历史 |
| [decisions/0019-defer-port-binding-before-mvp.md](./decisions/0019-defer-port-binding-before-mvp.md) | accepted | MVP 前使用属性绑定，保存复审问题与重启条件 |
| [decisions/0020-explicit-state-group-picker.md](./decisions/0020-explicit-state-group-picker.md) | accepted / partial superseded | 移除页面标题，状态组选择器显性 pill 化 |
| [decisions/0021-state-group-picker-canvas-context-bar.md](./decisions/0021-state-group-picker-canvas-context-bar.md) | accepted / partial superseded | 状态组 pill 移入画布上下文条，窗口控件行只留命令入口 |
| [decisions/0022-canvas-floating-gear-menu.md](./decisions/0022-canvas-floating-gear-menu.md) | accepted / partial superseded | 命令入口齿轮化并沉入画布，移除蓝图窗口控件行 |
| [decisions/0023-state-group-picker-canvas-toolbar.md](./decisions/0023-state-group-picker-canvas-toolbar.md) | accepted / partial superseded | 状态组选择器移到齿轮左侧，采用同高小圆角下拉框 |
| [decisions/0024-canvas-pending-notices.md](./decisions/0024-canvas-pending-notices.md) | accepted | 未绑定触发与动作警告收进右下角待处理弹层 |
| [decisions/0025-transparent-floating-preview.md](./decisions/0025-transparent-floating-preview.md) | rejected | 预览去卡片化的透明悬浮方案（已实现并撤回） |
| [decisions/0026-frosted-preview-card.md](./decisions/0026-frosted-preview-card.md) | accepted | 预览卡实心白底改半透磨砂，容器身份保留 |
| [decisions/0027-initial-view-centers-content.md](./decisions/0027-initial-view-centers-content.md) | accepted | 初始视图把画布内容居中，预览避让降为兜底 |
| [decisions/0028-inspector-action-first-hierarchy.md](./decisions/0028-inspector-action-first-hierarchy.md) | accepted | inspector 动作内容优先，触发 / 模板摘要折叠为二级信息 |
| [decisions/0029-inspector-material-thumbnail-grid.md](./decisions/0029-inspector-material-thumbnail-grid.md) | accepted | inspector 动作素材使用三列图像网格 |
| [decisions/0030-material-pool-suite-style-grid.md](./decisions/0030-material-pool-suite-style-grid.md) | accepted | 素材管理页使用套组式大图卡片 |

## 开放问题

- 键盘操作中如何在密集线路间建立稳定、可理解的焦点顺序。
- 交互蓝图接入可编辑草稿后，运行中修改素材或参数如何作用于下一次试演。
- 哪些素材字段适合进入 inspector，哪些应继续使用聚焦子界面（行为侧已由 0005 定案：时长、模板、触发绑定就地编辑）。

开放问题在没有评审结论前不应被实现细节默认定案。形成稳定结论后，应新增 decision 并同步更新 [interaction-model.md](./interaction-model.md)。
