# 0005：行为参数与触发绑定就地进入蓝图 inspector

> 部分被替代：动作组单一触发的编辑约束于 2026-09-08 由 [0006](./0006-independent-action-nodes.md) 替代。当前逐条编辑绑定并保留其他入口。

> 状态：accepted
> 日期：2026-09-07
> 影响范围：控制台蓝图 inspector、未绑定线路修复流、内部 `action-editor` 子页定位
> resolves（0004 部分未定项）：行为参数在 inspector 中的形态；未绑定线路的修复入口形态

## 背景

[0004](./0004-single-action-authoring-entry.md) 确认动作创作收敛到交互蓝图后，仍留下两个开放问题：哪些字段适合进入 inspector、行为参数在 inspector 中采用什么形态。当时的落地状态是：inspector 提供只读行为摘要与「编辑行为」跳转按钮，行为修改必须进入内部 `动作编辑` 子页完成。

Wave 3 的三条核心线路中，「不可用线路 → 触发绑定」需要离开蓝图、进入动作编辑页、定位触发控件再保存，一次简单绑定要跨越两个页面。同时，停留时长与动作模板都是单值、可即时验证、保存路径成熟的字段，具备就地编辑条件。

## 决定

1. 控制台蓝图 inspector 直接提供行为参数读写控件：停留时长（range，2000-20000ms、500ms 步进）、动作模板（select）、触发方式（select，按用户互动 / 调度器 / AI 聊天分组）。standalone 审阅帧保持默认只读，不挂载写入监听。
2. inspector 不再提供「编辑行为」子页跳转；「管理素材」继续作为素材子流程的上下文入口。
3. 点击不可用（未绑定）线路不再跳转动作编辑页，而是选中该链路并在 inspector 就地修复：普通触发提供目标动作组选择与「绑定触发」；随机自由活动池提供一键「绑定随机活动池」。绑定语义沿用现有 `persistTriggerRule`：先清除该动作组旧绑定与目标 token 旧绑定，再写入新映射。
4. 写入路径全部复用既有 action editor service：套组动作组走 `setActionEditorActionGroupSetting`，用户创建动作组走 `createdActionGroups` 持久化，触发绑定经 `updateActiveSuite` 同步套组与根级镜像。蓝图不建立第二套 preferences 拼装逻辑。
5. 播放类型等由模板派生的参数保持只读展示并说明来源；`authoringPolicy` 关闭可编辑性的字段（如静息锚点）保持只读态，不渲染可编辑控件。
6. 每个动作组当前只支持单一触发绑定；inspector 通过提示说明多入口需要复制动作组再分别绑定，不在画布内开放任意连线。
7. 内部 `action-editor` route 保留为合法兼容 route 与聚焦深链，蓝图 UI 不再主动引导进入。

## 影响

- 三条核心线路中的触发修复不再跨页；时长、模板、触发的修改在蓝图内闭环，保存后即时 toast 反馈并按最新套组事实重投影。
- inspector 行为区从只读摘要升级为读写控件，但画布、线路触发、选中态 / 执行态分离等既有交互契约不变。
- 0004 第 3 项中「编辑行为」按钮的表述由本决策演进；0004「未在本决策中确定」中的行为参数形态与未绑定线路修复形态两项就此定案。
- 内部 `动作编辑` 子页的常规流量预期下降，其在迁移期的去留与素材字段的 inspector 化仍保持开放。

## 未在本决策中确定

- 素材级操作（添加、启用 / 禁用、封面、恢复默认）是否以及哪些进入 inspector；
- 内部 `action-editor`、`assets`、`action-create` route 在完成全部迁移后的最终去留。

## 关联文档

- [交互蓝图动作创作收敛纲领](../authoring-convergence-principles.md)
- [交互模型](../interaction-model.md)
- [0004：动作创作只保留交互蓝图一个一级入口](./0004-single-action-authoring-entry.md)
- [动作编辑产品说明](../../../product/动作编辑产品说明.md)
- [开发路线与验收](../../../tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md)
