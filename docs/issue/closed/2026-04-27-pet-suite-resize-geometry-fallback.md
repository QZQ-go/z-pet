# Pet Suite Resize Geometry Fallback Issue

> 历史路径提示：本文记录 2026-04-27 的已归档问题；当前 resize geometry 事实以 `docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md` 与 `docs/architecture/host-shell-windowing.done.md` 为准。
> 当前对应代码路径：`src/asset-store/pet-asset-geometry.ts`、`src/asset-store/pet-geometry.ts`、`src/asset-store/pet-visual-frame.ts`、`src/pet-app/visual-geometry.ts`、`src/pet-app/window-layout-sync.ts`、`src/styles/pet-stage.css`

> 状态：resolved
> 日期：2026-04-27
> 关联架构：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`
> 解决提交：`350e642`、`ce13040`、`4ad8219`

## 现象

桌宠套组切换到甘雨后，用户进入「调整大小」时，resize UI 会直接消失，表现为无法继续调整、保存或取消。

## 直接原因

当前 resize overlay 的视觉框依赖素材透明边界计算。当 `loadPetVisualGeometry()` 无法从当前素材得到有效 geometry 时，`pet-visual-frame.ts` 会把 overlay 标记为 geometry unavailable。CSS 曾把该状态下的 `.pet-visual-frame` 和 `.pet-resize-actions` 设为不可见且不可交互，导致用户看到整个调整大小 UI 消失。

## 根因分类

这不是单纯算法问题。

- 算法层：透明边界和图片尺寸需要被可靠计算与缓存。
- 架构层：素材几何不应是 resize overlay 的临时副作用，而应是 asset 解析链路的一部分。
- 交互层：resize UI 的可用性不应依赖 geometry 是否精确。
- 套组层：切换 suite 后应自然投影素材，但不应重置 local app state 中的 pet scale 或窗口状态。

## 已落地修复

当素材几何计算失败时，resize overlay 会回退到完整 subject frame geometry，而不是进入会隐藏操作层的 unavailable 状态。`data-visual-geometry-pending` 和 `data-visual-geometry-unavailable` 也不再让 `.pet-resize-actions` 不可见或不可交互。

这保证：

- resize handles 仍可见。
- 保存 / 取消仍可用。
- 用户可以继续调整大小。
- 框线可能不够贴合真实透明边界，但不会阻塞操作。

同时，`loadPetVisualGeometry()` 的内存缓存 key 已包含 image URL、alpha threshold 和算法版本，避免同一素材在不同透明度阈值下复用错误几何结果。

## 后续架构增强

下面这些长期增强不再作为本 issue 的未解决条件，后续应继续从 `docs/architecture/assets/pet-asset-geometry-boundary.done.md` 推进：

1. 新增 `PetAssetGeometrySnapshot`，区分 `ready`、`pending`、`fallback` 和 `failed`。
2. 把 geometry resolver / cache 从 UI controller 私有逻辑中抽出。
3. 将已落地的 image URL、alpha threshold 和算法版本 cache key 继续提升到独立 resolver 边界。
4. resize overlay 只由 `isResizeEditing` 决定是否可见，geometry 状态只影响框线精度。
5. 后续 installed asset store 可保存 image size、bounds、mime、hash 和算法版本。

## 非范围

以下问题不应混入本 issue 的 resize 修复：

- Ganyu 中文文件名 gallery id 碰撞。
- 控制台图库 UI 是否按 active suite 过滤或展示。
- `.zpet` 导入导出完整流水线。
- asset 删除、引用计数或图库命名策略。

这些问题可以单独建 issue 或计划处理。

## 验证方向

- 任意自定义素材 geometry 返回 null 时，resize overlay 使用 full-frame fallback。
- `data-visual-geometry-unavailable` 不会让保存、取消或 handles 消失。
- 切换套组后 pet scale 保持 local app state 语义。
- 缺失素材、非透明素材、超宽/超高素材都不能阻断 resize 操作。
