ID: ZP-2026-0205
Kind: feature
Title: 蓝图折叠大型自由活动池，Hatch 支持单组多张表情
Created: 2026-12-07
Updated: 2026-12-07
Related: ZP-2026-0010

# 蓝图折叠大型自由活动池，Hatch 支持单组多张表情

菲比啾比 0.4.0 的随机自由活动池包含 19 个动作组，每组一张图。它们都展示 5 秒后回静息，只由同一个调度入口触发。现有蓝图把 19 个动作逐一连到静息节点，截图中缩到 52% 仍只能看到部分表情。对于这类换图表演，制作者可以把图片放进同一个动作组；对于确有许多独立动作的套组，蓝图也需要易读的初始视图。以下两项可独立开发、验收。

## 交互蓝图

- 用随机池成员数、可用画布尺寸和初始适配缩放验证折叠时机。少量分支可以清楚显示时沿用当前布局。大型池首次进入时用一条连线和「随机自由活动 · 19 个动作」这样的可展开入口呈现。数量按该调度路由实际引用的动作组计算。
- 验收时使用 19 个独立单图动作的旧包场景。用户应能找到每个成员、选中查看属性、指定试演，再回到折叠视图。有额外点击入口的动作仍能从该入口找到。折叠只影响画布投影，编辑和播放始终指向原动作 ID。
- 对照一组 19 张素材、少量独立动作和空池。单组多图应显示一个普通动作节点和素材数量，成员图片仍由现有素材网格承载。按 UI 工作流在三档窗口核对初始可读性、键盘展开和收起，以及预览和属性面板的遮挡情况，再确定折叠阈值。

实现入口见[蓝图视图模型](../../../src/action-authoring/pet-action-orchestration-workflow-view-model.ts)、[画布工作区](../../../src/action-authoring/action-workflow-workspace.ts)和[现有选择与试演交互](../../design/action-orchestration-workspace/interaction-model.md)。

## Hatch 动作计划

- 开放包的素材池可表达单组 19 张图。Hatch 动作计划的工具 schema 和运行时校验目前都把每组上限设为 16，整份计划另有 128 张素材、48 KiB 的预算。调整单组容量，让一组 19 张自由活动表情与必需的静息动作可以一起通过。
- 同样的 16 上限还在两处，需随本任务一并调整：仓库内 vendored 的 zpet v2 组装器（`ops/authoring/vendor/zpet-tool-v2/bgremove/zpet_v2.py`，lock 的 `componentVersion` 为 0.3.2）在作者配置边界拒绝每组超过 16 张；[角色动作计划](../../../.agents/skills/zpet-character-production/references/action-plan.md)写明「每组含 1–16 个素材」。上游 z-pet-tool 0.3.4（2026-12-08，提交 `75c165cd4e3f9dc0cca8a0af12117a233caa9737`）已把 `zpet assemble` 的单组上限放开到 128，与整包素材总上限一致，本仓库把 lock 更新到该版即可同步。菲比啾比 0.5.0 把十九个表情包组合成一组 19 张素材时，先撞到的就是 vendored 副本外的这一行（当时用上游工作区直接构包）。
- 用同一份计划覆盖工具声明、运行时校验、生成任务展开和构包结果。验收包应包含一个自由活动组及其 19 个可区分的素材项，导入后能在该组查看全部素材。以现有小计划和超出整份计划预算的输入分别验证兼容与拒绝行为。

实现入口见[Hatch 动作计划](../../../ops/pi/hatch-action-plan.mjs)、[制包链路](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md)和[开放包资源预算](../../../src/suite/pet-suite-package-format.ts)。
