# Pet Resize Scale Config Boundary Issue

> 状态：closed
> 日期：2026-06-08
> 关联架构：`docs/architecture/state/preferences-state.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/host-shell-windowing.done.md`
> 触发场景：打开主桌宠调整大小时，百分比从 100% 或 94% 这类屏幕约束值开始，而不是从用户感知的已保存桌宠大小开始

## 关闭记录

关闭日期：2026-06-08。

修复摘要：

- `PetPreferences.petScale` 已在代码和长期文档中明确为 configured scale。
- 主窗口装配层拆出 `configuredPetScale` 与 `initialEffectivePetScale`，控制面 resize 草稿从 configured scale 初始化。
- resize 保存通过 `saveConfiguredScale()` / `setConfiguredPetScale()` 写入配置；native resize echo 只更新 `observedDraftPetScale` / `draftPetScale`，不调用配置持久化入口。
- `preferences-snapshot.ts` 中的 preferences -> runtime 投影已命名为 `nextEffectivePetScale`。

验证：

```bash
npx vitest run src/pet-app/layout.test.ts src/pet-app/initial-mount-state.test.ts src/pet-app/control-surface.test.ts src/pet-app/control-surface.integration.test.ts src/pet-app/window-listeners.test.ts src/state/pet-control-surface-settings.test.ts src/state/pet-preferences-service.test.ts
npm run build
```

## 背景

主桌宠 resize 当前已经收敛到“单桌宠实例 + 主窗口固定最大编辑画布 + CSS preview + slider / 保存 / 取消”的方向。这个方向解决了双窗口 preview 路线中两个桌宠、controls 不跟随、click-through 与拖拽互相拉扯等问题。

但 resize scale 本身仍有一个长期边界问题：当前 `PetPreferences.petScale` 既被当作用户保存的目标大小，又会在启动、布局同步、编辑画布和窗口 resize echo 中被当作当前屏幕下的有效显示大小使用。

这会让屏幕环境、编辑态画布限制或 native resize 回报的临时值，有机会冒充用户配置。

## 已观察到的问题

### 1. 打开 resize 从 100% 开始

当控制面拿到的初始 scale 与 preferences service 当前快照不同步时，resize 草稿可能被默认快照覆盖，表现为用户刚进入调整大小就看到 100%。

当前已有局部缓解：control surface 会保留启动时已经应用的 `initialPetScale`，不会让 attach 前的默认偏好快照覆盖它。

### 2. 打开 resize 从 94% 开始

`94%` 不是用户真正保存的桌宠配置，而是旧的屏幕上限算法泄漏出来的有效值。

旧逻辑使用：

```text
screen.availHeight / 2 / PET_STAGE_BASE_HEIGHT_PX
```

在可用高度约 827px 时，这会得到约 `0.94`。如果这个值被当作 `petScale` 的配置上限，用户进入 resize 就会看到 94%，即使默认 100% 的编辑窗口实际上能放得下。

当前已有局部缓解：`resolveMaxPetScaleForScreenHeight()` 改为按真实编辑窗口布局是否能放进当前屏幕计算最大值，而不是粗暴限制在半屏高度。

## 为什么这类问题难修

难点不在 localStorage 是否能保存，而在同一个 scale 数值承担了三种语义：

- `configuredPetScale`：用户想要并应持久化的桌宠大小。
- `effectivePetScale`：当前屏幕、窗口、编辑态限制下实际可以显示的大小。
- `resizeCanvasScale`：resize 编辑态为了放置视觉框、slider、保存和取消入口而预留的最大画布大小。

当前代码中这些概念还没有在类型和命名上完全拆开。只要某个临时有效值被写回 preferences，或者某个配置值被误当成当前画布尺寸，就会出现启动跳变、resize 起点错误、保存后回不来或 native resize echo 污染草稿等问题。

## 当前临时结论

`PetPreferences.petScale` 应继续被视为用户配置值，而不是当前屏幕下的最终显示事实。

屏幕限制、窗口最小 / 最大尺寸、resize 编辑态最大画布，都应作为运行时派生值处理。它们可以限制当前显示或 slider 可达范围，但不应在用户没有保存时反写成新的配置。

当前可用版本已经做到：

- resize 百分比按绝对 scale 显示：`0.5 -> 50%`，`1.0 -> 100%`。主窗口用户可调上限已收敛到 `100%`，历史大于 `100%` 的配置值只做兼容读取，进入主窗口时投影到当前可编辑上限。
- 主窗口进入 resize 时使用最大编辑画布承载控件，CSS preview 继续显示当前 scale。
- `availHeight` 约 827px 时，只要 100% 编辑布局放得下，就不再把最大 scale 压成约 94%。

## 推荐后续方向

后续如果继续收敛 resize 状态模型，建议显式拆出命名和职责：

1. `configuredPetScale`
   - 来源：preferences / 用户保存。
   - 用途：作为 resize 初始草稿和控制台显示的事实来源。
   - 禁止：被屏幕 clamp、native resize echo 或编辑画布尺寸直接覆盖。

2. `effectivePetScale`
   - 来源：`configuredPetScale` 与当前屏幕 / work area / host window 约束的投影。
   - 用途：实际渲染、窗口同步、当前显示。
   - 禁止：在未保存的情况下写回 preferences。

3. `resizeCanvasScale`
   - 来源：当前屏幕能容纳的最大编辑布局。
   - 用途：resize 编辑态固定 WebView / stage / overlay 坐标系，避免控件裁切。
   - 禁止：作为用户当前草稿 scale 显示。

4. `draftPetScale`
   - 来源：进入 resize 时从 `configuredPetScale` 初始化，用户拖动或输入后更新。
   - 用途：保存前的临时编辑状态。
   - 保存：只有点击保存才写回 `PetPreferences.petScale`。

## 防复发检查点

后续改 resize 时，应先回答：

- 这次读写的是用户配置 scale，还是当前屏幕下的 effective scale？
- native resize echo 是否可能被误认为用户拖动 slider？
- 最大编辑画布是否只影响坐标系和控件空间，而不是用户草稿值？
- 当前屏幕放不下用户配置大小时，是临时显示降级，还是永久改写用户配置？
- 进入 resize 的 label 和 slider 是否从配置值开始，而不是从最大画布或屏幕上限开始？

如果这些问题没有明确答案，不应继续只在百分比 label 或 slider 映射上打补丁。
