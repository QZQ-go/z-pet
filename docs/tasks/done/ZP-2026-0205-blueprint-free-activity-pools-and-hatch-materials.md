ID: ZP-2026-0205
Kind: feature
Title: 蓝图折叠大型自由活动池，Hatch 支持单组多张表情
Created: 2026-12-07
Updated: 2026-12-08
Related: ZP-2026-0010

# 蓝图折叠大型自由活动池，Hatch 支持单组多张表情

## 当前交接摘要

交互蓝图在默认取景装不下完整随机池时提供可展开的汇总线路，池成员取自实际调度路由。Hatch 已支持同组 19 个表情与静息素材一起通过计划、任务展开、构包和导入。当前规则见[交互模型](../../design/action-orchestration-workspace/interaction-model.md#默认状态)及[制包链路](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md)。

## 开工时的场景与验收约定

菲比啾比 0.4.0 的随机自由活动池包含 19 个动作组，每组一张图。它们都展示 5 秒后回静息，只由同一个调度入口触发。现有蓝图把 19 个动作逐一连到静息节点，截图中缩到 52% 仍只能看到部分表情。对于这类换图表演，制作者可以把图片放进同一个动作组；对于确有许多独立动作的套组，蓝图也需要易读的初始视图。以下两项可独立开发、验收。

### 交互蓝图

- 用随机池成员数、可用画布尺寸和初始适配缩放验证折叠时机。少量分支可以清楚显示时沿用当前布局。大型池首次进入时用一条连线和「随机自由活动 · 19 个动作」这样的可展开入口呈现。数量按该调度路由实际引用的动作组计算。
- 验收时使用 19 个独立单图动作的旧包场景。用户应能找到每个成员、选中查看属性、指定试演，再回到折叠视图。有额外点击入口的动作仍能从该入口找到。折叠只影响画布投影，编辑和播放始终指向原动作 ID。
- 对照一组 19 张素材、少量独立动作和空池。单组多图应显示一个普通动作节点和素材数量，成员图片仍由现有素材网格承载。按 UI 工作流在三档窗口核对初始可读性、键盘展开和收起，以及预览和属性面板的遮挡情况，再确定折叠阈值。

实现入口见[蓝图视图模型](../../../src/action-authoring/pet-action-orchestration-workflow-view-model.ts)、[画布工作区](../../../src/action-authoring/action-workflow-workspace.ts)和[现有选择与试演交互](../../design/action-orchestration-workspace/interaction-model.md)。

### Hatch 动作计划

- 开放包的素材池可表达单组 19 张图。Hatch 动作计划的工具 schema 和运行时校验目前都把每组上限设为 16，整份计划另有 128 张素材、48 KiB 的预算。调整单组容量，让一组 19 张自由活动表情与必需的静息动作可以一起通过。
- 同样的 16 上限还在两处，需随本任务一并调整：仓库内 vendored 的 zpet v2 组装器（`ops/authoring/vendor/zpet-tool-v2/bgremove/zpet_v2.py`，lock 的 `componentVersion` 为 0.3.2）在作者配置边界拒绝每组超过 16 张；[角色动作计划](../../../.agents/skills/zpet-character-production/references/action-plan.md)写明「每组含 1–16 个素材」。上游 z-pet-tool 0.3.4（2026-12-08，提交 `75c165cd4e3f9dc0cca8a0af12117a233caa9737`）已把 `zpet assemble` 的单组上限放开到 128，与整包素材总上限一致，本仓库把 lock 更新到该版即可同步。菲比啾比 0.5.0 把十九个表情包组合成一组 19 张素材时，先撞到的就是 vendored 副本外的这一行（当时用上游工作区直接构包）。
- 用同一份计划覆盖工具声明、运行时校验、生成任务展开和构包结果。验收包应包含一个自由活动组及其 19 个可区分的素材项，导入后能在该组查看全部素材。以现有小计划和超出整份计划预算的输入分别验证兼容与拒绝行为。

实现入口见[Hatch 动作计划](../../../ops/pi/hatch-action-plan.mjs)、[制包链路](../../architecture/assets/zpet-hatch-authoring-pipeline.done.md)和[开放包资源预算](../../../src/suite/pet-suite-package-format.ts)。

## 验收证据

### 交互蓝图

2026-12-08 在正式控制台的隔离浏览器场景复测，DPR 1。旧包场景用 19 张不同的内置小 Z 图片复现 19 个独立单图动作及 5 秒回静息，并为首个动作增加摸头触发。入口为 [大型自由活动池](http://127.0.0.1:1420/?view=console-smoke&scenario=blueprint-pool-large)，截图存于 Git 忽略的 `local/qa/zp0205/`。

| 窗口 | 可用画布 | 初始缩放 | 汇总按钮 | 页面横向与纵向溢出 |
| --- | --- | --- | --- | --- |
| 1100 × 760 | 880 × 716 | 100% | 260 × 80 | 0 px |
| 820 × 620 | 820 × 576 | 100% | 260 × 80 | 0 px |
| 560 × 420 | 560 × 376 | 65% | 169 × 52 | 0 px |

- 三档初始视图均显示一条池线路和 19 个动作的汇总入口。Enter 展开并聚焦首个成员，键盘可选中第 19 个动作查看属性和试演，Space 收起并恢复汇总入口焦点。560 × 420 下连续按 Tab，19 个成员逐一获得焦点且中心都可点击。折叠时摸头线路独立试演首个动作。展开实时预览并选择该动作后，汇总入口、选中节点、预览与属性卡两两交叠面积均为 0 px²。
- [单组 19 张素材](http://127.0.0.1:1420/?view=console-smoke&scenario=blueprint-pool-materials)三档均显示一个普通动作节点，属性网格 19 张图均解码且 URL 唯一。[两动作的小池](http://127.0.0.1:1420/?view=console-smoke&scenario=blueprint-pool-small)保留普通分支，[空池](http://127.0.0.1:1420/?view=console-smoke&scenario=blueprint-pool-empty)无动作节点。
- 自动化覆盖调度路由引用 19 项且同状态组含池外动作、画布足够高时展开、保留额外触发与原动作 ID、收起时继续试演，以及展开和收起无编辑事件。

### Hatch

- [共享验收计划](../../../contracts/hatch-action-plan-expression-pool.v1.json)包含 1 张静息图与同一自由活动组下的 19 个表情。Pi 工具声明与运行时校验、Rust 校验和任务展开使用同一份计划。原生测试核对 20 个任务各自的组 ID、素材 ID 和 prompt，并用合成图执行实际的图像处理、QA、vendored 组装器及应用包校验。
- 组装器和应用随包组件锁定在 z-pet-tool `0.3.4`（`75c165cd4e3f9dc0cca8a0af12117a233caa9737`）。验收包经离线导入链路写入临时隔离数据根并回读，确认 1 个静息组、1 个自由活动组及该组 19 个唯一素材 ID 和资产引用。包 SHA-256 为 `1c57029762ecd25d8adab2c8657cdd61866b71ee6f42843e6ad34ba30615430e`，本机包和导入回执存于 Git 忽略的 `local/qa/zp0205/`，可用共享计划和测试复现。
- Pi 与 Rust 测试均覆盖既有小计划、128 个素材通过、129 个素材拒绝，以及超出 48 KiB 拒绝。`cargo test --lib commands::hatch_tasks` 通过 66 项，1 项需要真实 Grsai 的既有用例保持忽略。`cargo test --lib commands::authoring_component` 通过 4 项。

### 仓库门禁

- `npm test` 通过 6,479 项，跳过 1 项。`npm run build`、`npm run docs:check`、`git diff --check` 通过。
