ID: ZP-2026-0077
Kind: bug
Priority: P1
Title: 桌宠透明区域点击穿透与命中测试加固
Owner: qzq
Created: 2026-09-25
Updated: 2026-09-25
Scope: runtime / host-shell / assets
Source: 用户反馈与鲸鱼娘截图场景
Parent: -
Children: -
External-Issue: -
Severity: medium
Depends-On: -
Related: docs/tasks/ready/ZP-2026-0004-resize-native-drag-click-through-stale-interactivity.md、docs/architecture/host-shell-windowing.done.md、docs/architecture/assets/pet-image-manager-design.done.md

# 桌宠透明区域点击穿透与命中测试加固

## 当前交接摘要

鲸鱼娘素材的可见主体占透明画布比例较小。主桌宠窗口使用整窗 `setIgnoreCursorEvents` 模式，透明 DOM 卡片本身不会阻止点击；命中测试读取 PNG alpha 后决定窗口是否 interactive。当前实现中，alpha raster 解码、Canvas 读取或 asset protocol CORS 失败时，会把整个 cardRect 作为可交互区域，导致视觉透明处遮挡后层窗口并触发摸头动作。CORS/SecurityError 是待验证的高概率原因，需在实现时记录 asset URL、assetKey、hitTestSrc、decode/getImageData 错误与恢复结果，不能把现场原因提前定性。

推荐先收口低风险运行时修复：导入素材使用 anonymous CORS；命中读取失败时安全穿透并允许在资源状态变化后重试；raster 成功后点击事件同步复核透明点；光标轮询使用请求代次丢弃旧结果，并由 pointermove 主动刷新。独立低分辨率 hit mask 的生成与导入持久化作为下一阶段，暂不改变 `.zpet` manifest。

## 目标

- PNG/WebP 通过 asset protocol 加载时可被 Canvas 读取 alpha。
- 命中测试失败时不再默认阻挡整张透明卡片。
- 已完成 raster 解析后，点击事件不能因 100ms 轮询滞后把透明点误送进反馈动作。
- 光标快速移动时，旧的异步命中结果不能覆盖较新的窗口交互状态。
- 保持主体点击、右键菜单、拖拽和 resize 控制面行为兼容。

## 计划分步交付

### Phase 1 — 运行时加固（首个实现波次）

1. `src/runtime/pet-hit-test.ts` 的图片加载在设置 `src` 前指定 `crossOrigin = "anonymous"`；将 CORS 视为诊断假设，记录并区分图片未 ready、decode、Canvas `getImageData` 和 SecurityError。
2. raster 失败返回 `false`，保持 click-through；失败缓存必须区分稳定不支持与临时失败，并在 appearance/asset URL、协议就绪、窗口可见性或退避重试时失效，避免一次失败永久禁用素材。
3. 增加已 settle raster 的同步查询接口，卡片 click handler 在 dispatch 反馈动作前再次检查当前点。
4. `syncInteractivityFromCursor()` 增加请求代次；pointermove 触发即时刷新，低频轮询继续作为 watchdog。由于窗口进入 `interactive=false` 后可能收不到 pointermove，native interactivity 刷新仍是必要路径；代次只负责丢弃旧结果，不能代替及时刷新。
5. 命中测试必须绑定当前正在显示的 resolved visual/material 快照，确保 `assetKey`、`src` 和 `hitTestSrc` 一致；坐标映射需明确 flip、translate、scale、tilt 等 CSS transform，动画过渡期间采用 DOM 逆变换或保守穿透策略。
6. 为 CORS/解码诊断、同步点击保护、失败穿透、素材快照绑定和坐标变换添加回归测试。

### Phase 2 — 资产命中 mask（后续）

在安装 / 导入阶段基于 `hitTestSrc` 的素材 alpha 生成低分辨率 bitset mask，metadata 至少包含源 hash、尺寸、alpha threshold、边缘膨胀策略和算法版本，作为 installed asset metadata 投影给 runtime。每个 action-group material 都要有独立 mask；运行时优先消费与当前 resolved visual 绑定的 mask，Canvas 仅作为兼容回退。控制台提供 mask 预览与少量边缘膨胀调节后，再考虑扩展 `.zpet` portable contract；旧版本、缺失或尺寸不兼容的 mask 必须失效并可重建。

## 验收标准

- 命中 raster 正常时，主体像素可以点击，透明像素可以穿透。
- raster 解码、Canvas 或 CORS 失败时，透明窗口不会整卡挡住后层应用。
- 已解析 raster 场景中，光标从主体快速移向后层按钮时，旧 interactive 状态不会触发摸头。
- 动作素材切换、翻牌和缩放/倾斜/位移动画中，命中源与当前可见 visual 保持一致；无法可靠逆变换时按保守穿透策略处理。
- 临时 decode/CORS/协议失败可在资源就绪或重试条件满足后恢复，不会永久污染同一素材的命中结果。
- 既有 resize、右键菜单、拖拽和视觉翻牌测试保持通过。
- `npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过；失败项若来自既有未修改 ops，须记录明细。

## 非目标、风险与回滚

- 本轮不实现独立 hit mask 的导入、编辑或 `.zpet` manifest 扩展。
- 本轮不改 Tauri 原生 per-pixel hit-test；该能力仍受平台窗口 API 约束。
- 安全失败会让素材主体暂时不可点击，但避免遮挡用户工作区；后续 Phase 2 用持久化 mask 消除该取舍。
- pointermove 不能作为唯一刷新机制；若 native 窗口已经拦截事件，仍需依赖轮询、窗口状态变化和资源就绪回调。
- 回滚方式为恢复 `pet-hit-test.ts` 的失败分支和同步 click guard；CORS 设置可独立保留。

## 证据与回执

当前版本只提交开发方案，尚未宣称 Phase 1 已实现或通过实机验收。

- Phase 1 完成后，用 `src/runtime/pet-hit-test.test.ts`、`src/runtime/pet-runtime.test.ts` 承接回归测试。
- 实机验收需在 `npm run dev:pet` WebView 模式下，用鲸鱼娘套组验证透明区后层按钮、主体摸头、右键菜单和 resize。
