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
- 架构文档已定性：`docs/architecture/state/control-surface.done.md` 第 55 行称 `src/state/pet-control-surface-settings.ts` 为"主窗口内嵌设置残留路径的桥接协作者"，第 187 行称内嵌设置为"局部桥接或过渡路径"。
- 2026-09-20 已先行落地最小性能修复：预览 `<img>` 增加 `loading="lazy"`，消除启动时 18 张全分辨率预览图（默认小 Z 素材合计 5.42 MiB，1529×2048 WebP）的无效加载。该修复只是止血，面板 DOM 本身仍在初始标记里。

## 验收标准

- `renderPetStage` 初始输出不再包含 `.pet-settings-panel`（或面板标记仅在显式请求 fallback 时输出）。
- `src/state/pet-control-surface-settings.ts` 及相关桥接协作者移除或有明确的保留理由记录。
- `interactive-overlay` layout mode 对本地面板的引用收敛（右键菜单仍需要该模式）。
- `control-surface`、`pet-stage`、`pet-layout-contract`、`initial-view-model` 相关测试更新且全绿。
- `docs/architecture/state/control-surface.done.md` 维护检查点与代码位置同步更新，`npm run docs:check` 通过。

## 非目标、风险与回滚

- 不改变"Settings 路由到独立控制台"的现有语义。
- 风险点：`renderPetStage` 是主窗口、E2E 与多处测试共用的契约；需确认无其他 view（聊天 companion stage 已用 `renderPetSubjectStage`，不受影响）依赖完整面板标记。
- 回滚：单一提交 revert 即可恢复面板标记。
