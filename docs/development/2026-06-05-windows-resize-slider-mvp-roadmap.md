# Windows Resize Slider MVP Roadmap

> 状态：active（方案待实现）
> 创建日期：2026-06-05
> 背景来源：`docs/development/2026-06-05-windows-resize-editor-roadmap.md`
> 长期事实源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/state/control-surface.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`

## 1. 背景

Windows 透明 overlay resize editor 已经把最难的平台问题收住：拖拽期不再高频 resize 主桌宠窗口，overlay handoff、原位 idle preview、保存 / 取消恢复和四角拖拽计算都已可用。

但手动验证继续暴露出一个 MVP 风险：为了避免透明 overlay 覆盖整屏并吞掉其它窗口点击，当前 overlay 会被限制在桌宠附近的小窗口内。四角拖拽、resize frame 和底部工具条都依赖这块小窗口留出足够空间。一旦桌宠靠近屏幕边缘、overlay 被 work area 夹紧，或用户把 scale 拉大，工具条和小菜单键仍可能被裁切隐藏。

结论：四角拖拽方案可以保留为 post-MVP 能力，但 Windows MVP 默认表面应改成滑条。滑条仍保留“桌宠原位预览 + 保存后一次性应用”的核心体验，同时显著降低角点锚定、toolbar 裁切、overlay bounds 和多显示器 DPI 的维护成本。

## 2. 目标

为 Windows resize editor 增加 slider MVP 表面：

1. 继续使用现有 `pet-resize-editor` overlay window、handoff、payload、ready / apply / cancel / close 事件。
2. 继续在 overlay 中原位渲染当前桌宠 idle preview，并播放静息动画。
3. 默认隐藏四角 handle，不删除四角拖拽代码。
4. 用底部固定 slider toolbar 调整 `draftScale`。
5. slider 调整时保持桌宠视觉底部中心锚点，让桌宠像站在原地变大变小。
6. 工具条必须始终位于 overlay 内部安全区域，不依赖 subject frame 外溢。
7. 保存 / 取消语义不变；保存后主窗口一次性应用最终 scale。

## 3. 非目标

- 不删除已完成的四角拖拽代码、测试和 helper。
- 不继续为 MVP 打磨四角 handle 的边缘裁切问题。
- 不恢复普通独立设置窗口。
- 不改变 `pet-resize-editor` window label、entry URL 或 Tauri capability。
- 不在拖拽期写 preferences，也不让主窗口实时跟随 scale。
- 不把 slider 方案立即提升为长期架构事实；稳定后再回填长期文档。

## 4. 产品判断

MVP 体验优先级应是：

1. 原位：用户感觉桌宠仍在桌面原处。
2. 稳定：调整过程中没有闪烁、裁切、窗口丢失或工具条消失。
3. 可恢复：取消、`Esc` 和关闭 overlay 都可靠恢复。
4. 轻量：控件符合桌宠产品的贴身、小型、低打扰气质。
5. 精准：百分比可读，必要时保留双击输入百分比。

四角拖拽更像图形编辑器，直觉上更“直接”，但当前会放大透明 overlay 的维护成本。slider 更像桌宠设置，和 MVP 的稳定、轻量目标更匹配。

## 5. 代码复用策略

继续复用：

- `src/shell/pet-resize-editor-window.ts`
  - overlay bounds 计算
  - monitor / work area 选择
  - 主窗口 transient hide / restore
  - init payload emit
  - apply / cancel / close event flow
- `src/resize-editor/events.ts`
  - 现有事件名和 payload 类型
- `src/resize-editor/app.ts`
  - `formatScaleLabel`
  - `parseScaleLabel`
  - `resolveScaleFromPercentage`
  - `resolvePercentageFromScale`
  - `resolveInitialBottomCenterAnchor`
  - `syncScaleUi`
  - apply / cancel / close handlers
  - existing corner resize helpers, retained for post-MVP
- `src/runtime/pet-stage.ts`
  - `renderPetSubjectStage`
  - idle preview motion layer
- `src/styles/pet-stage.css`
  - bottom toolbar token、button、scale label 视觉基底
- `src/styles/resize-editor.css`
  - overlay editor root / subject positioning

新增或调整：

- 在 `src/resize-editor/app.ts` 引入 editor interaction mode，默认：

```ts
type ResizeEditorInteractionMode = "slider" | "corner-handles";
const DEFAULT_RESIZE_EDITOR_INTERACTION_MODE: ResizeEditorInteractionMode = "slider";
```

- 四角 drag 代码保留，但仅在 `corner-handles` 模式绑定或显示。
- slider 模式下新增 range input：

```html
<input
  type="range"
  min="5"
  max="100"
  step="1"
  data-resize-editor-slider
/>
```

- slider input 映射沿用既有百分比逻辑：
  - `resolvePercentageFromScale(draftScale, activePayload.maxPetScale)` 写入 slider value。
  - `resolveScaleFromPercentage(Number(slider.value), activePayload.maxPetScale)` 更新 `draftScale`。

## 6. UI 结构

建议 slider toolbar 结构：

```html
<div class="pet-resize-editor-toolbar" data-resize-editor-toolbar>
  <div class="pet-resize-scale-label" data-resize-scale-label>
    <span class="pet-resize-scale-label__value" data-resize-scale-label-value>70%</span>
  </div>
  <input type="range" data-resize-editor-slider />
  <button data-resize-editor-action="apply">保存</button>
  <button data-resize-editor-action="cancel">取消</button>
</div>
```

布局原则：

- toolbar 是 overlay root 的直接子元素或独立 fixed/absolute 层，不再挂在 subject 内部的 `.pet-resize-actions` 外溢位置。
- toolbar 固定在 overlay 内底部安全区，例如 `left: 50%`、`bottom: 12px`、`transform: translateX(-50%)`。
- toolbar 宽度使用 `min()` / `max-width` 约束，避免窄 overlay 下按钮或 slider 溢出。
- subject preview 根据 toolbar 保留底部安全高度，避免 preview 和 toolbar 重叠。
- 四角 handles 在 slider mode 下 `hidden` 或 CSS `display: none`，不可交互。
- resize frame 可选：
  - MVP 推荐保留弱 frame 作为视觉边界，但隐藏四角 handle。
  - 如果 frame 仍引发裁切，可在 slider mode 一并隐藏 frame，只保留 preview 和 toolbar。

## 7. 锚点与布局

slider 模式不使用角点锚定。

预览 scale 更新时：

1. 读取进入编辑时的视觉底部中心 anchor。
2. 由 `draftScale` 计算 subject frame size。
3. 令 subject bottom center 对齐 anchor。
4. 如果 overlay 边界不足，不通过逐帧 subject clamp 改变锚点语义；优先限制 slider 的可达最大值。

可复用现有 `resolveMaxAnchoredSubjectScale` 思路，但 slider 模式的 anchor 固定为 bottom-center：

- x 方向：subject 左右都要在 overlay 内。
- y 方向：subject bottom 加 toolbar safe area 不超过 overlay bottom。
- 有效最大 scale = `min(activePayload.maxPetScale, overlayAvailableMaxScale)`。

建议实现一个独立纯函数，避免混入角点语义：

```ts
function resolveMaxBottomCenterSliderScale(payload, anchor, requestedMaxScale): number
```

## 8. 波次计划

### Wave 0：文档与模式边界

目标：

- 固定 Windows MVP 默认使用 slider。
- 明确四角拖拽保留但隐藏，不删除。

任务：

- [x] 新增本文。
- [x] 在旧 overlay roadmap 中标记四角拖拽为已实现但 post-MVP 默认隐藏。
- [ ] 明确 slider mode 与 corner-handle mode 的代码开关。

验收：

- 后续实现者能从本文直接知道要复用哪些文件、隐藏哪些 UI、保留哪些代码。

### Wave 1：Slider MVP UI

目标：

- Windows overlay editor 默认显示 slider toolbar，隐藏四角 handles。

任务：

- [ ] `src/resize-editor/app.ts` 增加 `ResizeEditorInteractionMode`。
- [ ] render 中新增 slider toolbar。
- [ ] slider input 更新 `draftScale` 并调用 `syncScaleUi()`。
- [ ] `syncScaleUi()` 同步 label 和 slider value。
- [ ] slider mode 下不绑定四角 handle mousedown，或 handles 保持 hidden。
- [ ] toolbar 从 subject 内脱离，固定在 overlay 内安全区域。
- [ ] 调整 `src/styles/resize-editor.css`，确保 toolbar 不被 subject / overlay 裁切。

建议验收：

- 进入 Windows resize editor 后不显示四角 handles。
- slider 拖动时 preview 原位缩放。
- toolbar 始终可见，不被底部或侧边裁切。
- 保存、取消、`Esc` 和关闭窗口语义不变。

### Wave 2：Bounds 与百分比输入

目标：

- slider 最大值与 overlay 可达空间一致，避免用户拉到会裁切的位置。

任务：

- [ ] 新增 bottom-center slider max scale 纯函数。
- [ ] slider `max` 或 value clamp 使用可达最大百分比。
- [ ] 百分比 label 双击输入仍可用，输入值也受可达最大 scale 限制。
- [ ] overlay 边缘场景下，slider 到顶时 preview 不裁切，toolbar 不消失。

建议验收：

- 桌宠靠近屏幕底部、左侧、右侧时 slider 仍可用。
- 拉到最大不会隐藏保存 / 取消按钮。
- 输入 100% 时如果 overlay 空间不足，会 clamp 到当前可达最大值并更新 label。

### Wave 3：Post-MVP 四角保留策略

目标：

- 保留四角实现，但不让它成为默认 MVP 维护负担。

任务：

- [ ] 保留 corner-handle mode 测试。
- [ ] 如果需要调试入口，可用本地常量、query param 或 dev-only flag 打开四角模式。
- [ ] 不在用户默认入口暴露四角模式。
- [ ] 后续若统一跨平台策略，再决定 macOS 是否也迁移到 slider overlay。

建议验收：

- 默认用户路径只有 slider。
- 四角代码没有被删除，后续可恢复或继续打磨。

## 9. 测试计划

### Unit / Integration

- `app.test.ts` 应改为默认期望 slider 存在。
- `app.test.ts` 应固定四角 handles 在 slider mode 下 hidden 或不可交互。
- slider input 更新后：
  - label 同步百分比。
  - stage CSS var 同步 `--pet-scale`、subject frame width / height。
  - apply payload 使用 slider draft scale。
- 输入百分比仍可 commit / cancel。
- 取消 / `Esc` / close 不写 preferences。
- overlay bounds 不足时 slider clamp 到可达最大 scale。

### Manual Smoke

Windows：

- 打开 resize editor。
- 确认 toolbar 不被裁切。
- 拖动 slider 到最小。
- 拖动 slider 到最大。
- 保存。
- 取消。
- 按 `Esc`。
- 桌宠靠近屏幕底部、左侧、右侧时打开并调整。
- 副屏、负坐标屏、不同 DPI scale factor 下打开并调整。

macOS：

- 当前主窗口四角 resize 不应被本轮破坏。
- 如果后续统一 slider overlay，再按 Windows smoke 补测。

## 10. 风险

- slider toolbar 脱离 subject 后，需要重新确认首帧 ready 时 overlay 不闪空。
- 如果 overlay bounds 太小，slider 可达最大值可能明显低于用户期望；但这比控件被裁切更适合 MVP。
- 百分比显示当前仍是 `MIN_PET_SCALE` 到 `maxPetScale` 的映射；当 overlay 可达最大 scale 小于 `maxPetScale` 时，需要决定 label 是否显示“到可达最大为 100%”。MVP 建议 slider 100% 表示当前可达最大，保存后 scale 仍写真实 `petScale`。
- 四角 mode 保留后，测试需要区分 default slider mode 与 debug corner mode，避免互相拉扯。

## 11. 当前建议

下一轮实现 Wave 1 + Wave 2：默认 slider toolbar，隐藏四角 handles，复用现有 overlay / handoff / preview / apply 代码。

理由：

- 最大化复用当前已经稳定的 Windows overlay 基础设施。
- 避免继续为四角拖拽承担 toolbar 裁切和锚点补偿成本。
- 更符合 MVP 的轻量桌宠体验。
- 保留四角代码，为后续 post-MVP 打磨留下回退空间。
