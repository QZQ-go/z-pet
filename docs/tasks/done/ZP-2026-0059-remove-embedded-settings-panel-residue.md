ID: ZP-2026-0059
Kind: maintenance
Priority: P2
Title: 拆除主窗口内嵌设置面板残留路径
Owner: qzq
Created: 2026-09-20
Updated: 2026-09-20
Scope: control-surface
Source: startup-weight-review
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/control-surface.done.md

# 拆除主窗口内嵌设置面板残留路径

## 目标

移除主桌宠窗口内嵌 `.pet-settings-panel` 这条已被独立控制台取代的残留路径，让 `renderPetStage` 初始标记不再输出永远不可达的面板 DOM。

## 当前事实与入口

- 生产唯一装配路径 `src/pet-app.ts` → `createMountedPetControlSurface`（`src/pet-app/control-surface.ts`）无条件传入 `openSettingsWindow`（打开 / 聚焦独立控制台），`handleSettingsAction`（同文件）因此从不进入本地面板分支；该分支仅被测试以注入方式覆盖。
- `renderPetStage`（`src/runtime/pet-stage.ts`）仍无条件渲染完整面板标记（含 18 张素材卡、滑杆、radio），启动即注入约 200 个不可达 DOM 节点。
- 架构文档已定性：`docs/architecture/state/control-surface.done.md` 曾称现已删除的 `pet-control-surface-settings.ts` 为"主窗口内嵌设置残留路径的桥接协作者"，并称内嵌设置为"局部桥接或过渡路径"。
- 2026-09-20 已先行落地最小性能修复：预览 `<img>` 增加 `loading="lazy"`，消除启动时 18 张全分辨率预览图（默认小 Z 素材合计 5.42 MiB，1529×2048 WebP）的无效加载。该修复只是止血，面板 DOM 本身仍在初始标记里。

## 验收标准

- `renderPetStage` 不再包含 `.pet-settings-panel` 或 `settingsUi` 输入；浏览器开发环境继续通过独立控制台的新标签页 fallback 完成 Settings 导航。
- `pet-control-surface-settings.ts` 及相关状态、DOM 查询、事件接线、专用样式和测试移除；resize 保存直接经 `PetPreferencesService` 的局部写入入口。
- `interactive-overlay` layout mode 对本地面板的引用收敛（右键菜单仍需要该模式）。
- `control-surface`、`pet-stage`、`pet-layout-contract`、`initial-view-model` 相关测试更新且全绿。
- `control-surface.done.md`、`preferences-state.done.md`、`host-shell-windowing.done.md` 与 `architecture/overview.md` 的代码位置和长期边界同步更新，`npm run docs:check` 通过。

## 非目标、风险与回滚

- 不改变"Settings 路由到独立控制台"的现有语义。
- 风险点：`renderPetStage` 是主窗口、E2E 与多处测试共用的契约；需确认无其他 view（聊天 companion stage 已用 `renderPetSubjectStage`，不受影响）依赖完整面板标记。
- 回滚：单一提交 revert 即可恢复面板标记。

## 验收证据与收尾

- `renderPetStage`、初始 view model、挂载 DOM 和 control surface 已移除内嵌设置面板契约；Settings 只保留独立控制台入口，浏览器环境沿用新标签页 fallback。
- 删除 `pet-control-surface-settings.ts` 及其测试，清除对应 DOM 查询、事件接线、CSS token 和面板样式；resize 保存改为直接调用 `PetPreferencesService.setConfiguredPetScale`。
- `interactive-overlay` 现在只由浏览器右键菜单 fallback 驱动；架构文档同步为独立控制台单一路径。
- 2026-09-20 浏览器验收（DPR 1，`http://localhost:1421/`）：1100x760、820x620、560x420 三个视口均无 `.pet-settings-panel` 或设置输入，且无文档横向/纵向溢出；820x620 右键菜单完整位于视口内。560x420 下桌宠主体框底部仍超出视口，这是本次删除前已有的小视口裁切表现，不属于本任务范围。
- `npm test`：239 个测试文件、2557 个测试通过。
- `npm run build`：TypeScript 与 Vite 生产构建通过。
- `npm run check:submodules`：通过。
- `npm run docs:check`：通过。
