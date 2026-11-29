# 动作编排工作区决策日志

本目录记录会长期影响动作编排工作区交互心智、视觉语义或迁移边界的设计决策。实现步骤、测试记录和临时实验结果仍写入 active development 路线。

## 索引

| 编号 | 决策 | 状态 | 日期 |
| --- | --- | --- | --- |
| [0001](./0001-edge-triggered-execution.md) | 线路代表一次触发事件；默认静止；点击线路触发，点击节点只选择 | accepted | 2026-09-04 |
| [0002](./0002-single-runtime-preview.md) | 常驻单一 runtime 预览；静态节点；真实阶段与受控重触发 | accepted | 2026-09-05 |
| [0003](./0003-blueprint-as-primary-console-surface.md) | 交互蓝图替代动作总览，成为控制台一级工作区 | accepted / partial superseded by 0004 | 2026-09-06 |
| [0004](./0004-single-action-authoring-entry.md) | 动作创作只保留交互蓝图一个一级入口 | accepted | 2026-09-07 |
| [0005](./0005-inline-behavior-and-trigger-editing.md) | 行为参数与触发绑定就地进入蓝图 inspector；未绑定线路就地修复 | accepted | 2026-09-07 |
| [0006](./0006-independent-action-nodes.md) | 动作节点独立存在，多入口共享节点，素材总览退出正式路径 | accepted | 2026-09-08 |
| [0007](./0007-material-manager-secondary-window.md) | 蓝图内素材管理使用二级窗口 | accepted | 2026-09-09 |
| [0008](./0008-selected-node-route-preview.md) | 选中节点后从预览标题栏播放其绑定线路 | accepted | 2026-09-09 |
| [0009](./0009-canvas-first-workspace.md) | 全幅画布、窗口控件行工具、固定预览与按需属性卡 | accepted / partial superseded by 0010 / 0011 | 2026-09-16 |
| [0010](./0010-unified-canvas-input.md) | 统一滚动平移与修饰键 / 捏合缩放，移除设备选择 | accepted | 2026-09-16 |
| [0011](./0011-blueprint-title-menu.md) | 标题下拉菜单承接新增动作、重置和预览折叠 | accepted / partial superseded by 0015 | 2026-09-16 |
| [0012](./0012-node-card-visual-first.md) | 节点卡只保留封面与识别，细节折叠进 inspector | accepted | 2026-10-04 |
| [0013](./0013-traveler-execution-feedback.md) | 光点沿线飞行表达触发与回落迁移，移除虚线回边 | accepted | 2026-10-04 |
| [0014](./0014-preview-dock-top-left.md) | 预览卡停靠画布左上角，初始适配不再预留右侧宽度 | accepted | 2026-10-04 |
| [0015](./0015-title-breadcrumb-and-end-menu.md) | 标题归位为面包屑，命令入口收至标题行右端 | accepted / partial superseded by 0020 | 2026-10-05 |
| [0016](./0016-edge-binding-context-menu.md) | 既有触发线路提供解除绑定上下文菜单 | accepted | 2026-10-11 |
| [0017](./0017-floating-create-action-affordance.md) | 蓝图底部提供浅色添加动作组浮动入口 | accepted | 2026-10-11 |
| [0018](./0018-controlled-trigger-port-binding.md) | 触发源端口到动作组节点的受控连线 | superseded by 0019 | 2026-10-12 |
| [0019](./0019-defer-port-binding-before-mvp.md) | 撤回端口连线实现，MVP 前使用属性绑定，原型验证后再评估重启 | accepted | 2026-10-12 |
| [0020](./0020-explicit-state-group-picker.md) | 移除页面标题，状态组选择器显性 pill 化 | accepted / partial superseded by 0021、0023 | 2026-10-20 |
| [0021](./0021-state-group-picker-canvas-context-bar.md) | 状态组 pill 移入画布上下文条，窗口控件行只留命令入口 | accepted / partial superseded by 0022、0023 | 2026-10-20 |
| [0022](./0022-canvas-floating-gear-menu.md) | 命令入口齿轮化并沉入画布，移除蓝图窗口控件行 | accepted / partial superseded by 0023 | 2026-10-20 |
| [0023](./0023-state-group-picker-canvas-toolbar.md) | 状态组选择器与齿轮并排，采用小圆角下拉框 | accepted / partial superseded by 0024、0032 | 2026-10-20 |
| [0024](./0024-canvas-pending-notices.md) | 画布待处理事项收进右下角警告弹层 | accepted | 2026-10-21 |
| [0025](./0025-transparent-floating-preview.md) | 预览去卡片化，桌宠透明悬浮于画布 | rejected（实现后判定丢失边界感，已撤回） | 2026-10-22 |
| [0026](./0026-frosted-preview-card.md) | 预览卡实心白底改半透磨砂，容器身份保留 | accepted | 2026-10-22 |
| [0027](./0027-initial-view-centers-content.md) | 初始视图把画布内容居中，预览避让降为兜底 | accepted | 2026-10-22 |
| [0028](./0028-inspector-action-first-hierarchy.md) | inspector 以动作内容优先，派生摘要折叠为二级信息 | accepted / partial superseded by 0031 | 2026-10-25 |
| [0029](./0029-inspector-material-thumbnail-grid.md) | inspector 动作素材使用三列图像网格 | accepted | 2026-10-25 |
| [0030](./0030-material-pool-suite-style-grid.md) | 素材管理页使用套组式大图卡片 | accepted | 2026-10-25 |
| [0031](./0031-inspector-header-title-only.md) | inspector 头部收敛为对象标题，触发入口不再以 kicker / chips 重复 | accepted | 2026-11-28 |
| [0032](./0032-state-group-tabs-and-default.md) | 初次进入默认展示动作最多的状态组，并以横向标签导航 | accepted / partial superseded by 0033 | 2026-11-28 |
| [0033](./0033-state-group-segmented-buttons.md) | 状态组导航改为画布顶部居中的分段按钮组 | accepted | 2026-11-29 |

## 状态

- `proposed`：正在评审，不能作为实现硬约束。
- `accepted`：当前设计基线，后续实现与评审应遵守。
- `superseded`：已被后续 decision 替代，保留用于追溯。
- `rejected`：明确不采用，保留原因防止重复讨论。

## 新增或替代决策

- 只有长期交互、产品或迁移边界的取舍需要独立 decision；普通视觉参数直接修改对应规范，验证留在任务或提交中。
- 新 decision 保留状态、日期、背景、决定、影响和关联文档。改变既有长期取舍或重启被否决方案时，新旧文档互标 `supersedes` / `superseded by`，保留原决定及理由；既有记录不因本规则精简而删除。
- 同步受影响的规范正文与本页决策表；[工作区索引](../INDEX.md) 仅在入口变化时更新，不复制参数、决策表或验收记录。
