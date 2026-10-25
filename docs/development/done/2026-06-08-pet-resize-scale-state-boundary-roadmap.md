# Pet Resize Scale State Boundary Roadmap

> 类型：development task plan
> 创建日期：2026-06-08
> 状态：done
> 问题来源：`docs/issue/closed/2026-06-08-pet-resize-scale-config-boundary.md`
> 相关长期文档：`docs/architecture/state/preferences-state.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`
> 相关开发文档：`docs/tasks/verifying/ZP-2026-0002-windows-resize-slider-mvp-roadmap.md`

## 完成记录

完成日期：2026-06-08。

落地摘要：

- 主窗口启动状态拆出 `configuredPetScale` 与 `initialEffectivePetScale`，控制面 resize 初始草稿从 configured scale 开始。
- 控制面保存 resize 通过 `saveConfiguredScale()` -> `setConfiguredPetScale()` 写入配置，旧 `setPetScale()` 保留为兼容 facade。
- preferences snapshot 使用 `nextEffectivePetScale` 表达 configured -> effective 投影；native resize echo 使用 `observedDraftPetScale` 表达窗口观察值只进入草稿预览。
- 后续审阅修正：主窗口和 Windows 独立 resize editor 的用户可调上限收敛为 `100%`（`scale = 1`）；历史大于 `100%` 的 configured scale 只做兼容读取，显示和 resize 草稿投影到当前可编辑上限。
- 长期架构文档已回填，issue 已移入 `docs/issue/closed/`。

验证：

```bash
npx vitest run src/pet-app/layout.test.ts src/pet-app/initial-mount-state.test.ts src/pet-app/control-surface.test.ts src/pet-app/control-surface.integration.test.ts src/pet-app/window-listeners.test.ts src/state/pet-control-surface-settings.test.ts src/state/pet-preferences-service.test.ts
npm run build
```

## 背景

主桌宠 resize 已经从多窗口 preview / Windows overlay 复杂路线，逐步收敛到更稳定的单实例编辑体验：主窗口在 resize 编辑态使用固定最大编辑画布，视觉预览通过 CSS scale 呈现，用户通过 slider / 输入 / 保存 / 取消完成调整。

本文约束的是 resize 的状态边界和保存语义。Windows 独立 overlay editor 仍保留自己的交互实现，但百分比语义与主窗口一致：`100%` 表示当前用户可配置上限 `scale = 1`，不是当前 overlay 可达的最大 scale。

这条路线解决了不少交互和宿主窗口问题，但也暴露出一个更底层的状态边界风险：当前 `PetPreferences.petScale` 在不同位置同时被理解为用户保存的目标大小、当前屏幕下的有效显示大小、resize 编辑态最大画布大小，以及 native resize 回调推导出来的临时 scale。

因此出现过两个典型症状：

- 保存值非 `100%` 时，进入 resize 却从 `100%` 开始，因为控制面 attach 前后的 preferences 快照和实际已应用 configured scale 不一致。
- 进入 resize 时从 `94%` 开始，因为旧的屏幕高度上限算法把临时有效值泄漏成了配置值。

当前 issue 已经做了局部缓解，但长期上仍需要把 scale 的语义在类型、命名、接口和测试上拆开。

## 核心判断

这是一个跨平台的架构边界问题，不是 Windows 或 macOS 单独的 resize bug。

平台差异只影响触发路径：

- Windows 更容易通过 Tauri native resize echo、窗口 resize callback、DPI / scale factor 变化暴露临时有效值。
- macOS 当前更多走 manual resize 路径，native echo 风险较低，但如果进入 resize 时读取的是已 clamp 的 `initialPetScale`，同样会把屏幕约束值当成用户配置。
- 多显示器、可用高度变化、编辑态最大画布计算和 preferences snapshot 同步是两端共同风险。

因此本路线优先按状态分层修复，而不是按平台补丁修复。

## 目标

1. 显式区分用户配置 scale、运行时有效 scale、resize 编辑画布 scale 和 resize 草稿 scale。
2. 确保 `PetPreferences.petScale` 始终表示用户保存的目标大小。
3. 确保屏幕 clamp、窗口尺寸纠偏、native resize echo 和 resize 编辑画布不会在用户未保存时反写 preferences。
4. 确保进入 resize 时 label 和 slider 从用户配置值开始，而不是从屏幕上限、编辑画布或当前 native 窗口大小开始。
5. 用测试固定 `100%` / `94%` 回归场景，并覆盖 Windows / macOS 共享状态语义。
6. 稳定后把长期边界回填到 architecture 文档，并关闭对应 issue。

## 非目标

- 不重新设计 resize UI 外观。
- 不删除 Windows resize slider MVP 或 overlay editor 历史路线。
- 不恢复双桌宠 preview 或普通独立设置窗口。
- 不把 `petScale` 从偏好设置 schema 中立刻迁移成新字段名；对外存储兼容仍保留 `petScale`。
- 不在本路线中重写 Tauri window controller。
- 不改变素材几何边界；几何 pending / fallback 仍由 asset geometry 文档约束。

## 状态命名

后续实现应尽量把以下命名落到代码和测试里。即使对外 schema 仍叫 `petScale`，局部变量和函数参数也不应继续复用一个模糊的 `scale`。

### `configuredPetScale`

来源：

- `PetPreferences.petScale`
- `PetLocalAppState.petScale` 中作为当前 active suite 投影 / 兼容本机应用状态保存的 scale
- 用户明确保存 resize
- 控制台明确保存的桌宠大小设置

用途：

- resize 初始草稿
- 控制台显示的当前配置
- 下次启动恢复的目标大小

禁止：

- 被当前屏幕 clamp 直接覆盖
- 被 native resize echo 直接覆盖
- 被编辑态最大画布直接覆盖
- 被 active suite 投影或 local app state 同步时混入 effective scale

### `effectivePetScale`

来源：

- `configuredPetScale`
- 当前屏幕 / work area / host window 能力约束
- 当前运行模式是否处于 resize 编辑态

用途：

- 当前主窗口实际渲染
- 当前宿主窗口尺寸同步
- 当前屏幕下临时显示降级

禁止：

- 在用户未保存时写回 `PetPreferences.petScale`
- 作为 resize label 的配置事实显示

### `resizeCanvasScale`

来源：

- 当前 resize 编辑态能容纳 slider、label、保存 / 取消和视觉框的最大布局
- `resolveMaxPetScaleForScreenHeight()` 或后续更精确的 work area 布局计算

用途：

- 编辑态固定 WebView / stage / overlay 坐标系
- 给控件预留安全空间
- 限制 slider 可达上限

禁止：

- 作为用户当前草稿值显示
- 作为保存值写入 preferences

### `draftPetScale`

来源：

- 进入 resize 时从 `configuredPetScale` 初始化
- slider input、百分比输入或手动拖拽更新

用途：

- resize 编辑态临时预览
- 保存前的 UI 状态

保存：

- 只有点击保存才写回 `PetPreferences.petScale`
- 取消、窗口 echo、布局纠偏都不得保存

## 当前代码地图

需要重点审计和收敛的代码位置：

- `src/pet-app/initial-mount-state.ts`
  - 当前创建 `initialPetScale`，并用 `maxPetScale` clamp 初始偏好值。
  - 后续应拆出 `configuredPetScale` 与 `effectivePetScale`。
- `src/pet-app/control-surface.ts`
  - 当前已有 `savedPetScale`、`draftPetScale`、`resizeCanvasScale` 和 attach 前快照保护。
  - 后续应让 `savedPetScale` 的来源明确指向 configured scale，而不是已 clamp 的 effective scale。
- `src/pet-app/preferences-snapshot.ts`
  - 当前在 preferences 变化时 clamp `nextPreferences.petScale` 并应用到窗口。
  - 后续应明确这是 configured -> effective 的投影，不应反向保存。
- `src/pet-app/window-listeners.ts`
  - 当前 native resize echo 通过 `syncResizePreviewScale()` 更新草稿。
  - 后续应用测试固定它只影响 `draftPetScale`。
- `src/pet-app/window-layout-sync.ts`
  - 当前根据 `isEditing` / `resizeCanvasScale` 决定窗口布局 scale。
  - 后续应保留该职责，但避免把 layout scale 命名或传递成用户配置。
- `src/state/pet-preferences-service.ts`
  - 当前 `setPetScale()` 是宽入口，任何调用者都可能持久化 scale。
  - 当前写入会同时更新 `PetPreferences.petScale` 和 `localAppState.petScale`，后续应明确两者在本路线中都只能承接 configured scale。
  - 后续可保留兼容方法，但应新增或改名为更清楚的配置写入入口。
- `src/state/pet-preferences-projection.ts`
  - 当前 active suite 投影会从 `localAppState.petScale` 回填 `PetPreferences.petScale`。
  - 后续应确认该投影只搬运 configured scale，不引入运行时 effective scale。
- `src/state/pet-preferences-sanitizers.ts`
  - 当前 `clampPetScale()` 同时服务 schema sanitize 和运行时 clamp。
  - 后续应避免把带屏幕 max 的 clamp 用于持久化 sanitize。

## 波次计划

### Wave 0：测试锁定现状风险

状态：已完成。

目标：

- 先把 94% / 100% 回归场景变成测试事实。
- 明确当前哪些路径会读取配置值，哪些路径只处理临时有效值。

任务：

- [x] 为 `resolveMaxPetScaleForScreenHeight()` 或其调用方补测试，覆盖 `screen.availHeight` 约 `827px` 时默认 `1.0` 不应被显示成 `94%`。（已有 `src/pet-app/layout.test.ts` 基础覆盖，后续如改调用链再补集成语义）
- [x] 为主窗口进入 resize 补集成测试：preferences 中 `petScale: 1` 时 label / slider 从 `100%` 开始。
- [x] 为主窗口进入 resize 补集成测试：preferences 中 `petScale: 0.5` 时 label / slider 从保存值开始；历史大于 `100%` 的 configured scale 进入主窗口 resize 时会投影到当前用户可编辑上限 `100%`。
- [x] 为 preferences snapshot attach 顺序补测试：attach 前默认快照不能覆盖启动时已应用的 configured scale。
- [x] 为 native resize echo 补测试：窗口 resize 回调只能更新 `draftPetScale`，不能调用 preferences 持久化写入。

验收：

- 测试名称能直接表达 `configured`、`effective`、`draft` 的区别。
- 失败时能定位是哪一种临时值污染了配置或 UI 起点。

### Wave 1：命名拆分与入口约束

状态：已完成。

目标：

- 在主窗口装配层拆开 configured / effective scale。
- 让 control surface 进入 resize 时从 configured scale 初始化草稿。

任务：

- [x] 在 `src/pet-app/initial-mount-state.ts` 中新增 `configuredPetScale`，直接来自 sanitized preferences。
- [x] 将当前 `initialPetScale` 语义收窄为 `initialEffectivePetScale` 或等价命名。
- [x] 调整 `mountPetApp()` 内部变量，避免把配置值和当前显示值都叫 `currentPetScale`。
- [x] 调整 `createMountedPetControlSurface()` 参数，让 resize 初始值来自 configured scale。
- [x] 保留 `maxPetScale` 作为可达上限，而不是配置事实。

验收：

- 进入 resize 的 label 只受 configured scale 和用户草稿影响。
- 屏幕上限只能限制 slider max / 当前显示，不改变初始 label。
- 现有主桌宠启动、保存、取消和窗口同步测试通过。

### Wave 2：持久化 API 收口

状态：已完成。

目标：

- 降低未来把临时有效值写回 preferences 的概率。

任务：

- [x] 在 `PetPreferencesService` 中新增语义更明确的写入入口，例如 `saveConfiguredPetScale()` 或 `setConfiguredPetScale()`。
- [x] 让 control surface 保存 resize 调用新入口。
- [x] 保留旧 `setPetScale()` 时，应只作为兼容 facade，并在内部转到新入口。
- [x] 明确 `localAppState.petScale` 与 `PetPreferences.petScale` 一样表示 configured scale；service、projection、migration 不得把 effective scale 写入任一字段。
- [x] 审计 `rg "setPetScale|persistScale|petScale"` 的调用点，确认只有用户明确保存路径写入配置。
- [x] 如有必要，把 `createPetControlSurfaceSettings().persistScale()` 改名为 `saveConfiguredScale()`。

验收：

- 代码搜索能清楚区分配置写入和运行时投影。
- native resize echo、window layout sync、preferences snapshot apply 不调用配置保存入口。

### Wave 3：运行时投影与窗口回声防线

状态：已完成。

目标：

- 把 effective scale 的计算与窗口 resize echo 的用途固定为运行时投影。

任务：

- [x] 明确 `preferences-snapshot.ts` 中 `nextPreferences.petScale -> nextEffectivePetScale` 的投影命名。
- [x] 明确 `window-listeners.ts` 中 `resolvePetScaleFromWindowSize()` 的结果是 observed / draft scale，而不是 configured scale。
- [x] 确认 scale factor 变化只重新应用当前 effective scale 和视觉几何，不保存 preferences。
- [x] 如发现已有 helper 接收 `petScale` 但实际需要 layout scale，改成 `layoutPetScale` / `windowLayoutScale` / `resizeCanvasScale`。

验收：

- Windows native resize、macOS manual resize 和 scale factor 变化均不污染配置。
- 保存 / 取消后窗口尺寸与视觉位置仍符合控制面文档中的锚点约束。

### Wave 4：文档回填与 issue 归档

状态：已完成。

目标：

- 将稳定后的状态边界提升到长期架构文档。

任务：

- [x] 更新 `docs/architecture/state/preferences-state.done.md`，说明 `PetPreferences.petScale` 是 configured value，不是 effective display fact。
- [x] 更新 `docs/architecture/state/control-surface.done.md`，说明 resize 编辑态拥有 `draftPetScale` 和 `resizeCanvasScale`，保存才写配置。
- [x] 如窗口约束命名变化影响 Host Shell，更新 `docs/architecture/host-shell-windowing.done.md` 的窗口布局说明。
- [x] 将 `docs/issue/2026-06-08-pet-resize-scale-config-boundary.md` 移入 `docs/issue/closed/`，并记录验证结果。
- [x] 完成本路线后移入 `docs/development/done/`，同步 `docs/development/README.md`。

验收：

- 长期文档和代码事实一致。
- issue 中的防复发检查点已经由测试或命名约束覆盖。

## 验证建议

最低验证：

```bash
npx vitest run src/pet-app/layout.test.ts src/pet-app/app.integration.test.ts src/pet-app/window-listeners.test.ts src/state/pet-preferences-service.test.ts
npm run build
```

按实际改动追加：

- 改 `layout`：追加 `src/pet-app/layout.test.ts`。
- 改 `control-surface`：追加 `src/pet-app/control-surface.test.ts` 或相关集成测试。
- 改 preferences sanitize / service：追加 `src/state/pet-preferences.test.ts`。
- 改 Tauri capability 或窗口控制器：追加 `src/tauri-capabilities.test.ts`、`src/shell/pet-window.test.ts`。

人工 smoke：

- Windows：进入 resize，确认初始显示为保存值；拖 slider、保存、重启后恢复；取消不保存。
- macOS：进入 resize，manual resize 后取消不保存；保存后重启恢复。
- 小屏 / 低可用高度：`availHeight` 约 `827px` 时，如果 `100%` 编辑布局可放下，进入 resize 仍显示 `100%`。
- 多显示器 / DPI 变化：移动窗口或切换 scale factor 后不改变保存值。

## 防复发清单

后续任何 resize scale 改动都先回答：

- 这次读写的是 configured scale，还是 effective scale？
- 这次 scale 是否来自窗口尺寸、屏幕限制或编辑画布？
- 这个值是否有资格写回 `PetPreferences.petScale`？
- 进入 resize 的 label 和 slider 起点是否来自 configured scale？
- 取消 resize 是否完全丢弃 draft scale？
- 当前屏幕放不下用户配置时，是临时显示降级，还是永久改写配置？
- 测试是否覆盖了 `100%` 被默认快照覆盖和 `94%` 屏幕上限泄漏两类问题？
