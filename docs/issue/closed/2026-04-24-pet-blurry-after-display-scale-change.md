# Pet Blurry After Display Scale Change Issue

> 历史路径提示：本文记录 2026-04-24 的已归档问题；当前窗口、scale factor 与 runtime 渲染事实以 `docs/architecture/host-shell-windowing.done.md`、`docs/architecture/runtime/pet-runtime.done.md` 与 `docs/architecture/overview.md` 为准。
> 当前对应代码路径：`src/shell/pet-window.ts`、`src/pet-app/window-listeners.ts`、`src/pet-app/scale-style.ts`、`src/pet-app/visual-geometry.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/styles/pet-stage.css`

> 状态：guarded
> 记录日期：2026-04-24
> 关联架构：`docs/architecture/runtime/pet-runtime.done.md`、`docs/architecture/overview.md`
> 关联代码：`src/pet-app.ts`、`src/pet-window.ts`、`src/pet-runtime-renderer.ts`、`src/styles.css`、`src/pet-stage.ts`

## 背景

用户在一次下午修改后观察到桌宠整体分辨率像是变低了，视觉上表现为“糊糊的”。随后补充了两个关键信息：

1. 重启桌宠后，画面重新变清晰。
2. 在变糊之前，机器曾外接一台较高分辨率显示器，并且主显示器设在外接屏；之后拔掉外接屏，显示环境经历了一次分辨率 / DPI scale 下降。

这份 issue 用来记录该现象与当前推测，供后续如果复现时继续排查。本轮已加入显示器 scale factor 变化后的轻量刷新护栏。

## 已观察到的现象

- 桌宠图片看起来像低分辨率渲染，整体发软、发糊。
- 问题不是一直存在；重启桌宠后恢复清晰。
- 发生前显示环境发生过变化：从外接高分辨率主屏切回内置 / 较低分辨率显示环境。
- 暂未确认是否只在特定缩放比例、特定动作、特定窗口位置或特定平台状态下出现。

## 当前初步判断

当前更像是 **显示器切换 / DPI scale factor 变化后，运行中的 Tauri WebView 或窗口合成层没有完整重新栅格化**，而不是素材文件本身分辨率降低。

推测链路：

1. 桌宠窗口在外接高分屏作为主显示时创建，WebView / compositor 使用当时的 scale factor 与 backing 状态。
2. 拔掉外接屏后，系统主显示、分辨率和 scale factor 改变。
3. 运行中的 WebView、窗口逻辑尺寸、CSS 合成层或图片解码状态没有完整重建。
4. 桌宠 `<img>` 经过旧的 raster / backing / transform 状态映射到新的显示环境，看起来像被错误重采样。
5. 重启桌宠后 WebView、DOM、图片解码、CSS 动画层与窗口尺寸状态全部重新初始化，因此恢复清晰。

## 相关代码路径

### `src/pet-app.ts`

- `applyPetScale()` 会写入 `--pet-scale`、`--pet-subject-frame-width` 和 `--pet-subject-frame-height`。
- `windowController.onResized` 当前主要在 resize 编辑态处理窗口尺寸回声和 scale 修正。
- 如果显示器 scale factor 改变但没有触发同等强度的布局 / raster 刷新，运行态可能继续保留旧尺寸或旧合成状态。

### `src/pet-window.ts`

- `createPetWindowController()` 使用 Tauri `scaleFactor()`、`outerSize()`、`outerPosition()`、`LogicalSize` 和 `LogicalPosition` 做 logical / physical 转换。
- 这层是显示器 DPI / scale factor 变化时最需要复核的边界。

### `src/pet-runtime-renderer.ts`

- renderer 维护 `visibleFaceSide`、flip timeout、`data-pet-face-visibility`、`data-pet-effect-presets` 与 `data-pet-playback-mode`。
- 这些数据属性会影响 `src/styles.css` 中的 transform / animation 目标层。
- 如果显示切换叠加动作状态未完全收敛，可能放大 WebView 的重采样或合成层发软问题。

### `src/styles.css`

- 桌宠本体是 `<img class="pet-image">`，不是 canvas。
- `.pet-image` 使用 `object-fit: contain`，并位于多层 `.pet-motion-*` transform wrapper 内。
- motion preset 会通过 `data-pet-effect-presets` 命中不同 motion sublayer；transform / will-change / 透明窗口合成层都可能影响运行时清晰度。

### `src/pet-stage.ts`

- 首次 render 会根据 `petScale` 输出显式 frame 尺寸变量。
- 重启后会重新生成这套初始 DOM 和 CSS 变量，因此能清掉运行中旧值。

## 外部资料线索

外部检索没有找到与本现象完全同句的官方 Tauri issue，但有多类高相关问题：

- Tauri / WebView 在 macOS 上配合 CSS `transform: scale()` 后可能出现 canvas 或内容模糊。
- WebView2 存在 DPI / `RasterizationScale` 变化后内容模糊或需要 resize 才恢复的历史问题。
- Tauri / wry 透明窗口在某些平台上存在 repaint / compositor 状态异常，resize 或重建窗口可作为 workaround。
- Tauri 官方 API 区分 `LogicalSize` 与 `PhysicalSize`，并提供 `scaleFactor()` / scale factor changed 相关能力；显示器切换时需要关注 logical / physical 边界是否被重新计算。

这些资料支持“重启后恢复可能来自 WebView / compositor / raster backing 被重建”，但还不足以确认本仓库中的单一根因。

## 后续复现时的排查步骤

如果再次出现“桌宠整体变糊，重启后恢复”，建议按下面顺序排查：

1. 记录发生前后的显示环境：是否刚插拔外接屏、是否切换主显示器、系统缩放比例是否变化。
2. 不重启，尝试触发一次桌宠 resize；如果 resize 后恢复，优先怀疑 WebView raster / compositor / scale factor 状态。
3. 检查运行时 DOM：
   - `.pet-stage` 的 `--pet-scale`
   - `--pet-subject-frame-width`
   - `--pet-subject-frame-height`
   - `data-pet-effect-presets`
   - `data-pet-playback-mode`
   - `data-pet-face-visibility`
4. 对比当前窗口所在显示器的 scale factor，与 `src/pet-window.ts` 中 logical / physical 换算是否一致。
5. 用非透明窗口或禁用 motion preset 做一次对照，区分透明 compositor 问题与 motion transform 问题。
6. 如果确认 resize 可恢复，考虑加入一个显示器 scale factor 变化后的轻量重刷策略，而不是直接重启应用。

## 已落地修复

当前修复采用轻量刷新策略，而不是重启应用或强制 native resize：

1. `src/pet-window.ts` 暴露 Tauri `onScaleChanged` 事件，让前端能感知显示器 DPI / scale factor 变化。
2. `src/pet-app.ts` 在 scale factor 变化后重新应用当前 `--pet-scale`、`--pet-subject-frame-width` 和 `--pet-subject-frame-height`。
3. 同一刷新路径会重新请求 visual bounds，并派发一次浏览器 `resize` 事件，促使透明 WebView / DOM / CSS layout 重新同步。
4. `src/pet-app.test.ts` 覆盖 scale factor 变化后舞台 CSS 变量会从 stale 状态恢复。
5. `src/pet-window.test.ts` 覆盖 Tauri scale factor 变化事件会被窗口控制器转发。

这不是重建窗口级别的强 workaround，而是先覆盖当前最小、低风险的运行态刷新缺口。

## 可能的后续修复方向

若后续在真实设备上仍能复现，可考虑：

1. 在显示器 scale factor 改变后强制刷新 runtime renderer 的 face visibility 与 applied action dataset。
2. 对透明窗口 compositor 问题，评估是否需要一次轻量窗口 resize / repaint workaround。
3. 为 `pet-window.ts` 增加 logical / physical scale factor 变化下的更多尺寸换算回归测试。

## 当前结论

当前已为“外接高分屏切回较低分辨率显示环境后，Tauri WebView / compositor 运行态未完整刷新”的高概率路径加入最小护栏。重启后恢复说明素材文件本身大概率没有永久降清晰度；若后续再次出现，应优先收集显示器 scale factor、窗口尺寸、DOM CSS 变量和动作 dataset 状态，再判断是否需要升级到 native resize / repaint workaround。
