ID: ZP-2026-0010
Kind: feature
Priority: P1
Title: 桌宠交互蓝图工作区开发路线
Owner: qzq
Created: 2026-09-04
Updated: 2026-11-29
Scope: action-orchestration
Source: docs/navigation/2026-09-04-action-orchestration-workflow-ui-research.md
Parent: -
Children: ZP-2026-0100, ZP-2026-0101, ZP-2026-0102, ZP-2026-0103, ZP-2026-0106, ZP-2026-0187
External-Issue: -
Severity: -
Depends-On: -
Related: docs/design/action-orchestration-workspace/README.md, docs/material/reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md

# 桌宠交互蓝图工作区开发路线

## 当前交接摘要（2026-11-29）

- 2026-11-29 完成状态组导航观感返工：标签栏改为画布顶部居中悬浮的分段按钮组，质感与缩放工具、齿轮等画布浮动控件统一；按钮只保留组名单行（删除逐组线路数），容器高度与其他画布控件对齐；实时预览上移与工具组同排，工具栏左占位器为预览保留安全区，任何画布宽度都不遮挡。频率控件与齿轮组成右端簇并保持内容最小宽度，极窄时按钮组内部横向滚动；默认状态组、tablist / roving tabindex 不变。决策见 [0033](../../design/action-orchestration-workspace/decisions/0033-state-group-segmented-buttons.md)，验证记录：控制台蓝图 1280×720 / 1100×760 / 820×620 / 560×420（DPR 2）检查通过，含自由活动频率控件窄画布无遮挡、切换与 hover 状态确认。
- 2026-11-28 完成交互蓝图状态组导航切片：默认进入动作节点最多的组，顶部标签显示组名与线路数；已更新 [0032](../../design/action-orchestration-workspace/decisions/0032-state-group-tabs-and-default.md) 和交互模型。当前实现与验收入口见下方代码落点和本轮验证记录。
- 独立验收任务 [ZP-2026-0187](../done/ZP-2026-0187-blueprint-state-group-tabs.md) 已完成。1100×760、820×620、560×420 浏览器检查、全量测试、构建与文档门禁通过。
- 阶段状态：本任务最初的 demo 验证范围已于 2026-09-07 完成（Wave 0–4 与 Go + Iterate 结论），此后只作为交互蓝图工作区的**父级路线任务**存在。工作区已作为正式控制台一级入口交付，不再有 standalone demo 阶段的未完成项。
- 当前没有已立项的剩余切片。新需求按可独立验收的切片建子任务（`Parent: ZP-2026-0010`），交付后在下方「里程碑」登记一行，不在本页追加验收流水。
- 当前事实入口：[动作编辑产品说明](../../product/动作编辑产品说明.md)、[工作区交互模型](../../design/action-orchestration-workspace/interaction-model.md)、[决策日志](../../design/action-orchestration-workspace/decisions/README.md)。
- 长期规则已由 `docs/design/action-orchestration-workspace/decisions/` 的 32 条决策承接；本页只维护路线、血缘与里程碑，不重复记录规则。
- 2026-09-04 至 2026-10-25 的 36 次逐项验收（含入口 URL、视口尺寸、DPR、度量与结论）已归档到 [交互蓝图工作区验收历史](../../material/reports/blueprint-workspace-acceptance-history-2026-09-to-2026-10.md)。需要追溯“某次改动当时怎么验的”查该报告，不要从本页翻旧记录。
- 本页不再保留历史验收框：被 [0009](../../design/action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)（画布为主）、[0012](../../design/action-orchestration-workspace/decisions/0012-node-card-visual-first.md)（节点卡只留封面 / 名字 / 素材计数）、[0028](../../design/action-orchestration-workspace/decisions/0028-inspector-action-first-hierarchy.md)（取消 inspector 触发摘要）取代的旧标准已删除，避免被读成“工作区验收未完成”。

## 范围与边界

### 目标

把动作素材、动作行为参数和触发方式从分散页面收进同一条可读、可改的创作链路：用户能在一屏内看到「某触发在什么条件下执行哪个动作、用哪些素材、持续多久、结束后回到哪里」，并在不丢失上下文的前提下就地编辑。

### 已完成的核心假设

1. 运行态桌宠、生命周期线路总览与动作局部编排可以在同一工作流表面呈现。
2. 选中动作组后 inspector 能承接预览、素材池、行为参数与异常状态。
3. 工作流视图可以复用 `PetActionEditorModel` / `actionGroupsV2` 的事实，不需要先重写运行时。
4. 画布在桌面控制台窗口尺寸下可读，窄窗口有顺序式 fallback，不把移动端作为产品目标。

验证证据与当时的度量见归档报告，不在本页重复。

### 非目标

- 允许用户任意创建节点、拖拽建立任意连接、循环或条件分支。
- 将节点坐标、画布连线或技术 token 写入 `actionGroupsV2` 或 `.zpet` portable manifest。
- 新增第三方图编辑器或 UI 框架。
- 以静态介绍页、营销式 hero 或多张概念卡片代替真实工作区验证。
- 改写 scheduler、orchestrator、runtime 或 trigger binding contract。

### 数据原则

- `actionGroupsV2`、trigger bindings、素材资产引用和现有 action editor model 继续是事实来源。
- 工作流 view model 只负责把领域事实投影为节点和边。
- 节点位置、缩放、折叠和选中状态属于 workspace metadata，不进入运行时 contract。
- 画布连接只表达已经存在的关系；可视化不得暗示任意多入口编辑已经受支持。

## 里程碑

细化决策（0013–0027 等）未逐条列入；完整状态、日期与替代关系以 [决策日志](../../design/action-orchestration-workspace/decisions/README.md) 为准。

| 日期 | 交付 | 长期依据 |
| --- | --- | --- |
| 2026-09-04 | standalone 蓝图 demo 建立；从节点列表转向运行态工作流（运行舞台 + 跨状态总览 + 受控线路画布） | [调查](../../navigation/2026-09-04-action-orchestration-workflow-ui-research.md) |
| 2026-09-04 | 交互基线定为默认静止、点击线路触发单次链路，不做自动轮播 | [0001](../../design/action-orchestration-workspace/decisions/0001-edge-triggered-execution.md) |
| 2026-09-05 | 单一常驻 runtime 预览接管线路试演 | [0002](../../design/action-orchestration-workspace/decisions/0002-single-runtime-preview.md) |
| 2026-09-05 | 正式控制台迁移第一波；动作总览按「减字 + 大画布 + 入口提位」返工 | — |
| 2026-09-06 | 交互蓝图成为控制台一级工作区，旧 `workflow` 总览入口删除 | [0003](../../design/action-orchestration-workspace/decisions/0003-blueprint-as-primary-console-surface.md) |
| 2026-09-06 | 沉浸式工作台布局与 standalone 单行 chrome 收敛 | [0003](../../design/action-orchestration-workspace/decisions/0003-blueprint-as-primary-console-surface.md) |
| 2026-09-07 | 动作创作收敛为唯一入口；行为参数与触发绑定就地进入 inspector | [0004](../../design/action-orchestration-workspace/decisions/0004-single-action-authoring-entry.md)、[0005](../../design/action-orchestration-workspace/decisions/0005-inline-behavior-and-trigger-editing.md) |
| 2026-09-07 | Wave 4 评审给出 Go + Iterate；demo 阶段完成 | [收敛纲领](../../design/action-orchestration-workspace/authoring-convergence-principles.md) |
| 2026-09-08 | 节点从全部动作投影，触发关系独立生成连线；素材总览退出正式路径 | [0006](../../design/action-orchestration-workspace/decisions/0006-independent-action-nodes.md) |
| 2026-09-09 | 选中节点后主播放按钮复用线路试演，不再区分两种预览语义 | [0008](../../design/action-orchestration-workspace/decisions/0008-selected-node-route-preview.md) |
| 2026-09-10 | 画布平移与指针锚定缩放；触控板 / 鼠标输入适配 | — |
| 2026-09-16 | 输入规则统一（滚动平移、Ctrl/⌘＋滚动或捏合缩放），移除设备选择 | [0010](../../design/action-orchestration-workspace/decisions/0010-unified-canvas-input.md) |
| 2026-09-16 | 新增动作与状态组选择收进标题菜单并统一样式 | [0011](../../design/action-orchestration-workspace/decisions/0011-blueprint-title-menu.md) |
| 2026-09-16 | 全幅画布、固定预览与按需属性卡（独立切片 ZP-2026-0037） | [0009](../../design/action-orchestration-workspace/decisions/0009-canvas-first-workspace.md) |
| 2026-10-04 | 节点卡视觉优先收敛：只留封面、名字、素材计数与异常 chip | [0012](../../design/action-orchestration-workspace/decisions/0012-node-card-visual-first.md) |
| 2026-10-12 | 蓝图 playground 默认框架纵向溢出修复 | — |
| 2026-10-20 | 命令入口齿轮化并沉入画布，移除蓝图窗口控件行 | [0022](../../design/action-orchestration-workspace/decisions/0022-canvas-floating-gear-menu.md) |
| 2026-10-21 | 未绑定触发与动作提醒收进画布右下角待处理事项弹层 | [0024](../../design/action-orchestration-workspace/decisions/0024-canvas-pending-notices.md) |
| 2026-10-25 | inspector 改为动作内容优先；素材改三列图卡；素材管理页改套组式大图卡片 | [0028](../../design/action-orchestration-workspace/decisions/0028-inspector-action-first-hierarchy.md)、[0029](../../design/action-orchestration-workspace/decisions/0029-inspector-material-thumbnail-grid.md)、[0030](../../design/action-orchestration-workspace/decisions/0030-material-pool-suite-style-grid.md) |
| 2026-11-28 | 默认进入动作最多的状态组，导航改为展示各组线路数的横向标签栏 | [0032](../../design/action-orchestration-workspace/decisions/0032-state-group-tabs-and-default.md) |
| 2026-11-29 | 状态组导航改为画布顶部居中悬浮分段按钮组（单行组名、与画布浮动控件同高），实时预览上移与工具组同排 | [0033](../../design/action-orchestration-workspace/decisions/0033-state-group-segmented-buttons.md) |

## 子任务与相关切片

直接登记为 `Parent: ZP-2026-0010` 的子任务：

| 任务 | 状态 | 范围 |
| --- | --- | --- |
| [ZP-2026-0100](../done/ZP-2026-0100-action-template-effect-viewer.md) | done | 动作模板只读浏览入口 |
| [ZP-2026-0101](../done/ZP-2026-0101-action-template-definition-and-authoring.md) | done | 动作模板定义与创作 |
| [ZP-2026-0102](../done/ZP-2026-0102-action-template-runtime-consistency.md) | done | 动作模板运行时一致性 |
| [ZP-2026-0103](../done/ZP-2026-0103-action-template-catalog-convergence.md) | done | 动作模板目录收敛 |
| [ZP-2026-0106](../done/ZP-2026-0106-action-template-registry-single-source.md) | done | 动作模板注册表单源 |

依赖本任务或与本路线并行的独立切片：

| 任务 | 状态 | 关系 |
| --- | --- | --- |
| [ZP-2026-0014](../done/ZP-2026-0014-blueprint-independent-action-nodes.md) | done | 独立动作节点实现，Related |
| [ZP-2026-0034](../done/ZP-2026-0034-console-collapsible-navigation.md) | done | 控制台折叠导航 |
| [ZP-2026-0037](../done/ZP-2026-0037-blueprint-canvas-workspace.md) | done | 全幅画布布局与三档验收 |
| [ZP-2026-0120](../done/ZP-2026-0120-blueprint-edge-unbind-menu.md) | done | 线路解绑菜单 |
| [ZP-2026-0121](../deferred/ZP-2026-0121-blueprint-controlled-trigger-port-binding.md) | deferred | 受控端口连线，重启条件见 [0019](../../design/action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md) |
| [ZP-2026-0187](../done/ZP-2026-0187-blueprint-state-group-tabs.md) | done | 默认状态组与横向状态组标签 |

## 剩余范围与开放问题

**当前没有已立项的剩余切片。** 工作区已进入稳定维护，新需求按下面的方式推进：

1. 先在 [动作编排工作区索引](../../design/action-orchestration-workspace/INDEX.md) 的开放问题里确认是否已有结论，避免重开已决策题目。
2. 需要独立验收时新建子任务并写 `Parent: ZP-2026-0010`；一次会话可回滚的小改动按提交或 `docs/records/` 记录，不建任务。
3. 交付后在本页「里程碑」加一行，长期规则写进对应 decision。

已明确暂缓、不排期的方向：

- **受控端口连线**：维护者已确认撤回并在 MVP 前暂缓，重启条件与布局回归见 [0019](../../design/action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md) 与 [复审报告](../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md)。
- **设计空间开放问题**（键盘焦点顺序、运行中修改如何作用于下一次试演、哪些素材字段进 inspector）仍无定论，需要评审结论后才实现，见工作区索引。

## 代码落点

- `src/action-authoring/action-workflow-workspace.ts`：正式 authoring renderer、交互装配与 workspace state。
- `src/action-authoring/pet-action-orchestration-workflow-view-model.ts`：领域事实到节点 / 边的投影，含单元测试。
- `src/action-authoring/pet-action-workflow-preview.ts`：suite projection 和隔离 runtime preview adapter。
- `src/action-authoring/blueprint-action-inspector.ts`：属性卡渲染与折叠层级。
- `src/action-authoring/pet-action-workflow-dropdown.ts`：蓝图命令菜单的焦点、键盘与关闭行为。
- `src/styles/action-authoring-workflow.css`：正式 console 和 standalone 共享的画布样式。
- `src/playground/pet-playground-action-orchestration-workflow-demo.ts`：仅保留历史导入路径兼容；standalone demo 由 `pet-playground-registry.ts` 适配。
- `src/console/action-editor-material-pool.ts`、`src/styles/action-editor-material-pool.css`：素材管理页的套组式卡片与预览层。
- `src/playground/pet-playground-registry.ts`、`src/styles.css`：demo 注册与样式导入顺序。

## 文档回填

- `docs/design/action-orchestration-workspace/`：已承接 30 条长期视觉 / 交互决策与交互模型，后续交互变化必须同步维护。
- `docs/product/动作编辑产品说明.md`：工作区成为正式 authoring 入口后已更新。
- 验收证据已归档到 `docs/material/reports/`，任务正文不再承载流水记录。
- `docs/product/桌宠编辑模型.md`：动作组与状态组的用户心智若再发生稳定变化时更新。
- `docs/architecture/`：只有当 workflow view model、workspace metadata 或 transition contract 成为稳定边界时才更新。

## 完成定义

原始 demo 阶段（真实数据投影、节点可选、inspector 可读、三档桌面窗口 QA、Go / Iterate / No-Go 评审）已于 2026-09-07 达成并记录。

作为父级路线任务，本页不设统一的完成定义：它会一直留在 `doing/` 用于登记新的切片。触发关闭的条件是工作区不再有新需求立项，届时把仍有效的结论合入产品与设计文档、把历史留在归档报告，再将本任务移入 `done/`。
