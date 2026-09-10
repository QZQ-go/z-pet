# 动作编排工作区索引

本页是 ComfyUI 式桌宠动作编排 UI 的设计入口。它只汇总当前有效结论和文档状态；实现进度与视觉 QA 记录继续放在 active development 路线中。

## 当前基线

- 工作区默认静止，不自动轮播线路或阶段。
- 一条可执行线路代表一次明确的触发事件，不只是节点之间的装饰连接。
- 点击线路触发该线路对应的单次链路，并显示触发、动作、回落反馈。
- 单次链路回落完成后恢复静止，不自动切换到下一条线路。
- 点击动作节点只选择 / 检查对象并同步 inspector，不触发链路。
- 预览标题栏保持两个控制：节点刚选中且存在可执行绑定时，主按钮播放该节点的第一条线路；完成播放或直接触发线路后，主按钮恢复为重播最近一次试演；停止按钮保持独立。
- 选中态和执行态是两个独立维度，必须使用不同视觉反馈。
- 编辑器内常驻一个隔离 runtime 预览，节点仅展示静态状态或封面。
- 试演使用真实翻牌、动作生命周期和时长；重触发先回落，再执行最新目标。
- 控制台只保留 `交互蓝图` 一个动作创作一级入口；全量动作独立为节点，多入口共享节点，未连接动作仍可编辑与试演。素材总览退出正式路径。
- 蓝图 inspector 就地编辑停留时长、动作模板与触发方式；未绑定线路点击后就地修复，不再跳转编辑页（见 [0005](./decisions/0005-inline-behavior-and-trigger-editing.md)）。
- 画布区分触控板与鼠标输入：触控板双指平移、捏合缩放，鼠标滚轮缩放，均支持左键或中键拖动；Mac 默认触控板并记住本机选择。缩放围绕指针，拖动结束不触发节点或线路，重置恢复初始视图。
- 内部编辑子页保持蓝图导航选中并提供返回命令；返回后恢复状态组、所选动作、缩放、画布平移和 inspector 滚动。

这些规则的完整约束见 [收敛纲领](./authoring-convergence-principles.md) 与 [interaction-model.md](./interaction-model.md)，决策依据见 [0001](./decisions/0001-edge-triggered-execution.md)、[0002](./decisions/0002-single-runtime-preview.md)、[0003](./decisions/0003-blueprint-as-primary-console-surface.md)、[0004](./decisions/0004-single-action-authoring-entry.md)、[0005](./decisions/0005-inline-behavior-and-trigger-editing.md)、[0006](./decisions/0006-independent-action-nodes.md)、[0007](./decisions/0007-material-manager-secondary-window.md) 与 [0008](./decisions/0008-selected-node-route-preview.md)。当前控制台一级工作区与 standalone 验证帧共用线路和试演基线，入口收敛只作用于正式控制台；代码与阶段性路线以 [开发路线](../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md) 为准。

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

## 开放问题

- 键盘操作中如何在密集线路间建立稳定、可理解的焦点顺序。
- 交互蓝图接入可编辑草稿后，运行中修改素材或参数如何作用于下一次试演。
- 哪些素材字段适合进入 inspector，哪些应继续使用聚焦子界面（行为侧已由 0005 定案：时长、模板、触发绑定就地编辑）。

开放问题在没有评审结论前不应被实现细节默认定案。形成稳定结论后，应新增 decision 并同步更新 [interaction-model.md](./interaction-model.md)。
