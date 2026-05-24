# 桌宠 resize 退出闪动与主体锚点漂移复盘

> 当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/design/resize-bottom-toolbar-design.md`
> 当前对应代码路径：`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/pet-app/scale-style.ts`、`src/pet-app/control-surface.ts`、`src/shell/pet-window.ts`、`src/styles/pet-stage.css`
> 提示：本文是历史复盘，正文中的旧路径只作为排查线索；进入实现前以当前事实来源和当前代码路径为准。

## 背景

这次问题集中在桌宠 resize 编辑模式的进入和退出收尾上。

用户看到的现象不是单一 bug，而是一组连在一起的视觉不稳定：

1. 点击 resize 的“保存”或“取消”时，框线和按钮会闪一下。
2. 进入 resize 或退出 resize 时，桌宠主体会相对屏幕位置偏移。
3. 退出时的框线动画不一致：有时像正常收尾，有时像被窗口 resize 突然打断。

这些现象最容易被误判为 CSS 动画问题，或者是按钮隐藏时机太早。但真正的问题在于：resize 编辑态同时影响 DOM 布局、Tauri/WebView 外层窗口尺寸和用户感知到的主体锚点。如果这三层没有同一个收尾合同，保存和取消都会暴露出短暂错位。

## 最终结论

根因链路是四段叠加：

1. 编辑态需要额外的 `controlAllowance`，它会改变窗口布局合同。
2. DOM 侧通过 `resizeLayoutActive` 让 `.pet-shell` / `.pet-stage` 进入带控制条预留空间的布局。
3. Tauri/WebView 的真实 `outerSize` 不一定在 `setSize` / frame sync Promise 返回前后马上与目标尺寸一致，需要等待 settle。
4. 进入和退出 resize 时，稳定锚点应是 subject frame 的固定点，而不是窗口中心。

也就是说，保存/取消的闪动不是“按钮隐藏得不好看”，而是 resize chrome、DOM 布局和原生窗口尺寸在不同帧里先后切换，用户就看到了中间态。

## 关键证据

### 1. 保存/取消时 chrome 先消失

旧链路里保存或取消会立刻把 `isResizeEditing` 设为 false，并同步隐藏：

- resize overlay
- 四角 handle
- 保存 / 取消按钮
- scale label

但窗口此时还在从“编辑态布局”切回“普通态布局”。控制条预留空间消失、窗口尺寸变化和主体重新居中不在同一帧完成，就会看到明显闪一下。

### 2. DOM 布局态和窗口布局态没有一起收尾

编辑态不仅是显示 overlay。它还意味着布局合同里存在 `controlAllowance`，并且 DOM 需要通过 `data-pet-resize-layout-active="true"` 进入对应布局。

如果退出 resize 时先把 DOM 切回普通态，而 Tauri 外层窗口还没完成真实尺寸收敛，WebView 里的 subject frame 会先按普通态重新排版。等外层窗口再 settle 一次，主体又会动一次。

### 3. 进入/退出用窗口中心锚定会移动主体

窗口中心不是用户正在看着的东西。resize 编辑态会在主体框下方增加控制条预留空间，所以窗口中心和 subject frame 中心不是同一个稳定点。

如果进入或退出 resize 时用 center-stable window syncing，窗口本身看似稳定，但 subject frame 会被控制条 allowance 推动，表现为主体位置偏移。

### 4. Tauri/WebView 的 `outerSize` 有实际 settle 时间

原生窗口 resize 不是纯同步 DOM 操作。尤其是在同时移动和改尺寸时，Tauri/WebView 观察到的 `outerSize` 可能晚一小段时间才到目标值。

如果 UI 在目标 layout 请求发出后马上收尾，就会偶然依赖某次 resize 的完成时机。机器、平台或 WebView 调度稍有不同，退出框线动画就会不一致。

## 这次是怎么修的

### 1. 用显式 closing / settling 状态收尾

退出 resize 时不再立刻隐藏 resize chrome，而是进入一个显式的退出收尾态：

- `isResizeEditing = false`
- `isResizeExitSettling = true`
- overlay、handle、保存/取消按钮和 scale label 继续可见
- DOM 仍保持 `resizeLayoutActive`

等窗口布局同步完成后，再把 `isResizeExitSettling` 清掉，并用一次不触发窗口同步的 UI 更新真正隐藏 chrome。

这让退出动画依赖明确状态，而不是偶然依赖窗口 resize 是否刚好已经完成。

### 2. `resizeLayoutActive` 承接 control allowance

`applyPetScaleStyle()` 不只写 `--pet-scale` 和 subject frame 尺寸，也要在 resize chrome 可见时写入：

- `--pet-resize-control-allowance-height`
- `data-pet-resize-layout-active="true"`

CSS 再根据这个状态让 shell / stage 使用编辑态布局。这样“控制条还在”和“布局还为控制条预留空间”是同一件事，不会出现 chrome 可见但布局已经回普通态，或布局还在编辑态但 chrome 先消失的错配。

### 3. 退出时等待真实 `outerSize` settle

保存 / 取消发起窗口布局同步后，不能只认为调用完成就万事大吉。退出编辑态时，需要在短时间内轮询 `getWindowOuterSize()`，直到观察到的外层窗口尺寸等于目标 layout，或超时放弃。

这个等待只用于退出收尾，目的是让最后一帧 chrome 隐藏发生在外层窗口已经稳定之后。

### 4. 进入/退出锚定 subject frame

进入和退出 resize 都应该保持 subject frame 的固定点，而不是保持窗口中心。

这次采用的是 subject frame 的 top-left 锚点：

- 从普通态进入编辑态时，保持普通态 subject frame 的 top-left 到编辑态 subject frame 的 top-left 不动。
- 从编辑态退出普通态时，反向保持同一个主体锚点。
- 只有显式拖某个 corner resize 时，才用对应 corner 锚点。

这样 control allowance 增减只影响窗口如何包住主体和控制条，不再把主体本身推走。

### 5. 同步移动和改尺寸

当 resize 同时需要改变窗口位置和窗口大小时，不能让 `setPosition` 和 `setSize` 串行暴露中间状态。

macOS / Tauri runtime 下优先走原生命令一次性同步 window frame；fallback 下也应尽量并行提交 size 和 position，减少 WebView 看到半成品窗口框的机会。

## 之前为什么会误判

### 1. 闪动看起来像 CSS 问题

框线闪动很容易让人先去查 transition、opacity 或 hidden 切换。但这里的核心不是动画曲线，而是动画期间布局事实已经变了。

只调 CSS 最多能遮住一部分闪动，不能解决 subject frame 被重新锚定的问题。

### 2. 保存和取消容易被当成两个问题

保存会提交新 scale，取消会恢复旧 scale，看起来像两条路径。

但这次它们共享同一个失败模式：退出编辑态时都要从“带 control allowance 的窗口布局”回到普通窗口布局。真正应该统一的是退出收尾模型。

### 3. 窗口中心稳定不等于主体稳定

在普通居中布局里，窗口中心稳定经常看起来没问题。一旦 resize 编辑态加入底部控制条 allowance，窗口中心就不再代表桌宠主体中心。

以后只要某个模式会改变主体外部的 UI 空间，就应该先问：用户希望稳定的是窗口，还是 subject frame？

## 推荐的后续维护原则

1. **resize chrome 可见时，DOM 布局也必须处于 resize layout active。**
2. **退出 resize 必须有显式 closing / settling 状态，不要直接把编辑态和 chrome 可见性绑死。**
3. **保存和取消应共享同一条退出收尾链路。**
4. **进入/退出 resize 应锚定 subject frame；窗口中心只适合没有额外 control allowance 的普通 resize。**
5. **Tauri/WebView 窗口尺寸要以实际 `outerSize` 观察为准，不能只相信请求已经发出。**
6. **同时改 position 和 size 时，要避免串行暴露半完成窗口 frame。**

## 涉及的关键文件

- `src/pet-app/control-surface.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/pet-app/scale-style.ts`
- `src/shell/pet-window.ts`
- `src-tauri/src/commands/window.rs`
- `src/styles.css`
- `src/pet-app/control-surface.test.ts`
- `src/pet-app/window-layout.integration.test.ts`
- `src/pet-app/window-layout-sync.test.ts`
- `src/pet-app/scale-style.test.ts`
- `src/shell/pet-window.test.ts`
- `src/styles.test.ts`

## 验证方式

这类修复需要同时覆盖聚焦测试、完整前端验证和 Tauri 壳层验证。

建议验证命令：

```bash
npx vitest run src/pet-app/control-surface.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/window-layout-sync.test.ts src/pet-app/scale-style.test.ts src/shell/pet-window.test.ts src/styles.test.ts
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm test
```

手测重点：

1. 进入 resize 时，主体相对屏幕位置不跳。
2. 拖到一个明显不同的比例后点击“保存”，框线和按钮应等待窗口收稳后再消失，不出现闪动。
3. 拖到不同的比例后点击“取消”，主体回到保存比例，退出过程不漂移、不闪动。
4. 连续快速保存 / 取消时，不应重复触发退出收尾或出现半隐藏 controls。
5. macOS Tauri 运行时下，进入/退出 resize 时窗口 frame 不应出现先移动再变尺寸的中间态。

## 一句话总结

**resize 退出闪动不是单纯动画问题，而是 resize chrome、DOM control allowance 和 Tauri/WebView outerSize 没有同一个收尾合同；稳定方案是显式 closing 状态、等待真实窗口尺寸 settle，并始终用 subject frame 作为进入/退出锚点。**
