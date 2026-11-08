# 动作编排工作区索引

本页按问题定位规范、决策与实施记录；当前参数和验收结果在对应正文维护。

## 当前基线

| 要确认的问题 | 正文入口 |
| --- | --- |
| 创作入口、对象层级与迁移边界 | [收敛纲领](./authoring-convergence-principles.md) |
| 节点、inspector 与素材管理规则 | [交互模型：对象角色](./interaction-model.md#对象角色)；管理页窄窗尺寸补充见 [0030](./decisions/0030-material-pool-suite-style-grid.md) |
| 画布、菜单、预览卡与初始取景 | [交互模型：画布与固定工具层](./interaction-model.md#画布与固定工具层) |
| 正式入口、standalone 边界与子流程返回 | [交互模型：入口与子流程](./interaction-model.md#入口与子流程)、[与运行时的边界](./interaction-model.md#与运行时的边界) |
| 静止、线路试演、重触发与解绑 | [交互模型：默认状态](./interaction-model.md#默认状态)、[线路点击触发](./interaction-model.md#线路点击触发) |
| 节点选择、播放控制与执行反馈 | [交互模型：节点点击选择](./interaction-model.md#节点点击选择)、[选中节点线路播放](./interaction-model.md#选中节点线路播放)、[状态视觉分离](./interaction-model.md#状态视觉分离) |
| 平移、缩放、键盘与窄窗输入 | [交互模型：可达性与输入](./interaction-model.md#可达性与输入) |
| 动作模板只读浏览入口及与蓝图的关系 | [控制台设计：动作模板展览页](../control-console-ui-design.md#动作模板展览页action-templates)；定名裁决与 MVP 交付见 [ZP-2026-0100](../../tasks/done/ZP-2026-0100-action-template-effect-viewer.md) |
| 端口连线暂缓原因与重启条件 | [0019](./decisions/0019-defer-port-binding-before-mvp.md) 与 [复审报告](../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md) |

## 文档地图

- [README.md](./README.md)：目录职责、事实层级和维护边界。
- [decisions/README.md](./decisions/README.md)：全部决策编号、状态、日期与历史替代关系；本页不重复维护决策表。
- [ZP-2026-0010](../../tasks/doing/ZP-2026-0010-blueprint-workspace-roadmap.md)：工作区路线、子任务血缘与里程碑；逐次验收见 [验收历史](../../material/reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md)。
- [ZP-2026-0037](../../tasks/done/ZP-2026-0037-blueprint-canvas-workspace.md)：全幅画布布局的实施与验收。

## 开放问题

- 键盘操作中如何在密集线路间建立稳定、可理解的焦点顺序。
- 交互蓝图接入可编辑草稿后，运行中修改素材或参数如何作用于下一次试演。
- 哪些素材字段适合进入 inspector，哪些应继续使用聚焦子界面（行为侧已由 0005 定案：时长、模板、触发绑定就地编辑）。

开放问题在没有评审结论前不应被实现细节默认定案。形成稳定结论后，更新 [interaction-model.md](./interaction-model.md)，是否新增 decision 按 [决策日志规则](./decisions/README.md#新增或替代决策) 判断。
