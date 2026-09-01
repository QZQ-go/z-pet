# Learning Index

`docs/learning/` 存放疑难问题排查复盘。它适合帮 Agent 找线索和复用排查顺序，但不是当前代码地图；每篇正文形成于当时的代码结构，进入实现前应先读本文列出的当前事实来源。

## Resize / Window Layout

### [桌宠固定主窗口内 CSS resize preview 漂移复盘](./2026-06-08-pet-resize-fixed-window-css-preview-lessons.md)

- 适用场景：slider resize preview 在小主窗口内只靠 CSS 放大，前半段底部锚定正常，超过某个 scale 后开始右上漂移、裁切，slider / 保存取消菜单被一起带走。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/architecture/state/control-surface.done.md`。
- 当前代码入口：`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-listeners.ts`、`src/pet-app/scale-style.ts`、`src/styles/pet-stage.css`。

### [桌宠 Windows resize 闪烁与裁切复盘](./2026-06-05-pet-resize-windows-lessons.md)

- 适用场景：Windows 调整桌宠大小时透明无边框窗口闪烁、缩小时裁切 / 回弹、放大时底部工具条或角点被窗口边界隐去、macOS 稳定但 Windows 不稳定。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-listeners.ts`、`src/pet-app/layout.ts`、`src/shell/pet-window.ts`、`src-tauri/src/commands/window.rs`。

### [桌宠 resize 首帧框线偏小复盘](./2026-05-30-pet-resize-animated-rect-lessons.md)

- 适用场景：点击「调整大小」后首帧框线偏小、移动桌宠或拖动一次 resize 后框线突然恢复、重启后复现时机不稳定。
- 先读当前事实来源：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/asset-store/pet-visual-frame.ts`、`src/pet-app/visual-geometry.ts`、`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/runtime/pet-runtime.ts`、`src/styles/motion-keyframes.css`。

### [桌宠缩放框漂移问题复盘](./2026-04-14-pet-resize-frame-drift-lessons.md)

- 适用场景：resize 时图片相对框线右下漂移、100% 正常但缩小时偏移、subject frame 与 overlay 尺寸合同不一致。
- 先读当前事实来源：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/pet-app/scale-style.ts`、`src/pet-app/layout.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/visual-geometry.ts`、`src/runtime/pet-stage.ts`、`src/styles/pet-stage.css`。

### [桌宠缩放修复经验记录（macOS / Tauri）](./2026-04-14-pet-resize-macos-lessons.md)

- 适用场景：macOS 原生 resize 不可用、拖拽不跟手、窗口尺寸与 `petScale` 双反馈。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/overview.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/shell/pet-window.ts`、`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/pet-app/layout.ts`、`src-tauri/src/commands/window.rs`。

### [桌宠 resize 退出闪动与主体锚点漂移复盘](./2026-05-13-pet-resize-exit-settle-lessons.md)

- 适用场景：保存 / 取消 resize 时框线闪动、主体锚点漂移、退出编辑态窗口 settle 时序不稳定。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/pet-app/scale-style.ts`、`src/pet-app/control-surface.ts`、`src/shell/pet-window.ts`、`src/styles/pet-stage.css`。

### [桌宠 resize 末帧瞬移与手动拖拽手感修复复盘](./2026-05-13-pet-resize-manual-sync-lessons.md)

- 适用场景：拖拽结束最后一帧回弹、手动 resize 过程中窗口逐帧跑偏、corner anchor 丢失。
- 先读当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`。
- 当前代码入口：`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/shell/pet-window.ts`、`src/pet-app/scale-style.ts`。

## Motion Handoff

### [桌宠动作交接关键帧错位问题复盘](./2026-04-21-pet-action-handoff-keyframe-lessons.md)

- 适用场景：once action 完成后接基础持续动效时立刻左跳、关键帧终帧与接管姿态不一致。
- 先读当前事实来源：`docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md`、`docs/architecture/runtime/pet-runtime.done.md`。
- 当前代码入口：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/runtime/pet-action-template-catalog.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`。

### [电话反馈“嘿！”动作交接抽帧复盘](./2026-05-13-phone-call-double-take-motion-layer-handoff-lessons.md)

- 适用场景：`double-take`、`alert-pop`、`freeze-then-release` 或 phone-call feedback 动作结束时掉落 / 抽帧。
- 先读当前事实来源：`docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md`、`docs/issue/closed/2026-04-24-pet-action-handoff-motion-layer-reset.md`。
- 当前代码入口：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`。

## UI Motion

### [聊天 rail 切换左上残影复盘](./2026-06-11-chat-rail-visibility-transition-flash-lessons.md)

- 适用场景：聊天窗口 rail-stage 在「桌宠陪伴 / 聊天记录」单按钮切换时，旧面板内容在窗口左上角闪现一帧，最终态截图正常但肉眼能看到残影。
- 先读当前事实来源：`docs/product/AI桌宠聊天产品说明.md`、`docs/architecture/ai/ai-chat-runtime-events.done.md`。
- 当前代码入口：`src/chat/pet-chat-layout.ts`、`src/chat/pet-chat-app.ts`、`src/styles/chat.css`、`src/styles-chat.test.ts`。

## Native Renderer / DComp

### [DComp spike「全透明」结案复盘（crossOrigin + 测量伪影）](./2026-08-28-dcomp-spike-transparency-unblock.md)

- 适用场景：dcomp dev spike 打开后看似无内容/全透明，或想在 cargo test 里做原生窗口可见性探针。
- 先读当前事实来源：`docs/development/done/2026-06-26-windows-native-pet-surface-spike.md`（历史结论需按本文重评）、`docs/architecture/host-shell-windowing.done.md`。
- 当前代码入口：`src-tauri/src/platform/native_pet_dcomp_surface.rs`、`src/shell/native-pet-surface-spike.ts`、`src/pet-app/native-renderer-controller.ts`。

## Related Issue Entrypoints

- Resize geometry fallback：`docs/issue/closed/2026-04-27-pet-suite-resize-geometry-fallback.md`
- Display scale blur：`docs/issue/closed/2026-04-24-pet-blurry-after-display-scale-change.md`
- Motion layer reset：`docs/issue/closed/2026-04-24-pet-action-handoff-motion-layer-reset.md`
- AI diagnostic history：`docs/issue/closed/2026-05-16-ai-chat-diagnostic-history-gap.md`

## 排查原则

- 先看当前事实来源，再读复盘正文。
- 正文里提到的 `src/styles.css`、旧 `src/pet-*.ts` 等路径可能已经拆分；当前路径以 `docs/architecture/codebase-organization.done.md` 和各主题 architecture 文档为准。
- learning 文档可以提供“为什么当时会误判”的经验，但不能替代当前测试、当前代码和长期边界。
