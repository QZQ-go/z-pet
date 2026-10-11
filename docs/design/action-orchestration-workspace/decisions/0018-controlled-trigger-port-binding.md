# 0018：受控触发源端口连线

> 状态：proposed
> 日期：2026-10-11
> 影响范围：交互蓝图关系创建、触发 route 编辑、Inspector fallback
> supersedes：无；实现确认后将局部替代 0006 与 `interaction-model.md` 中“仍不允许在画布中任意拖线”的表述

## 背景

当前交互蓝图已经在画布上展示 hub 到动作组节点的触发线路，但触发源没有独立节点或端口。用户点击动作节点后，仍需在 Inspector 下拉框里添加或替换触发关系，造成“关系在画布上、编辑在侧栏”的空间割裂。

当前运行时并不是任意节点图：关系由固定 trigger token、单目标或随机池 route，以及 `idle` / `previous` 回落语义组成。直接开放 action → action 任意连线会让界面暗示当前 contract 不支持的分支、循环和脚本跳转。

## 决定提案

1. 在画布上把可编辑的普通 trigger token 投影为可见、可聚焦的 source chip / source port，按用户互动、AI 和调度器分组。
2. 动作组节点提供 target port；画布拖线只允许 `trigger source → action group`，不允许任意节点互连、回落边编辑、条件分支、循环或新建 trigger。
3. 从未绑定 source port 拖到合法动作节点时创建 single route；已有线路首个波次保持左键试演和右键解绑，后续波次再增加端点重绑与 Undo。
4. `scheduler.free-activity` 继续作为 pool route 走专用受控入口；idle anchor、working signal 等系统线路不开放普通拖写；跨状态目标继续由 Inspector 承接，直到全局 source 视图另行定案。
5. Inspector 下拉保留为键盘、无障碍、窄窗口和特殊 route 的等价编辑路径。端口拖拽必须与画布平移区分，只有从端口按下才进入 connect mode。
6. 关系写入以 canonical `actionRoutes` 为事实来源，legacy `triggerBindings` 只作为兼容投影。UI 不应通过 flat map 拼接 pool / 多目标关系。

## 影响

- 画布从只读关系投影升级为受控关系编辑表面，动作节点选择、线路试演和预览运行态保持独立。
- 需要为 workflow view model 建立 `actionRoutes` 适配层，并为绑定 / 解除 / 替换提供可测试的 route mutation 边界。
- 需要补充端口命中、拖拽取消、非法目标、键盘等价操作、Undo / 失败回滚和三档窗口视觉验收。
- 这条提案不会开放用户自定义状态机，也不会改变运行时 scheduler、orchestrator 或 completion contract。

## 关联

- [0006：独立动作节点](./0006-independent-action-nodes.md)
- [0016：既有触发线路提供解除绑定上下文菜单](./0016-edge-binding-context-menu.md)
- [动作编排工作区交互模型](../interaction-model.md)
- [ZP-2026-0121：交互蓝图受控端口连线与关系编辑](../../../tasks/ready/ZP-2026-0121-blueprint-controlled-trigger-port-binding.md)
