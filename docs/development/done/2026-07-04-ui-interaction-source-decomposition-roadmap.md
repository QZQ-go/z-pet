# UI Interaction Source Decomposition Roadmap

> 类型：development task plan
> 创建日期：2026-07-04
> 状态：done
> 长期事实源：`docs/architecture/codebase-organization.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/design/control-console-ui-design.md`、`docs/design/ui-governance.md`
> 目标代码：`src/styles/action-editor.css`、`src/console/action-editor-panel.ts`、`src/pet-app/control-surface.ts`

## 背景

2026-07-04 代码健康复核显示，仓库已经完成过一轮主要大文件治理，但当前 UI / 交互高频路径又出现新的膨胀信号：

- `src/styles/action-editor.css`：约 2427 行，是当前最大的前端实现文件。
- `src/console/action-editor-panel.ts`：约 1653 行，承接动作编辑 assets 页状态机、卡片设置保存、图库 catalog 适配和 picker / material manager 交互。
- `src/pet-app/control-surface.ts`：约 1503 行，承接右键菜单、resize 编辑、设置入口、动作分发和主窗口控制入口装配。
- `src/chat/pet-chat-app.ts` 仍有约 1852 行，但架构文档已明确它是聊天窗口组合根，当前不把它纳入第一波强拆。

历史文档 `docs/development/deferred/large-source-file-parallel-decomposition.md` 已说明旧 scope 完成，后续再次膨胀时应新开局部拆分路线。本文只承接当前高频 UI / 交互路径的保守结构拆分，不恢复旧的大文件全仓库治理 scope。

## 目标

- 降低动作编辑、控制入口和 resize / 菜单交互的局部修改成本。
- 把大型 CSS 与交互入口按已有职责边界拆成可测试、可命名的小模块。
- 保留现有 DOM contract、CSS selector、data attribute、可见文案和用户行为。
- 每一波拆分都能独立验证，避免把结构拆分、视觉重做和行为修复混在同一提交。
- 拆分完成后回填长期代码地图，避免文档晚于代码。

## 非目标

- 不重做控制台或动作编辑 UI。
- 不改变动作组数据模型、素材池语义、触发绑定或 runtime 行为。
- 不修改 resize 产品策略或解决 active resize issue；如果拆分时发现真实 bug，另开 issue 或单独修复。
- 不删除冻结的 Lab fallback。
- 不把 Windows native renderer spike、ops 性能脚本或 Rust command 大文件纳入本文第一波。
- 不强行缩短所有组合根；组合根只要保留装配顺序和 glue code，就不是必须拆分对象。

## 拆分原则

- 只做结构拆分，不改行为。
- 优先移动已有函数、类型、样式块和测试 helper；新增逻辑必须是为了保留原行为或消除循环依赖。
- 新模块按职责命名，不能按原文件行号、视觉位置或临时重构步骤命名。
- 拆出的模块应尽量保持 module-private；只有现有测试或调用方确实需要时才 export。
- 保留 `src/styles.css` 的 import 顺序语义，CSS 分片不应改变 cascade。
- 每条 track 完成后记录实际拆出模块、验证命令和剩余风险。

## Wave 0：Baseline 与测试护栏

状态：completed（2026-07-04）。

目标：

- 固定当前行数、目标文件和测试入口，确认拆分基线。
- 先修复或记录会影响拆分验证的红灯，避免结构拆分期间混入无关失败。

建议动作：

- 复跑并记录：

```bash
npm test
npm run build
npm run docs:check
```

- 如果 `npm test` 仍因 native renderer validation 路径断言或 integration mock unhandled rejection 失败，应先在独立修复中恢复测试绿灯，再进入 Wave 1。
- 如果 `docs:check` 因本机 `.DS_Store` 失败，应先清理本机生成文件或完善检查排除策略；不要把 ignored 本机文件提交进仓库。

验收：

- 结构拆分开始前有明确的验证状态记录。
- 已知非目标失败不会被误认为拆分引入的回归。

实际记录（2026-07-04）：

- 基线行数：`src/styles/action-editor.css` 2427 行，`src/console/action-editor-panel.ts` 1653 行，`src/pet-app/control-surface.ts` 1503 行。
- `npm test` 通过：194 个 test files，1866 个 tests。
- `npm run build` 通过。
- `npm run docs:check` 通过。
- 观察到 Vitest worker 输出 `--localstorage-file` warning，但未导致失败；本轮不作为拆分阻塞项。

## Wave 1：Action Editor CSS 分片

状态：completed（2026-07-04）。

目标文件：

- `src/styles/action-editor.css`
- `src/styles.css`
- `src/styles-action-editor.test.ts`

建议落点：

- `src/styles/action-editor.css`：保留动作编辑整体布局、页面框架和共享 action editor 基础规则。
- `src/styles/action-editor-card.css`：动作组卡片、预览、素材摘要和高级区。
- `src/styles/action-editor-picker.css`：图片 picker、picker detail、图库选择子页。
- `src/styles/action-editor-material-pool.css`：素材池列表、素材池管理页、candidate / primary 状态。
- `src/styles/action-editor-create-group.css`：新增动作组表单、创建动作组 picker、空态。

边界：

- 不改变 class 名、data attribute、选择器语义或响应式断点。
- 不把 shared console primitive 反向复制进 action editor 分片；共用能力仍放在现有 shared / console 分片。
- 保持 `src/styles.css` import 顺序可解释，必要时补充 `styles-action-editor.test.ts` 的 import order 或 selector ownership 断言。

建议验证：

```bash
npx vitest run src/styles.test.ts src/styles-action-editor.test.ts src/console/action-editor-card.test.ts
npm run build
```

- 由于本波会调整 action editor 样式 import 与 cascade，完成时应补充一次轻量浏览器 / 人工 UI QA 记录：动作编辑入口，`1100x760`、`820x620`、`560x420` 三档桌面窗口，记录 DPR、页面级 overflow、明显重叠 / 裁切和第一屏可读性结论；截图只作为本机临时产物，不提交到 Git。

完成条件：

- `action-editor.css` 不再承接所有 action editor feature-specific selector 家族。
- 新增分片名称能直接解释其职责。
- 样式契约测试仍覆盖关键 selector 和 cascade 顺序。

实际记录（2026-07-04）：

- `src/styles/action-editor.css` 收窄为 action editor workspace、advanced workspace、列表工具栏和分页等基础 / 框架规则，行数从 2427 降至 434。
- 新增 `src/styles/action-editor-card.css`，承接动作组卡片、素材 preview / gallery row、预览舞台、卡片设置与高级区。
- 新增 `src/styles/action-editor-picker-page.css`，保留 picker / detail page 顶层页面壳规则在原 cascade 位置。
- 新增 `src/styles/action-editor-create-group.css`，承接新增动作组表单、创建动作组预览舞台和响应式折叠。
- 新增 `src/styles/action-editor-picker.css`，承接图片 picker modal / secondary window、搜索和 picker item。
- 新增 `src/styles/action-editor-material-pool.css`，承接素材池管理页、已选素材列表、catalog item 和 picker item 末尾 caption。
- `src/styles.css` 按原 action editor selector 顺序导入这些分片；`src/styles.test.ts` 继续断言分片位于 console responsive 之后、gallery 样式之前；`src/styles-contract-test-helper.ts` 按同一顺序拼接 action editor 分片供契约测试读取。
- 验证通过：`npx vitest run src/styles.test.ts src/styles-action-editor.test.ts src/console/action-editor-card.test.ts`。
- 验证通过：`npm run build`。
- 轻量浏览器 QA：入口 `http://localhost:1420/?view=console&section=assets`，DPR 1，视口 `1100x760` / `820x620` / `560x420`；三档 `document.scrollingElement.scrollWidth <= clientWidth` 且 `.pet-console-main[data-console-main-scroll]` 无横向 overflow。人工观察：首屏能识别 `动作素材`，action editor body 未出现明显重叠、裁切或空白渲染。`560x420` 下 compact nav 内部存在横向内容样本，但页面根宽度未溢出，属于既有异常窄 viewport fallback 行为。

## Wave 2：Action Editor Panel 交互 helper 下沉

状态：completed（2026-07-05）。

目标文件：

- `src/console/action-editor-panel.ts`
- `src/console/action-editor-create-group-panel.ts`
- `src/console/action-editor-action-card-list.ts`
- 相关 action editor 测试

建议拆分方向：

- assets 页状态机与局部 view state。
- action group card setting save flow：图片替换、时长、模板、触发绑定、恢复默认。
- picker / material manager DOM interaction glue。
- gallery catalog / suite gallery projection adapter。
- action editor toast / error normalization helper。

建议落点示例：

- `src/console/action-editor-assets-state.ts`
- `src/console/action-editor-card-settings-actions.ts`
- `src/console/action-editor-picker-interactions.ts`
- `src/console/action-editor-gallery-catalog-adapter.ts`

边界：

- `mountActionEditorPanelInteractions` 或当前 public interaction entry 保持稳定。
- 不改变卡片保存时机、picker 返回路径、素材池管理行为、toast 文案或 preferences 写回语义。
- 不把 render helper 和 DOM interaction helper 重新混成新的大文件。
- 拆分前先确认是否已有同职责模块，优先扩展已有文件而不是新增近义文件。

建议验证：

```bash
npx vitest run src/console/action-editor-panel.test.ts src/console/action-editor-create-group-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-duration-template.test.ts
npm run build
```

完成条件：

- `action-editor-panel.ts` 收窄为交互装配入口和跨 helper 编排。
- 卡片设置保存、picker 交互和 gallery catalog 适配能分别定位到独立模块。
- 现有 action editor 测试不需要依赖新的实现细节。

实际记录（2026-07-05）：

- `src/console/action-editor-panel.ts` 从 1653 行收窄到 1197 行，保留 action editor 主交互装配、页面切换、列表事件接线、picker / material manager 挂载编排和 trigger binding 接线。
- 新增 `src/console/action-editor-assets-state.ts`，承接 assets 页状态类型、默认状态和 picker / material manager 重置 helper；`action-editor-panel.ts` 保留兼容 re-export。
- 新增 `src/console/action-editor-gallery-catalog-adapter.ts`，承接 suite-scoped picker catalog 与 gallery catalog 投影；`action-editor-panel.ts` 保留兼容 re-export。
- 新增 `src/console/action-editor-material-pool-actions.ts`，承接素材池 asset ref key、clone、cover fallback、legacy material pool 初始投影和 active suite 写回 helper。
- 新增 `src/console/action-editor-card-settings-actions.ts`，承接动作组高级设置保存、用户创建动作组局部写回和 action-card panel 局部同步 helper。
- 现有 action editor 测试继续通过，未要求测试依赖新 helper 内部实现。
- 验证通过：`npx tsc --noEmit`。
- 验证通过：`npx vitest run src/console/action-editor-panel.test.ts src/console/action-editor-create-group-panel.test.ts src/console/action-editor-card.test.ts src/console/action-editor-duration-template.test.ts`。
- 验证通过：`npm run build`。

## Wave 3：Control Surface 入口分层

状态：completed（2026-07-05）。

目标文件：

- `src/pet-app/control-surface.ts`
- `src/pet-app/control-surface.test.ts`
- `src/pet-app/control-surface.integration.test.ts`

建议拆分方向：

- context menu model / DOM mount / menu action dispatch。
- resize 入口与旧 main-window handle editing 状态：从右键菜单进入 resize、策略判断、主窗口实验态草稿 scale / 保存 / 取消 / hit-test helper。
- app control actions：打开控制台、聊天窗口、图库预览、设置入口。
- runtime action dispatch bridge：用户反馈、AI / chat action 触发、可用性判断。
- control surface diagnostic / cleanup helper。

建议落点示例：

- `src/pet-app/control-surface-menu.ts`
- `src/pet-app/control-surface-resize-actions.ts`
- `src/pet-app/control-surface-window-actions.ts`
- `src/pet-app/control-surface-runtime-actions.ts`

边界：

- `createPetControlSurface` 的 public contract 保持稳定；旧路径兼容 re-export 不在本波新增实现。
- 不改变右键菜单项、快捷入口、主窗口实验态 resize apply / cancel 行为、窗口打开 fallback 或 runtime command 语义。
- isolated resize editor 的 handoff payload、ready / apply / cancel 事件、窗口创建和 teardown 属于现有 `src/resize-editor/`、`src/shell/pet-resize-editor-window.ts` 与 `src/pet-app/window-layout` 边界；本波只在 control surface 侧保留 `openResizeEditor` 入口接线，不把 isolated editor 生命周期搬进 `control-surface.ts` 拆分模块。
- 不在本文中解决 active resize issue；若拆分暴露 Web / native mouseup 或 click-through 问题，记录到对应 issue 或单独修复。

建议验证：

```bash
npx vitest run src/pet-app/control-surface.test.ts src/pet-app/control-surface.integration.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/resize-strategy.test.ts src/resize-editor/app.test.ts src/shell/pet-resize-editor-window.test.ts
npm run build
```

完成条件：

- `control-surface.ts` 保留 controller 创建、生命周期和 glue code。
- 菜单、resize、窗口入口和 runtime action dispatch 各自有明确模块边界。
- active resize issue 的当前状态没有因为拆分变得更难排查。

实际记录（2026-07-05）：

- `src/pet-app/control-surface.ts` 从 1503 行收窄到 1427 行，保留 `createPetControlSurface` public contract、controller 生命周期、右键菜单状态机、resize 编辑接线、窗口交互事件和 runtime command dispatch。
- 新增 `src/pet-app/control-surface-menu.ts`，承接右键菜单 viewport safe inset 定位 helper。
- 新增 `src/pet-app/control-surface-resize-actions.ts`，承接 `ResizeCorner`、主窗口 resize scale label / 百分比解析 / 可编辑范围 / 手动角点拖拽 scale 计算 helper；`control-surface.ts` 继续 re-export `ResizeCorner` 保持旧类型入口稳定。
- 新增 `src/pet-app/control-surface-window-actions.ts`，承接默认聊天窗口、控制台窗口和控制台可见性查询的 shell adapter；`createPetControlSurface` 的可注入窗口 action contract 保持不变。
- `src/pet-app/control-surface.ts` 未搬运 isolated resize editor 生命周期，仍只保留 `openResizeEditor` 入口接线。
- 长期文档已同步 `docs/architecture/state/control-surface.done.md` 和 `docs/architecture/codebase-organization.done.md` 的代码落点。
- 验证通过：`npx tsc --noEmit`。
- 验证通过：`npx vitest run src/pet-app/control-surface.test.ts src/pet-app/control-surface.integration.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/resize-strategy.test.ts src/resize-editor/app.test.ts src/shell/pet-resize-editor-window.test.ts`。
- 验证通过：`npm run build`。

## Wave 4：观察项与后续拆分触发

状态：completed（2026-07-05，保留为后续触发规则）。

观察对象：

- `src/chat/pet-chat-app.ts`
- `src/runtime/pet-runtime.ts`
- `src/shell/native-pet-surface-spike.ts`
- `ops/run-native-renderer-validation.mjs`
- `ops/measure-visible-pet-performance.mjs`

当前判断：

- `pet-chat-app.ts` 是已确认的组合根，只有当新增业务规则重新回流、测试难以定位或局部改动频繁触碰整文件时，才新开聊天拆分路线。
- `pet-runtime.ts` 是核心运行时文件，拆分应以 scheduler / orchestrator / renderer 事实边界为前提，不能为了行数单独行动。
- native renderer spike 与 ops 性能脚本更适合跟随 post-MVP native renderer 路线或性能验证路线治理，不放进本文。

触发条件：

- 单个文件再次超过约 2000 行，且处于高频改动路径。
- 文件职责已经无法用现有 architecture / codebase organization 文档解释。
- 新增测试必须理解大量无关状态才能覆盖局部行为。
- 旧入口开始重新承接领域规则，而不是只做装配。

如果满足触发条件，应新开局部 development 文档，而不是扩张本文 scope。

实际记录（2026-07-05）：

- 本轮未拆 `src/chat/pet-chat-app.ts`、`src/runtime/pet-runtime.ts`、`src/shell/native-pet-surface-spike.ts` 或 ops 性能脚本。
- 观察对象和触发条件保持为后续新路线的判断规则，不继续扩大本文 scope。

## 完成条件

- Wave 1-3 均完成，并记录实际拆出的模块与验证结果。
- `src/styles/action-editor.css`、`src/console/action-editor-panel.ts`、`src/pet-app/control-surface.ts` 都收窄到可解释的入口职责。
- `docs/architecture/codebase-organization.done.md` 中的代码地图如有落点变化，已同步更新。
- `docs/development/README.md` 状态与本文状态一致；完成后本文移入 `docs/development/done/`。

## 最终收尾记录

状态：completed（2026-07-05）。

- Wave 1-3 已完成并分别提交；Wave 4 保留为后续拆分触发规则，不再扩张本文 scope。
- 长期代码地图已同步 `docs/architecture/codebase-organization.done.md` 和 `docs/architecture/state/control-surface.done.md`。
- 本文已从 `docs/development/` 移入 `docs/development/done/`，并同步 active / done 索引。
- 最终验证通过：`npm test`（194 个 test files，1866 个 tests）、`npm run build`、`npm run docs:check`。
