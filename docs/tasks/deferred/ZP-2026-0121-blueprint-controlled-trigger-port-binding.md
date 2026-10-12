ID: ZP-2026-0121
Kind: feature
Priority: P1
Title: 交互蓝图受控端口连线与关系编辑
Owner: qzq
Created: 2026-10-11
Updated: 2026-10-12
Scope: action-orchestration-workspace
Source: 用户确认交互蓝图关系编辑改造方向
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0010, ZP-2026-0109.2
Related: docs/design/action-orchestration-workspace/interaction-model.md, docs/design/action-orchestration-workspace/decisions/0016-edge-binding-context-menu.md, docs/tasks/done/ZP-2026-0120-blueprint-edge-unbind-menu.md, docs/design/action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md, docs/material/reports/blueprint-port-binding-decision-review-2026-10-12.md

# 交互蓝图受控端口连线与关系编辑

## 当前交接摘要

2026-10-12，维护者在复审后明确决定先撤回，MVP 前暂缓端口连线。`5e10680a` 的全部 `src/` 增量已经反向应用，恢复 `2cedb741` 第一父提交的运行时代码；任务移入 deferred，当前使用原有关系图示、线路试演和 Inspector 绑定。

已确认的布局、输入反馈、回落语义、交错撤销与随机池解绑问题及后续方案保留在 [复审报告](../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md)。当前产品决定和重启条件见 [0019](../../design/action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md)。下文原目标、方案和 Wave 计划为历史材料，不构成继续开发授权。

## 目标

让用户在交互蓝图中通过“触发源端口 → 动作组节点端口”创建触发关系，使画布成为关系编辑的主要入口，同时保持现有线路试演、节点选择、右键解绑和动作编辑上下文不变。

关系编辑采用受控端口连线，不引入任意节点图编辑器。可编辑关系只表达固定 trigger token 到动作组 route 的合法映射；动作组之间的任意跳转、条件分支、循环和新建 trigger 不在本任务范围内。

## 立项时的事实与代码入口

以下是实施前基线；当前实现及回归以文末进度和复审报告为准。

- 当前 SVG 线路由 hub 指向动作节点，画布没有真实触发源端口；实现见 [`pet-playground-action-orchestration-workflow-demo.ts`](../../../src/playground/pet-playground-action-orchestration-workflow-demo.ts) 的 `renderGraphCanvas`、`renderTriggerEdge`。
- 当前线路左键试演、节点点击选择，画布拖动只负责平移；端口拖线尚未存在。
- 当前动作绑定控件在 Inspector 中渲染为 `<select>`，未绑定触发通过目标动作组下拉和“绑定触发”按钮修复。
- 画布 view model 当前主要消费 `suite.triggerBindings`；canonical 关系事实是 `actionRoutes`，由 [`pet-action-routes.ts`](../../../src/suite/pet-action-routes.ts) 定义，支持单目标和随机池 route。
- 控制台蓝图事件目前通过 `triggerBindings` patch 写回，再由 [`pet-action-group-updates.ts`](../../../src/suite/pet-action-group-updates.ts) 转换 route。拖线若继续只写 flat map，会把复杂 pool / 多目标关系压缩为兼容投影。
- 既有设计基线要求线路代表触发事件、节点点击只选择，并明确禁止任意图连线。实现前需要新增一条 decision，把边界收敛为“允许受控 trigger source → action group 连线，但仍禁止任意节点图”。

## 方案边界

### 画布对象

- 左侧增加可见、可聚焦的触发源卡片或 source chip，按用户互动、AI、调度器分组；每个普通 trigger token 有稳定 source port。
- 动作节点增加 target port。节点仍由动作组事实投影，第一阶段不开放用户拖动节点或持久化节点坐标。
- hub 保留为状态锚点和回落参照，不冒充所有触发源。
- 已有线路继续使用现有 SVG 和命中层；线路标签仍表达触发名称。

### 指针与键盘语义

- 只有从 source port 按下才进入 connect mode；空白、节点和普通线路区域继续遵守平移、选择和试演语义。
- connect mode 显示 rubber-band 预览线，合法动作节点高亮，非法目标显示原因并回弹，不写入关系。
- 首个波次只支持未绑定 source → 当前画布动作节点。已有线路保持左键试演和右键解绑，避免把线路拖动和试演手势混在一起。
- 后续波次再支持已绑定线路的端点重绑；替换已有目标必须有明确反馈和 Undo。
- source port 和 target port 使用按钮 / ARIA 语义提供键盘等价流程；Inspector 下拉保留为精确编辑和窄窗口 fallback。

### Route 语义

- 普通 source drop 到动作节点表示 `selection: { type: 'single', actionGroupId }`。
- 一个动作节点可以接收多个 trigger source；未连接动作仍可编辑和试演。
- `scheduler.free-activity` 是 pool route，第一阶段不把它伪装成普通单线；保留现有“绑定随机活动池”入口，后续再设计专用 pool 节点 / 池端口。
- idle anchor、working signal 等系统线路不开放普通拖写。
- 跨状态组绑定先保留 Inspector 入口；首个波次只允许当前状态组画布中的可见动作节点。

## 分阶段计划

### Wave 0：契约与 canonical route 写入边界

- 新增 `0018-controlled-trigger-port-binding.md` decision，明确受控拖线边界，并标注对 `0006` 与 `interaction-model.md` 中“仍不允许画布任意拖线”表述的局部替代关系。
- 为蓝图 view model 增加 `actionRoutes → workflow source / chain` 适配层；关系展示不再只从 flat `triggerBindings` 推断。
- 新增显式 route mutation API，至少支持绑定 / 解除普通 single route，并返回 committed、unchanged、conflict、failed 等结果。
- 保留现有 Inspector 写入路径作为兼容入口；canonical route mutation 成功后统一重投影 legacy binding。
- 固定 token、动作组、不可用原因和跨状态目标的测试 fixture。

### Wave 1：未绑定触发源拖线 MVP

- 渲染普通未绑定 trigger source chip / port 和当前画布动作节点 target port。
- 实现 pointer capture、Escape 取消、合法性校验、ghost line、drop 回滚和拖线 / 平移手势分离。
- 成功 drop 后调用 route mutation，立即重渲染线路、Inspector 触发摘要和状态提示，并提供 Undo。
- 保持节点点击只选择、线路点击只试演、线路右键只解绑。

### Wave 2：既有线路端点重绑

- 支持从普通已绑定线路的 source 或 target 端点拖到另一个合法动作节点。
- 对 token 一对一替换给出可理解的覆盖反馈；失败时恢复旧 route。
- 保持动作多入口、未连接节点和其他 trigger route 不受影响。

### Wave 3：特殊 route 与可达性收敛

- 评估随机活动池的专用 pool 节点 / 池端口交互；在 contract 未扩展前不把 pool 拆成多条独立 single edge。
- 完成跨状态组关系的显式 fallback，决定是否提供全局触发源视图。
- 完善键盘焦点顺序、`Enter` / `Escape` / `Shift+F10`、读屏名称和窄窗口 Inspector 操作。

### Wave 4：验证与文档回填

- 补齐 view model、route mutation、pointer gesture、持久化重载、Undo / 失败回滚和 app integration 测试。
- 在 `1100x760`、`820x620`、`560x420` 验证端口命中、预览 / Inspector 遮挡、缩放平移冲突、页面级 overflow 和焦点可达性。
- 更新 `interaction-model.md`、`INDEX.md`、`动作编辑产品说明.md` 与任务路线；decision、产品和实现事实保持一致。

## 验收标准

### 关系创建与持久化

- 用户能在画布上识别普通触发源和动作组的连接端点。
- 从未绑定 source port 拖到合法动作节点后，线路立即出现，Inspector 摘要同步，刷新 / 重载后关系仍存在。
- 非法目标不会写入数据，并给出具体原因；Esc、空 drop、取消和保存失败都恢复原状态。
- 一个动作组可保留多个 trigger route；解绑一个 route 不删除动作组或其他 route。
- route 写入以 `actionRoutes` 为 canonical 事实，legacy `triggerBindings` 只作为兼容投影。

### 现有交互不回归

- 点击动作节点仍只选择，不触发预览。
- 点击既有线路或标签仍只试演一次；右键线路仍提供解除绑定。
- 平移、缩放、预览、Inspector 滚动和状态组切换不因端口拖拽出现误触发。
- Inspector 下拉能够完成与拖线等价的普通绑定，并继续承接 pool、系统线路和跨状态 fallback。

### 特殊语义与 UI

- 随机活动池、系统静息 / 工作信号不会被误显示为普通 single route。
- 端口、线路和运行态反馈不只依靠颜色表达；reduced-motion 下仍能理解状态。
- 三档窗口无页面级横向 overflow，无端口、节点、预览和 Inspector 重叠。

## 非目标、风险与回滚

- 非目标：引入 React Flow / 通用图编辑器、任意 action → action 连线、用户自定义 trigger、条件分支、循环图、回落边编辑、节点位置持久化。
- 最大技术风险是 view model 继续从 flat binding 投影关系，导致 pool / 多目标 route 被压平；Wave 0 必须先解决 canonical adapter 和 mutation 边界。
- 最大交互风险是端口拖拽与画布平移 / 线路试演冲突；必须限定端口命中区并使用 pointer capture，不通过全画布拖拽猜测意图。
- 若任一波次验证失败，可移除连接层并保留现有 Inspector 绑定路径；本任务不要求迁移旧数据，canonical route 不变即可回滚。

## 长期结论回填

实现完成后，把稳定结论回填到：

- `docs/design/action-orchestration-workspace/decisions/0018-controlled-trigger-port-binding.md`
- `docs/design/action-orchestration-workspace/interaction-model.md`
- `docs/design/action-orchestration-workspace/INDEX.md`
- `docs/product/动作编辑产品说明.md`
- `docs/tasks/doing/ZP-2026-0010-action-orchestration-workflow-demo.md`

任务完成前不得把“支持受控拖线”写成“支持任意图编辑”。

## 实现与复审历史（已撤回）

- Wave 0 已落地部分实现：canonical `actionRoutes` 优先读取及 single-route mutation 已接入，但 completion 保留、随机池解绑和交错 Undo 存在回归；普通 token 的多目标 pool 仍未完整表达。
- Wave 1 已落地端口及基本拖线：精确落在 target port 可保存；取消、反馈、命中区域和布局没有完整验收，不能标记为可交付 MVP。
- 现有线路试演、节点选择、右键解绑和 Inspector 控件仍存在；控件存在不等于原有保存语义全部保留，具体缺口见复审报告。

## 原实现的证据与回执（已撤回）

- `src/suite/pet-action-routes.test.ts`：mutation 的 committed / conflict / unsupported route 覆盖。
- `src/playground/pet-playground-action-orchestration-workflow-view-model.test.ts`：canonical route 投影覆盖。
- `src/playground/pet-playground-action-orchestration-workflow-demo.test.ts`：本提交新增 source → target 合成 pointer 绑定事件用例；没有新增完整的取消、真实坐标命中及布局验证。原有交互测试继续存在。
- 2026-10-12 复审：3 个相关文件共 97 个现有测试通过；真实页面仍复现上述问题，详见复审报告的浏览器证据及测试覆盖局限。

## 暂缓与重启条件

- MVP 前沿用属性绑定，当前不继续后续 Wave。
- 维护者重新确认优先级后，先读复审报告和 0019，在隔离原型验证触发源与实际边对应、点击选择目标、整卡落点、已有关系直接改绑及单关系撤销。
- 原型通过后，再独立验收 canonical 写入、completion/eligibility 保留、pool/系统语义、持久化重载、交错操作和失败回滚；不得原样恢复本次 mutation 与全表快照 Undo。
- 已保存数据不会被代码撤回自动修复；如需核对此前的 completion，必须依赖可信旧配置或备份。

## 撤回验收

2026-10-12：运行时代码精确恢复 `2cedb741` 合入前第一父提交，保留其他任务能力；另在 `src/console/app.test.ts` 补充摸头重绑回落和随机活动池解绑的落盘回归验证。`npm test` 通过（336 文件，4259 通过、1 跳过），`npm run build` 与 `npm run docs:check` 通过。

真实控制台隔离页面验证右键解绑、未绑定入口选择目标后绑定、线路试演、随机池解绑与恢复；1180×720、1100×760、820×620、560×420 均无页面级溢出，新 source/target port 均不存在，资产加载正常，预览与 Inspector 不相交，菜单 Escape 关闭并恢复焦点。截图接口超时，未完成新截图视觉验收；没有运行原生 Tauri 或用户配置重载验收。完整范围与限制见 [复审报告的撤回验证](../../material/reports/blueprint-port-binding-decision-review-2026-10-12.md#撤回验证)。
