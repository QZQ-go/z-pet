# 0023：状态组选择器与齿轮并排，采用小圆角下拉框

> 状态：accepted / partial superseded by 0024、0032
> 日期：2026-10-20
> 影响范围：正式控制台与 standalone 蓝图的画布浮动工具
> 关系：partial supersedes [0020](./0020-explicit-state-group-picker.md) 的 pill 形态、[0021](./0021-state-group-picker-canvas-context-bar.md) 的选择器位置与 [0022](./0022-canvas-floating-gear-menu.md) 的右上角工具避让范围；无页面标题、无领域窗口控件行和齿轮菜单行为继续有效；未绑定触发顶部入口由 [0024](./0024-canvas-pending-notices.md) 替代；状态组下拉框由 [0032](./0032-state-group-tabs-and-default.md) 替代

## 背景

维护者通过实机截图提出将「用户反馈」选择器移到设置齿轮左侧，并采用小圆角矩形，让它更像下拉框；确认后实施。原胶囊与未绑定触发标签形态接近，且靠近实时预览，筛选工具的归属不够清楚。

## 决定

1. 状态组选择器与齿轮组成画布右上角浮动工具组，选择器在左、齿轮在右；固定于视口，不随画布平移缩放。
2. 两个控件同高、间距 8px、圆角 8px，共用 surface、细边框与轻阴影。选择器宽 120px，文字左对齐、线形下箭头靠右；切换状态组不改变工具位置。默认高 30px，窄画布高 28px。
3. 状态组弹层向下展开并对齐选择器右缘，保持选中勾选、方向键、Home / End、Escape、Tab 与两个菜单互斥行为。
4. 未绑定触发仍放在预览卡右侧，宽画布避让完整工具组；画布宽度不超过 620px 时下移到工具组下方。Inspector 保持位于工具组下方。

## 影响

筛选和设置集中于右上角，实时预览与触发修复入口保持各自归属。只调整控件布局与形态，不改变状态组数据、触发绑定或试演规则。

## 关联文档

- [交互模型](../interaction-model.md)
- [当前 UI 参考页面](../../ui-reference-surfaces.md)
- [控制台设计](../../control-console-ui-design.md)
