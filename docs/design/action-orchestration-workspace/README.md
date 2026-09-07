# 动作编排工作区设计空间

> 状态：active
> 建立日期：2026-09-04
> 适用范围：ComfyUI 式桌宠动作编排工作区的长期视觉与交互设计

## 为什么单独建目录

动作编排工作区不是现有动作字段表单的一次局部改版。它同时涉及动作创作入口、画布对象、触发线路、动作组节点、运行反馈、inspector、缩放与窄窗口退化；这些决策会跨越多个开发波次，并持续吸收既有动作编辑能力。

本目录用于持续维护这项工作的界面级事实和设计决策，避免长期规则散落在 playground 实现记录、评审对话或单次开发路线中。

## 文档边界

本目录负责：

- 工作区的信息层级、对象角色和点击语义；
- 动作创作入口、内部子流程与返回上下文的收敛原则；
- 线路、节点、选中态、执行态和回落反馈的视觉 / 交互规则；
- 重要方案取舍、替代关系和后续影响；
- 控制台一级工作区与 standalone 验证帧共同遵守的界面契约。

本目录不负责：

- scheduler、orchestrator 或 runtime 的实际触发裁决；
- `actionGroupsV2`、trigger binding 或 `.zpet` 的持久化 contract；
- 某一波次的代码任务、测试结果和视觉 QA 历史；
- 动作编排运行时、持久化和保存路径的实现细节。

上述内容分别以 `docs/architecture/`、`docs/tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md` 和 `docs/product/动作编辑产品说明.md` 为准。

## 阅读顺序

1. [INDEX.md](./INDEX.md)：当前文档地图、已接受决策与开放问题。
2. [authoring-convergence-principles.md](./authoring-convergence-principles.md)：动作创作唯一入口、对象层级、迁移纪律和验收门槛。
3. [interaction-model.md](./interaction-model.md)：工作区对象、默认状态和交互契约。
4. [decisions/README.md](./decisions/README.md)：决策日志索引和维护方式。
5. [decisions/0004-single-action-authoring-entry.md](./decisions/0004-single-action-authoring-entry.md)：动作创作只保留交互蓝图一个一级入口。

进入代码前还应按 UI 工作流阅读上层事实源：

1. [../ui-north-star.md](../ui-north-star.md)
2. [../ui-agent-contract.md](../ui-agent-contract.md)
3. [../ui-governance.md](../ui-governance.md)
4. [../modern-desktop-tool-ui-design.md](../modern-desktop-tool-ui-design.md)
5. [../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md](../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md)

## 事实层级

- `ui-north-star.md` 和 UI governance 文档决定项目全局气质、密度与共享表面规则。
- 本目录决定动作编排工作区专属的视觉和交互规则。
- `decisions/` 解释某条规则为什么成立、替代了什么以及怎样演进。
- active development 路线记录代码现状、待办、验证和阶段性实现；它不能覆盖本目录的已接受交互决策。
- 产品或运行时边界发生变化时，应回填对应 product / architecture 文档，不能只改本目录。

## 维护触发

出现以下任一变化时，应在同一任务中更新本目录：

- 线路不再代表一次触发事件，或一次点击的执行范围改变；
- 默认静止、手动触发、执行中、回落后状态发生改变；
- 节点点击开始承担选择 / 检查以外的行为；
- 选中态与执行态的视觉区分发生改变；
- 新增可编辑连线、分支、循环、多入口或线路级 inspector；
- 工作区成为正式产品入口，或评审决定停止该方向。
- 动作素材、行为编辑或新增动作在蓝图与内部子流程之间的归属发生变化。

修改既有已接受决策时，不直接抹掉原文；新增一条 decision，并在旧 decision 中标明被替代关系。
