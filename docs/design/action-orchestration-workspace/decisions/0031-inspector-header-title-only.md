# 0031：inspector 头部收敛为对象标题，触发入口不再以 kicker / chips 重复

> 状态：accepted
> 日期：2026-11-28
> 影响范围：正式控制台与 standalone 蓝图的 inspector 头部
> 关系：partial supersedes [0028](./0028-inspector-action-first-hierarchy.md) 的「触发入口改为标题下一行只读 chips」；0028 的章节顺序、折叠「动作信息」与修复提示边界继续有效

## 背景

维护者审阅选中动作（「接听通讯」）的 inspector 时指出，头部「动作属性 · 用户反馈」kicker 与标题下的「菜单反馈」chip 没有承载多少信息，却很占位置。核对实现后确认两处都是重复陈述：

- **kicker**：状态组名已由画布右上角的状态组选择器承担；「动作属性 / 触发属性」的自我描述由面板内容（动作素材与行为参数，或触发绑定控件）直接表达。
- **逐入口触发 chips**：与行为参数里可逐条编辑的「触发方式」选择器同源同文，同一动作的同一入口在卡片上出现两遍；未绑定触发的来源 chip 由绑定区自身的说明文案表达。

未连接动作在画布节点上不显示状态 chip（[0012](./0012-node-card-visual-first.md) 规定节点只标记 warning / danger 常态例外），因此「未连接」是头部 chips 中唯一仍提供增量信息的标记。

## 决定

1. 移除 inspector 头部的「动作属性 / 触发属性 · 状态组」kicker，头部第一行直接是对象标题。
2. 移除已绑定动作的逐入口触发 chips 与未绑定触发的来源 chip；触发入口统一由行为参数的「触发方式」选择器表达，standalone 只读帧由折叠的「动作信息」承接。
3. 未连接动作保留单个「未连接」chip，作为头部唯一的常态例外标记，与「仅异常出现」的模板回退 badge 同一约定。
4. 0028 确立的 inspector 章节顺序（身份 → 修复提示 → 动作素材 → 行为参数 → 折叠「动作信息」→ 试演命令）不变。

## 影响与边界

- 代码：`renderInspector()` 头部删除 kicker 行；原 `renderInspectorTriggerChips` 收敛为 `renderInspectorDisconnectedChip`，仅未连接动作渲染。样式移除 inspector 头部的 kicker 覆写，chips 容器样式保留给「未连接」标记；头部改为 `align-items: center`，让 × / ⋯ 与单行标题共享中心线（kicker 移除后原 `flex-start` 顶对齐会使按钮组相对标题视觉下沉）。
- 测试：头部逐入口 chips 与未绑定来源 chip 断言改为不存在；未连接动作断言「未连接」chip 保留并继续锁定共享 chip 类。

## 验收记录

- 2026-11-28，`http://localhost:1420/?view=console-smoke&scenario=blueprint-notices&section=blueprint`（Kimi Code 内置浏览器，DPR 2）。三档观察：1100×760（fit 缩放后实际视口 1034×714）、820×620、560×420，画布与 inspector 均无横向溢出；选中已绑定动作（害羞反馈组）头部为单行标题，× / ⋯ 与标题垂直居中对齐（配套修复：header `align-items` 由 `flex-start` 改 `center`）；触发入口只出现在行为参数的「触发方式」中，不再头部重复。未连接动作（思考反馈组）头部保留单个「未连接」chip；警告动作（摸头反馈组 · 无素材）修复提示紧贴标题；未绑定触发（AI 情绪 · 害羞）头部仅标题 + ×，绑定区自说明。560×420 档画布缩放 65%。截图仅保留在本机会话，不提交 Git。
- 测试：`pet-playground-action-orchestration-workflow-demo.test.ts` 更新——已绑定动作头部不再渲染触发 chips、未绑定触发不再渲染来源 chip、未连接动作断言「未连接」chip 并锁定共享 chip 类；`npm test`、`npm run build`、`npm run docs:check` 全量通过。

## 关联文档

- [0028：inspector 以动作内容优先，派生摘要折叠为二级信息](./0028-inspector-action-first-hierarchy.md)
- [0012：节点卡只保留封面与识别，细节折叠进 inspector](./0012-node-card-visual-first.md)
- [交互模型](../interaction-model.md)
