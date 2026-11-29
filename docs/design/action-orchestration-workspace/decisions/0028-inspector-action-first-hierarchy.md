# 0028：inspector 以动作内容优先，派生摘要折叠为二级信息

> 状态：accepted / partial superseded by [0031](./0031-inspector-header-title-only.md)
> 日期：2026-10-25
> 影响范围：正式控制台与 standalone 蓝图的 inspector 信息层级、章节顺序与折叠边界
> 关系：细化 [0005](./0005-inline-behavior-and-trigger-editing.md) 的行为参数就位范围，沿用 [0012](./0012-node-card-visual-first.md)「细节从画布移进 inspector」的结论；不改变任何触发 / 试演语义；头部 kicker 与逐入口触发 chips 由 [0031](./0031-inspector-header-title-only.md) 移除

## 背景

维护者审阅选中「害羞反馈组」的 inspector 时指出：卡片顶部整段「触发摘要」与「动作模板摘要」对用户并不重要，应该降为二级信息。核对实现后确认这两段是同一批事实的第三遍陈述：

- **触发入口**：画布上就是 inbound 线路与边标签（`点击身体`、`AI 情绪 · 害羞`），inspector 的行为参数还有可逐条修改的「触发方式」选择器；摘要行是纯只读 `li`，没有点击、跳转或编辑能力。
- **回落目标**：view model 里是 `STATE_GROUP_FALLBACK_LABEL[stateGroupId]`，同一状态组内每个动作都是同一常量，画布 hub 已写明「出发点 · 默认回落目标」。
- **模板 / 播放类型 / 动作组停留**：正是行为参数里「动作模板」「播放类型」「停留时长」控件的只读副本。

代价是可操作的区域被挤出视口：2026-10-25 在 `1100x760` 实测，这两段占掉卡片顶部 392px（153 + 239），行为参数与「试演动作」整段落在折叠线以下，用户必须先读三遍同一批事实才碰到能改的东西。同时「模板回退 / 无可用素材」的修复指引反而埋在这两段中段。

## 决定

1. inspector 顺序固定为：**身份（标题 + 触发 chips + 异常标记）→ 异常修复提示 → 动作素材 → 行为参数 → 折叠的「动作信息」→ 试演 / 查看动作模板**。
2. 「触发摘要」「动作模板摘要」两个章节取消。触发入口改为标题下的一行只读 chips（每个入口一张，未连接动作显示单个「未连接」chip）；未绑定触发仍以「触发属性」语义进入既有绑定流，chip 显示触发来源，不渲染动作信息折叠区与修复提示。
3. 回落目标、播放类型、动效组成、模板 id、基础姿态槽位、所需动作时长、触发绑定 token 合并进单个默认收起的 `动作信息` disclosure（`<details>`），沉到行为参数之后；可编辑态下播放类型已由行为参数只读展示，折叠区不再重复。
4. 修复提示（模板回退 / 未选模板 / 无可用素材）提升为标题之后的第一块内容，仅对动作对象渲染；它不进入折叠区，也不依赖用户展开任何控件。
5. 模板兼容性只在 `模板回退` 时以 warning chip 出现在标题区；`兼容当前姿态`、`系统默认` 属于常态，不再单独强调（与 0012 对常态 chip 的裁决一致）。
6. 未绑定触发的就地绑定流程、线路点击试演、素材管理与内部子流程入口全部不变。

## 影响与边界

- 代码：`src/playground/blueprint-action-inspector.ts` 拆为三个导出——修复提示、兼容性 chip、折叠的动作信息；`renderInspector()` 在 `src/playground/pet-playground-action-orchestration-workflow-demo.ts` 内重排章节。样式只新增 chips 容器与折叠区密度/发丝线规则，复用 `.pet-ui-disclosure`、`.pet-ui-list-row` 与 `.pet-ui-tag`，没有新组件。
- 只读无法消除的派生事实（回落目标、模板与姿态槽位、动效 token）继续可查，只是不再占据首屏；因此 0012 的「细节折叠进 inspector，零信息损失」前提仍成立。
- inspector 的滚动归属不变：`.pet-action-workflow__inspector-host` 仍是局部滚动容器，卡片本身不获得第二层滚动。
- 素材列表密度、行为参数字段形态、试演命令位置（卡片底部 action row）不在本次调整范围。若后续继续压缩首屏，优先考虑素材行的横向排布，而不是再折叠行为参数。

## 验收记录

- 2026-10-25，`http://127.0.0.1:1420/?view=console&section=blueprint`（ego-browser，DPR 2，开发套组 `猫娘小Z`、选中「害羞反馈组」）。`1100x760`：卡片内容 940px（旧顺序约 1330px），滚动视口 610px，首屏可见身份、3 条素材与行为参数前两个字段；折叠区 40px，`scrollWidth` 无横向溢出。`820x620`：卡片宽 270px，两枚触发 chip 单行（176px）无换行溢出。`560x420`：chip 折为两行，卡片与画布均无横向溢出，`560` 档缩放 65%。
- standalone 审阅帧（`?view=playground&demo=action-orchestration-workflow&frame=standalone`）保持只读：chip 与折叠区正常，播放类型仍由折叠区承接（该帧的行为参数只展示模板与时长），无修复提示误报。
- 测试：`pet-playground-action-orchestration-workflow-demo.test.ts` 新增/更新 4 条——旧摘要章节不再存在、触发 chips 与折叠区内容、章节顺序（素材 → 行为参数 → 动作信息 → 试演）、可编辑态不重复播放类型、修复提示位于素材区之前、未绑定触发只保留来源 chip 与绑定控件；`npm test` 与 `npm run build` 全量通过。截图仅保留在本机会话，不提交 Git。

## 关联文档

- [0005：行为参数与触发绑定就地进入蓝图 inspector](./0005-inline-behavior-and-trigger-editing.md)
- [0012：节点卡只保留封面与识别，细节折叠进 inspector](./0012-node-card-visual-first.md)
- [交互模型](../interaction-model.md)
- [控制台 UI 设计](../../control-console-ui-design.md)
- [动作编排工作区索引](../INDEX.md)
