ID: ZP-2026-0002
Kind: feature
Priority: P2
Title: Windows Resize Slider MVP Roadmap
Owner: qzq
Created: 2026-06-05
Updated: 2026-11-02
Scope: resize
Source: docs/development/deferred/2026-06-05-windows-resize-editor-roadmap.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/host-shell-windowing.done.md、docs/architecture/state/control-surface.done.md、docs/architecture/assets/pet-asset-geometry-boundary.done.md、docs/design/resize-bottom-toolbar-design.md

# Windows Resize Slider MVP Roadmap

## 收尾摘要（2026-11-02）

Wave 1/2 与 slider 默认入口已经实现。代码核对：`src/resize-editor/app.ts` 默认 `slider`，`resizeMode=corner-handles` 是显式调试入口；`src/resize-editor/scale.ts` 与 `app.test.ts` 固定绝对 configured scale，50%–100% 对应 0.5–1，不能按下文早期方案把 100% 解释成 overlay 可达最大值。

维护者已在实际使用中完成 Windows WebView 人工验收，确认 slider 缩放功能可用且体验良好；自动化回归继续覆盖边缘布局、保存 / 取消 / `Esc`、预览锚定和点击穿透。副屏与 DPI 细分属于可选扩展矩阵，不影响本 MVP 收尾。macOS 是否统一 slider 与编辑器策略继续归 [ZP-2026-0003](../deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md)，不作为 Windows MVP 范围。

以下为原始方案及实施记录，其中相对最大值的百分比提案已被上述绝对 scale 契约替代。

> 进展：Wave 1/2 已实现，2026-06-06 根据截图反馈修正菜单样式与定位，并用原生点击穿透处理透明空白区域遮挡

## 1. 背景

Windows 透明 overlay resize editor 已经把最难的平台问题收住：拖拽期不再高频 resize 主桌宠窗口，overlay handoff、原位 idle preview、保存 / 取消恢复和四角拖拽计算都已可用。

但手动验证继续暴露出一个 MVP 风险：为了避免透明 overlay 覆盖整屏并吞掉其它窗口点击，当前 overlay 会被限制在桌宠附近的小窗口内。四角拖拽、resize frame 和底部工具条都依赖这块小窗口留出足够空间。一旦桌宠靠近屏幕边缘、overlay 被 work area 夹紧，或用户把 scale 拉大，工具条和小菜单键仍可能被裁切隐藏。

结论：四角拖拽方案可以保留为 post-MVP 能力，但 Windows MVP 默认表面应改成滑条。滑条仍保留“桌宠原位预览 + 保存后一次性应用”的核心体验，同时显著降低角点锚定、toolbar 裁切、overlay bounds 和多显示器 DPI 的维护成本。

## 2. 目标

为 Windows resize editor 增加 slider MVP 表面：

1. 继续使用现有 `pet-resize-editor` overlay window、handoff、payload、ready / apply / cancel / close 事件。
2. 继续在 overlay 中原位渲染当前桌宠 idle preview，并播放静息动画。
3. 默认隐藏四角 handle，不删除四角拖拽代码。
4. 用底部固定 slider controls 调整 `draftScale`。
5. slider 调整时保持桌宠视觉底部中心锚点，让桌宠像站在原地变大变小。
6. 工具条必须始终位于 overlay 内部安全区域，不依赖 subject frame 外溢。
7. 保存 / 取消语义不变；保存后主窗口一次性应用最终 scale。
8. slider 的 `100%` 表示当前 overlay 内的可达最大 scale，而不是无条件表示产品层 `maxPetScale`。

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
  - `resolveInitialBottomCenterAnchor`
  - `syncScaleUi`
  - slider / corner-handle mode render branching
  - apply / cancel / close handlers
  - pointer interactivity / click-through handoff
- `src/resize-editor/scale.ts`
  - 共享 scale clamp、百分比 label、百分比输入解析和 slider value 映射 helper
- `src/resize-editor/slider-layout.ts`
  - bottom-center slider anchor、visible overlay、controls safe area 和 effective max scale 纯函数
- `src/resize-editor/interactivity.ts`
  - slider controls、四角实验控件、可见桌宠预览几何和透明 overlay 点击穿透命中判断
- `src/resize-editor/corner-handles-experiment.ts`
  - post-MVP 四角实验模式的角点、拖拽 session、对角锚点和 anchored max scale helper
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
  - 先计算 `effectiveSliderMaxScale = min(activePayload.maxPetScale, overlayAvailableMaxScale)`。
  - `resolvePercentageFromScale(draftScale, effectiveSliderMaxScale)` 写入 slider value。
  - `resolveScaleFromPercentage(Number(slider.value), effectiveSliderMaxScale)` 更新 `draftScale`。
  - slider 的 `100%` 始终表示 `effectiveSliderMaxScale`；保存 payload 仍写真实 `petScale`。

## 6. UI 结构

Windows 独立 resize editor 不复用主窗口 `.pet-resize-actions` 作为外层定位容器；它拥有自己的 `pet-resize-editor-controls` 合一控件容器。2026-06-09 回归审阅确认：slider、百分比、保存、取消应属于同一个轻量玻璃菜单面，而不是截图中“上方独立 slider + 下方独立菜单”的两块 UI。`百分比 | 保存 | 取消` 的横向菜单行继续复用右键菜单语言，slider 作为同一容器内的辅助控件放在菜单行上方：

```html
<div class="pet-resize-editor-controls" data-resize-editor-controls>
  <input
    class="pet-resize-editor-slider"
    type="range"
    min="50"
    max="100"
    step="1"
    data-resize-editor-slider
  />

  <div class="pet-resize-editor-toolbar" data-resize-editor-toolbar>
    <span class="pet-resize-scale-label" data-resize-scale-label>
      <span class="pet-resize-scale-label__value" data-resize-scale-label-value>70%</span>
    </span>
    <button data-resize-editor-action="apply">保存</button>
    <button data-resize-editor-action="cancel">取消</button>
  </div>
</div>
```

布局原则：

- controls cluster 是 overlay root 的直接子元素或独立 absolute 层，不再挂在 subject 内部的 `.pet-resize-actions` 外溢位置。
- controls cluster 自身承担右键菜单同级的轻量半透明表面、描边、圆角和阴影；slider 和 toolbar row 不能拆成两块独立浮层。
- controls cluster 的 `left/top` 由当前 preview 的可见视觉几何计算：横向对齐可见素材中心，纵向放在可见脚底下方，并留出 resize frame padding 之后的额外间距；缺少视觉几何时才回退到 subject frame bottom-center。
- controls cluster 仍在 overlay 内做安全 clamp，避免靠近屏幕边缘时被裁切。
- controls cluster 宽度由内部菜单决定，例如 `width: fit-content; max-width: calc(100% - 24px)`；slider 使用紧凑宽度并在容器内居中，不再固定成更长的独立条。
- `百分比 | 保存 | 取消` 位于同一 controls cluster 下半行；slider 位于 toolbar 上方；toolbar 继续对齐 `docs/design/resize-bottom-toolbar-design.md`。
- subject preview 根据整个 controls cluster 保留底部安全高度，避免 preview 和 slider / toolbar 重叠。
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
5. slider mode 下不要把现有 `clampSubjectDecorationsIntoOverlay()` 作为常规布局修正路径；控件防裁切应由 controls cluster 安全区和 `effectiveSliderMaxScale` 负责。

可复用现有 `resolveMaxAnchoredSubjectScale` 思路，但 slider 模式的 anchor 固定为 bottom-center：

- x 方向：subject 左右都要在 overlay 内。
- y 方向：subject bottom 加 controls cluster safe area 不超过 overlay bottom。
- 有效最大 scale = `min(activePayload.maxPetScale, overlayAvailableMaxScale)`。

建议实现一个独立纯函数，避免混入角点语义：

```ts
function resolveMaxBottomCenterSliderScale(options: {
  payload: PetResizeEditorInitPayload;
  anchor: LogicalPoint;
  requestedMaxScale: number;
  controlsSafeAreaLogicalPx: {
    bottomInset: number;
    horizontalInset: number;
    height: number;
  };
}): number
```

`controlsSafeAreaLogicalPx` 来自 slider + toolbar 整个 controls cluster，而不是旧四角编辑态的 subject 外溢 actions。

## 8. 波次计划

### Wave 0：文档与模式边界

目标：

- 固定 Windows MVP 默认使用 slider。
- 明确四角拖拽保留但隐藏，不删除。

任务：

- [x] 新增本文。
- [x] 在旧 overlay roadmap 中标记四角拖拽为已实现但 post-MVP 默认隐藏。
- [x] 明确 slider mode 与 corner-handle mode 的代码开关。

验收：

- 后续实现者能从本文直接知道要复用哪些文件、隐藏哪些 UI、保留哪些代码。

### Wave 1：Slider MVP UI

目标：

- Windows overlay editor 默认显示 slider controls，隐藏四角 handles。

任务：

- [x] `src/resize-editor/app.ts` 增加 `ResizeEditorInteractionMode`。
- [x] render 中新增 slider controls。
- [x] slider input 更新 `draftScale` 并调用 `syncScaleUi()`。
- [x] `syncScaleUi()` 同步 label 和 slider value。
- [x] slider mode 下不绑定四角 handle mousedown，或 handles 保持 hidden。
- [x] 新增 `pet-resize-editor-controls` 合一菜单容器：slider 在上，`百分比 | 保存 | 取消` toolbar 在下。
- [x] controls cluster 从 subject 内脱离，固定在 overlay 内安全区域。
- [x] 调整 `src/styles/resize-editor.css`，确保 controls cluster 不被 subject / overlay 裁切。
- [x] slider mode 下 subject 定位保持 bottom-center anchor，不依赖 `clampSubjectDecorationsIntoOverlay()` 把控件拉回 overlay。

建议验收：

- 进入 Windows resize editor 后不显示四角 handles。
- slider 拖动时 preview 原位缩放。
- slider 和 `百分比 | 保存 | 取消` toolbar 始终可见，不被底部或侧边裁切。
- 保存、取消、`Esc` 和关闭窗口语义不变。

### Wave 2：Bounds 与百分比输入

目标：

- slider 最大值与 overlay 可达空间一致，避免用户拉到会裁切的位置。

2026-06-10 回归修正：slider mode 的布局约束不能只信任 init payload 中请求到的 `payload.overlay.sizeLogicalPx`。Windows / Tauri 在透明无边框 WebView、DPI 或取整场景下可能让实际 `window.innerWidth/innerHeight` 小于请求尺寸；此时 controls 需要按 `min(payload.overlay.sizeLogicalPx, window.inner*)` 计算可见 overlay 尺寸，并在首帧 `requestAnimationFrame` 与 `resize` 事件后重新同步布局，避免底栏按请求高度贴底后被真实 WebView 裁切。

任务：

- [x] 新增 bottom-center slider max scale 纯函数。
- [x] 计算 `effectiveSliderMaxScale = min(activePayload.maxPetScale, overlayAvailableMaxScale)`。
- [x] slider `100%` 映射到 `effectiveSliderMaxScale`。
- [x] 百分比 label 双击输入仍可用，输入值也受 `effectiveSliderMaxScale` 限制。
- [x] overlay 边缘场景下，slider 到顶时 preview 不裁切，controls cluster 不消失。

建议验收：

- 桌宠靠近屏幕底部、左侧、右侧时 slider 仍可用。
- 拉到最大不会隐藏保存 / 取消按钮。
- 输入 100% 时如果 overlay 空间不足，会映射到当前可达最大 scale，label 仍显示 100%，保存 payload 写真实 `petScale`。

### Wave 2.5：透明空白区点击穿透

目标：

- Windows overlay 保持透明、置顶和原位预览，但不再让不可见空白区域吞掉下面主桌宠菜单的点击。

任务：

- [x] 复用 Host Shell 已允许的 `setIgnoreCursorEvents` 原生窗口能力。
- [x] resize editor 运行时轮询 `cursor_position` 和自身窗口位置，按鼠标是否落在交互区域切换整窗 interactive / click-through。
- [x] 交互区域只包含 slider controls、保存 / 取消 / 百分比输入、四角调试模式控件，以及当前可见桌宠预览几何；透明空白区域不算命中。
- [x] 指针按下、拖拽、百分比编辑和四角拖拽期间强制保持 interactive，避免操作中途丢失鼠标事件。

建议验收：

- 鼠标在透明 overlay 空白区域时，点击会落到下面的主桌宠或系统桌面。
- 鼠标在 slider、保存 / 取消或可见桌宠预览区域时，resize editor 仍可正常操作。
- 该方案不恢复窗口实时缩放 / 移动，也不引入可见 debug 边框。

### Wave 3：Post-MVP 四角保留策略

目标：

- 保留四角实现，但不让它成为默认 MVP 维护负担。

任务：

- [x] 保留 corner-handle mode 测试。
- [x] 已提供显式 `resizeMode=corner-handles` 调试入口（2026-10-25 代码核对）。
- [x] 默认入口使用 slider，四角 handles 隐藏（2026-10-25 代码核对）。
- 后续跨平台策略由 ZP-2026-0003 承接，不列为本次 MVP 验收项。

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
- slider `100%` 使用 `effectiveSliderMaxScale`，而不是无条件使用 `activePayload.maxPetScale`。
- 输入百分比仍可 commit / cancel。
- 取消 / `Esc` / close 不写 preferences。
- overlay bounds 不足时 slider clamp 到可达最大 scale。
- slider mode 下不触发 subject decorations clamp，preview bottom-center anchor 不因控件防裁切被二次移动。

### Manual Smoke

Windows：

- 打开 resize editor。
- 确认 slider 和 toolbar 不被裁切。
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

- slider controls 脱离 subject 后，需要重新确认首帧 ready 时 overlay 不闪空。
- 如果 overlay bounds 太小，slider 可达最大值可能明显低于用户期望；但这比控件被裁切更适合 MVP。
- 百分比显示在 slider mode 下已随 `2026-06-08-pet-resize-scale-state-boundary-roadmap` 收敛为绝对 configured scale 语义：当前用户可调范围为 `50%` 到 `100%`，`100%` 表示 `scale = 1`，不再表示 overlay 可达最大 scale。
- 四角 mode 保留后，测试需要区分 default slider mode 与 debug corner mode，避免互相拉扯。

## 11. 收尾结论

实现、自动化回归和维护者实际使用确认均已完成。Windows MVP 的默认 slider 路径达到验收要求，任务转入 `done/`；后续跨平台策略和可选的更广显示器矩阵由独立任务承接。

## 12. 收尾记录（2026-11-02）

- 维护者已实际使用 Windows WebView 缩放编辑器，确认 slider 调整、预览、保存与取消体验良好，作为本任务最后人工验收结论。
- 代码与测试复核确认默认入口为 slider，四角拖拽仅保留为显式 `resizeMode=corner-handles` 调试模式；边缘布局、百分比映射、`Esc` / close 和透明空白区点击穿透均有自动化覆盖。
- 本次收尾不扩大到 macOS 策略统一；该范围继续由 [ZP-2026-0003](../deferred/ZP-2026-0003-pet-resize-interaction-strategy-unification.md) 管理。
