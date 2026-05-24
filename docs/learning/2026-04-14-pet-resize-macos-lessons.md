# 桌宠缩放修复经验记录（macOS / Tauri）

> 当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/architecture/overview.md`、`docs/design/resize-bottom-toolbar-design.md`
> 当前对应代码路径：`src/shell/pet-window.ts`、`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/pet-app/layout.ts`、`src-tauri/src/commands/window.rs`
> 提示：本文是历史复盘，正文中的旧路径只作为排查线索；进入实现前以当前事实来源和当前代码路径为准。

## 背景

这次修复的目标，是解决桌宠在调整大小时的两个核心问题：

1. 鼠标拖拽缩放时不跟手，尤其是从大往小缩时，鼠标会脱离边缘定位线。
2. 从大往小缩时出现窗口尺寸在两个状态之间快速切换，表现为明显闪动。

后续在重构过程中，又暴露出第三个问题：

3. 在 macOS 上切换为 Tauri 原生 `startResizeDragging` 后，运行时根本无法开始缩放。

## 最终结论

这类问题不能再用“前端拖拽几何 + 原生窗口同步”混合方案硬补。最终稳定方案是：

- **Windows / Linux**：优先走 Tauri 原生 `startResizeDragging`。
- **macOS**：直接走手动 fallback。
- **所有平台都统一只保留一个缩放事实来源：`petScale`。**

也就是说，拖拽过程中不再让 DOM 边界、`getBoundingClientRect()`、窗口位置回写三套坐标系互相影响。

## 之前为什么会失败

### 1. 坐标系混用

旧实现一边用：

- `clientX/clientY`
- `getBoundingClientRect()`
- overlay / visual frame 的边界

另一边又在拖拽过程中立即触发：

- `setPosition()`
- `setSize()`
- CSS `--pet-scale`

结果就是：鼠标参考系还是旧的，但窗口和 DOM 的边界已经变化了。缩小时这个误差最明显，所以会“不跟手”。

### 2. 双反馈环

旧链路里同时存在：

- DOM 根据缩放重算视觉边界
- Tauri 根据锚点重算窗口尺寸和位置

这会在缩小时形成互相纠偏，导致闪动。

### 3. macOS 上原生 resize 不可用

排查到 `tao` 的 macOS 实现后确认：

- `drag_resize_window` 在 macOS 上是 `NotSupported`
- 所以 `startResizeDragging` 不是可靠方案

这意味着测试里 mock 出来的“原生 resize 成功”并不代表 macOS 运行时真的支持。

## 这次是怎么修的

### 第一层：重构 resize 架构

先把原先的“前端几何驱动缩放”拆掉：

- `pet-control-surface.ts`
  - 去掉依赖 `getBoundingClientRect()` 的 resize 几何计算
  - handle 按下后不再直接根据 DOM 边界算 scale
- `pet-app.ts`
  - 不再把拖拽中的窗口同步当作 resize 主链路
  - 改成由窗口 resize 结果反推 `petScale`
- `pet-window.ts`
  - 提供 `startResizing()`、`onResized()`、`getWindowOuterSize()` 等接口

### 第二层：平台分流

最终策略不是“所有平台都原生”，而是：

- **非 macOS**：尝试 native resize
- **macOS + Tauri runtime**：直接跳过 native resize，立刻进入 manual fallback

这里的关键点是：

- 不能只看 `navigator.userAgent`
- 要识别 **Tauri 运行时里的 macOS**
- 否则会误伤 jsdom / 浏览器测试环境

### 第三层：macOS fallback 设计

macOS fallback 不是回到旧方案，而是换成了更稳定的版本：

- 使用 `screenX/screenY`
- 使用拖拽开始时的 `startScale`
- 根据 corner 方向把屏幕位移映射为 scale 增减
- 只更新 `draftPetScale`

这样做的好处是：

- 不依赖 DOM 边缘实时矩形
- 不依赖窗口正在移动后的浏览器视口坐标
- 至少在坐标空间上是单一的，明显比旧方案稳定

## 这次排查里最重要的经验

### 1. 测试通过不代表平台支持

这次最大的坑，是我们一开始把接口 mock 通了，就以为运行时也成立。

但真正去查 `tao` 源码后发现：

- macOS 平台实现直接返回 `NotSupported`

所以这类桌面壳层能力，**一定要查到平台实现**，不能只看 TypeScript 类型和单元测试。

### 2. 桌面窗口问题必须区分平台

窗口拖拽、缩放、透明、无边框，这类问题不是纯前端问题。

- Web 层能跑
- Tauri API 能调用
- 不代表目标平台真的支持该行为

以后遇到类似问题，必须优先确认：

1. Tauri JS API 是否存在
2. capability 是否允许
3. tao / wry 对目标平台是否真正支持

### 3. fallback 必须是“另一套稳定模型”

fallback 不能只是把旧坏逻辑重新打开。

这次如果退回 `clientX + rect` 那套，等于把之前的“不跟手”和“闪动”重新带回来。正确做法是：

- native 不行时，切到一套新的、单坐标系的手动模型

## 推荐的后续维护原则

1. **不要再把 DOM rect 作为 resize 主依据。**
2. **不要在缩放过程中同时驱动 DOM 缩放和窗口锚点回写。**
3. **macOS 上默认视为 native borderless resize 不可靠。**
4. **以后修改 resize 行为时，先跑平台路径验证：**
   - macOS 是否走 fallback
   - Windows / Linux 是否仍走 native
5. **新增窗口交互能力时，先确认 tao 平台实现再设计。**

## 这次改动涉及的关键文件

- `src/pet-control-surface.ts`
- `src/pet-app.ts`
- `src/pet-window.ts`
- `src/pet-control-surface.test.ts`
- `src/pet-app/app.integration.test.ts`
- `src/pet-window.test.ts`
- `src-tauri/tauri.conf.json`
- `src-tauri/capabilities/default.json`

## 验证方式

本次修复完成后，使用以下命令验证：

```bash
npm test
npm run build
```

验证结果：

- `npm test` 通过
- `npm run build` 通过

## 一句话总结

**桌宠缩放这类问题，本质上是桌面窗口平台能力问题，不是单纯前端拖拽问题；稳定方案必须按平台分流，并且保证缩放链路只有一个真实坐标模型。**
