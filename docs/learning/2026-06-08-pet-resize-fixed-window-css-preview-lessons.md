# 桌宠固定主窗口内 CSS resize preview 漂移复盘

## 适用场景

当桌宠 resize 改成 slider 预览后，如果出现下面现象，优先检查是否又回到了“小主窗口内只做 CSS 放大”的路线：

- slider 刚开始拖动时，桌宠还能从底部中心均匀变大。
- 放大到某个比例后，主体开始往右上方漂移或被裁切。
- slider、保存 / 取消菜单或 resize 框跟着主体一起被拖走。
- 反复改 `transform`、`top`、`bottom`、visual frame offset 后，只能缓解一段比例，无法彻底稳定。

当前事实来源：

- `docs/architecture/host-shell-windowing.done.md`
- `docs/architecture/assets/pet-asset-geometry-boundary.done.md`
- `docs/architecture/state/control-surface.done.md`
- `src/pet-app/control-surface.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/scale-style.ts`
- `src/styles/pet-stage.css`

## 关键结论

不要在固定尺寸的主桌宠透明窗口里，只靠 CSS preview 放大桌宠到超过当前窗口可容纳范围。

原因不是 slider 或 CSS 锚点天然不可行，而是原生透明窗口有真实边界。CSS 的 `transform`、`top`、自定义 offset 和 overlay 定位都只能在 WebView 窗口内部生效。一旦预览主体超过当前原生窗口，外部像素会被裁切；随后布局居中、stage 尺寸变化、visual frame 和 controls 的定位会叠加，表现成“到某个比例突然往右上漂”。

因此，resize preview 的稳定边界应是：

- 进入 resize 编辑态时，先把原生主窗口一次性扩到最大编辑画布。
- DOM 内也必须拆出“最大编辑画布”和“当前预览主体”两套尺寸：`.pet-stage`、`.pet-resize-overlay` 使用最大画布尺寸，`.pet-central-stage` / `.pet-subject-frame` 使用当前 preview scale。
- slider 拖动期间只更新 CSS 视觉 scale，不逐帧同步原生窗口尺寸。
- 保存 / 取消时，再按最终 scale 或原 scale 收回运行态窗口。
- 原生窗口回报“已经扩到最大编辑画布”的 resize echo 时，只更新 last applied layout，不能把它误认为用户把 slider 拖到了最大。

## 曾误判的路线

### 1. 在 `.pet-stage` 上做整体 translate 补偿

这会让主体短时间看起来底部锚住，但 `.pet-stage` 同时包含主体、resize overlay、slider 和保存 / 取消菜单。整体 transform 会把 controls 一起带走，并且 stage 作为布局容器自身还会继续参与居中和尺寸变化。

经验：不要让承载交互控件坐标系的容器同时承担视觉锚点补偿。

### 2. 只移动主体和 resize 框，不扩大原生窗口

这可以避免 controls 继承父层 transform，但仍然不能解决窗口边界。预览 scale 超过当前透明窗口后，主体和框依然会被裁切，锚点计算会继续和浏览器布局边界互相拉扯。

经验：CSS offset 只能修窗口内部的相对位置，不能创造窗口外部可绘制空间。

### 3. 只扩大原生窗口，不扩大 DOM 内编辑画布

这会让原生透明窗口有了足够像素，但 `.pet-stage` / `.pet-resize-overlay` 仍按当前 preview scale 变宽变高。小 scale 时 controls 会被当前主体宽度的 `max-width` 裁切；大 scale 时 stage 在最大窗口内重新对齐，表现成拖到某个比例后突然往右上生长。

经验：原生窗口最大化只是外层画布；WebView 内的 stage / overlay 也要固定在同一套最大编辑画布坐标系里。

### 4. 让原生窗口随 slider 每帧同步

这可以避免固定窗口裁切，但会重新引入 Windows / WebView2 / DWM / Tauri 之间的高频 resize 抖动、闪烁和回弹风险。

经验：slider preview 要避免逐帧 native window sync；编辑态入口的一次性扩窗更稳。

## 推荐实现形态

当前推荐形态是“最大编辑画布 + CSS preview”：

- `control-surface` 在进入 resize editing 时保留用户的 `draftPetScale`，但把 `resizeCanvasScale` 固定为 `effectiveMaxPetScale` 传给窗口同步层。
- `window-layout-sync` 用 `resizeCanvasScale` 计算编辑态原生窗口尺寸，用 `petScale` 保存和退出运行态。
- `scale-style` 输出当前 subject frame 尺寸、最大 resize canvas 尺寸、preview X offset 和 bottom-anchor Y offset。
- `pet-stage.css` 让 `.pet-stage` / `.pet-resize-overlay` 使用最大 canvas，`.pet-central-stage` / `.pet-subject-frame` 使用当前 subject frame；`pet-resize-controls` 和 `.pet-visual-frame` 坐标都要叠加 preview offset。
- `window-listeners` 识别最大编辑画布尺寸的 resize echo，避免把它投影成新的 preview scale。

这条路线的目标是让 slider 有足够画布可画，同时避免每帧同步原生窗口。
