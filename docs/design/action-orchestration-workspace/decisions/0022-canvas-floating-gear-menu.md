# 0022：命令入口齿轮化并沉入画布，移除蓝图窗口控件行

> 状态：accepted / partial superseded by [0023](./0023-state-group-picker-canvas-toolbar.md)（选择器与齿轮并排，扩大上下文条的工具避让范围）与 [0024](./0024-canvas-pending-notices.md)（未绑定触发移出顶部上下文条）；浮动齿轮与移除窗口控件行的决定继续有效
> 日期：2026-10-20
> 影响范围：正式控制台与 standalone 蓝图的画布浮动层与窗口 chrome 行
> 关系：supersedes [0021](./0021-state-group-picker-canvas-context-bar.md) 中"窗口控件行只保留右端 ⋯ 命令菜单"的位置约定；0021 的状态组 pill 画布上下文条、0020 的 pill 形态与无页面标题决定继续有效

## 背景

0021 之后窗口控件行只剩右端一个 ⋯ 幽灵触发器。维护者实机评审指出该入口太不显眼：⋯ 语义模糊、尺寸小，且整条窗口控件行为一个低频命令入口保留，垂直空间性价比低。维护者提出改为齿轮图标悬浮于蓝图画布之上，并移除已无承载物的浅灰窗口控件行，让蓝图铺满页面。

## 决定

1. 蓝图窗口控件行（`.pet-console-blueprint-titlebar`）整体移除，不再渲染；macOS 保留顶部系统行（红绿灯与侧栏开关所在行），该行不再承接任何蓝图内容。窗口拖动继续由独立的 `.pet-shell-titlebar-drag-region`（macOS）与自定义标题栏（Windows）承担，蓝图区从未承担拖动职责。
2. 命令入口触发器由 ⋯ 文本改为齿轮图标（stroke SVG），直接浮动在画布视口右上角（top / right 12px，z-index 高于按需 inspector），与状态组 pill、缩放工具共用白底细边框投影的浮动语言；弹层继续对齐触发器右缘。
3. 按需 inspector 顶部下移为齿轮让位（默认 top 50px、窄容器 44px），形成稳定的"右上齿轮 → 下方属性卡"右栏；画布上下文条右端同步收缩（默认 right 50px、窄容器 44px），未绑定触发入口不伸到齿轮下方。
4. 菜单内容（新增动作…、重置画布、收起 / 展开实时预览）、两菜单互斥、listbox / option 勾选与键盘行为不变；菜单 DOM 留在工作区内，不再向 shell titlebar slot 迁移，事件委托与清理随之简化。standalone 帧的 titlebar 保留返回按钮，slot 不再承接蓝图控件。

## 影响

- 窗口 chrome 行回归纯系统层，蓝图成为画布全覆盖工作区；齿轮语义比 ⋯ 明确，可发现性提升。
- 齿轮在 inspector 打开时仍然可见可用，不与属性卡重叠；inspector 可用高度略减，由局部滚动承接。
- 0015 / 0020 / 0021 的菜单内容、无页面标题、pill 形态与上下文条约定继续有效；本条替代"命令入口位于窗口控件行右端"的位置约定。

## 关联文档

- [0021：状态组 pill 移入画布上下文条](./0021-state-group-picker-canvas-context-bar.md)
- [0020：移除页面标题，状态组选择器显性 pill 化](./0020-explicit-state-group-picker.md)
- [0009：画布为主的工作区与按需属性卡](./0009-canvas-first-workspace.md)
- [交互模型](../interaction-model.md)
