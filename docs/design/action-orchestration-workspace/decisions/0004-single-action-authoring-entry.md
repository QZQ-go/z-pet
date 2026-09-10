# 0004：动作创作只保留交互蓝图一个一级入口

> 状态：accepted（第 3 项中“编辑行为”入口已由 [0005](./0005-inline-behavior-and-trigger-editing.md) 演进为就地编辑）
> 日期：2026-09-07
> 影响范围：控制台 sidebar、immersive compact nav、动作创作子流程与返回上下文
> supersedes：0003 第 4 项关于三个编辑能力继续作为分组能力入口的表述
> 部分被替代：素材总览保留条款于 2026-09-08 由 [0006](./0006-independent-action-nodes.md) 替代。

## 背景

交互蓝图成为一级工作区后，控制台仍在同一分组并列展示 `交互蓝图`、`动作素材`、`动作编辑` 与 `新增动作`。这四个入口实际围绕同一个动作组对象工作，但导航把对象关系、素材详情、行为详情和创建命令表达成了四个同级产品模块。

用户已经确认继续收敛：动作素材和动作编辑应逐步回收到交互蓝图，控制台只保留一个动作创作入口。现有编辑页面已经承载成熟的 picker、保存、失败回滚和创建状态机，第一阶段不能因为入口收敛就同时删除这些能力。

## 决定

1. 控制台 sidebar 与 immersive compact nav 的动作创作分组只展示 `交互蓝图`。
2. `assets`、`action-editor` 和 `action-create` 继续作为内部子 route 保留，不再作为全局导航项。
3. 蓝图 inspector 继续提供动作组级“管理素材 / 编辑行为”，状态组工具栏继续提供“新增动作”；画布工具栏新增“素材总览”，承接跨动作组素材扫描，并在每次进入时默认展示全部动作组。
4. 进入任一内部子 route 时，全局导航保持 `交互蓝图` 选中，页头提供“返回交互蓝图”。旧 URL 直接进入内部 route 时也必须有返回出口。
5. 蓝图工作区状态由控制台会话持有。离开并返回时恢复状态组、所选动作、缩放和局部滚动；隔离 runtime 仍在离开时清理，返回后保持静息。
6. 套组导入或切换后的创作引导聚焦交互蓝图。
7. 后续编辑能力按照 [收敛纲领](../authoring-convergence-principles.md) 渐进迁移；在写入路径和交互能力完成迁移前，不删除内部 route。

## 影响

- 控制台顶层入口由 9 个收敛为 6 个，动作创作只占一个入口。
- 原有素材总览、素材池管理、行为参数与创建表单继续可达，保存语义不变。
- route registry 与 visible navigation 分离；内部 route 仍是合法 section，但不会出现在 sidebar 或 compact nav。
- 蓝图成为动作创作的稳定返回点，子流程不再互相充当并列首页。
- 后续将单个轻量字段接入 inspector 时，必须复用现有写入路径，并继续通过上下文往返测试。

## 未在本决策中确定

- 哪些素材操作适合直接进入 inspector；
- 行为参数在 inspector 中采用读写切换、二级窗口还是局部 disclosure（已由 [0005](./0005-inline-behavior-and-trigger-editing.md) 定案为读写一体的就地控件）；
- 未绑定线路点击后的修复入口形态（已由 [0005](./0005-inline-behavior-and-trigger-editing.md) 定案为就地绑定）；
- 内部 route 在完成全部迁移后是否删除，或继续保留为可深链的聚焦模式；

## 关联文档

- [交互蓝图动作创作收敛纲领](../authoring-convergence-principles.md)
- [交互模型](../interaction-model.md)
- [动作编辑产品说明](../../../product/动作编辑产品说明.md)
- [桌宠素材编辑流程](../../../product/桌宠素材编辑流程.md)
- [开发路线与验收](../../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md)
