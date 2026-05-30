# 桌宠 resize 首帧框线偏小复盘

> 当前事实来源：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`
> 当前对应代码路径：`src/asset-store/pet-visual-frame.ts`、`src/pet-app/visual-geometry.ts`、`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-listeners.ts`、`src/runtime/pet-runtime.ts`、`src/styles/pet-stage.css`、`src/styles/motion-keyframes.css`
> 提示：本文是问题复盘，后续实现前仍应先确认当前 architecture 与代码事实。

## 背景

用户进入「调整大小」时，resize 框偶发偏小。只要移动桌宠、拖动一次 resize 角点，或触发一次窗口/scale 更新，框线就会瞬间恢复到正常大小。

这个问题有几个迷惑性很强的观察：

1. 重启后前几次可能正常，后面才复现。
2. 也可能重启第一次就复现。
3. 框线偏小不是一直错，任何一次重新测量都可能恢复。
4. 保存、取消、窗口布局本身没有明显坏掉。

这些现象说明问题不是静态 CSS 错位，也不是素材透明边界永久错误，而是某个首帧测量结果被写进了 resize overlay。

## 最终结论

根因是：resize 视觉框的像素变量曾经依赖 `.pet-image.getBoundingClientRect()`。

但 `.pet-image` 自身长期挂着基础动效：

- `pet-breathe`
- `pet-sway`
- 以及运行时动作可能附加的 transform / motion layer

浏览器的 `getBoundingClientRect()` 会包含当前 transform 后的盒子。也就是说，resize 首帧如果刚好量到呼吸动画的缩小或形变态，就会把偏小的 DOM rect 写成 `--pet-visual-left-px` / `--pet-visual-right-px` 等像素变量。

后续移动桌宠或调整大小会触发重新测量。如果重新测量发生在不同动画相位，或者布局已经更稳定，框线就会突然恢复正常，于是用户看到“动一下就弹大”。

修复原则是：resize frame 不能从正在动画的图片元素读取布局事实。应使用稳定的 `subjectFrame` 尺寸，再根据 asset geometry 的 `imageSize` 与透明 bounds 做 contain 映射。

## 关键证据

### 1. 现象和动画相位吻合

“重启后前几次正常，后面复现”和“重启第一次就复现”并不矛盾。

如果首帧测量受到动画相位影响，那么不同启动时机、不同 CPU/WebView 调度、不同图片加载完成时刻都会改变首次测量点。它天然就是偶发的。

### 2. 触发任意重测即可恢复

如果是窗口布局合同错误，通常会稳定复现，直到某个布局状态改变。

这次只要移动桌宠或轻微 resize 就恢复，更像是旧像素变量被新测量覆盖，而不是 CSS 合同永久错误。

### 3. 代码层确实读取了 animated rect

旧链路在 `src/asset-store/pet-visual-frame.ts` 中：

- 读取 `subjectFrame.getBoundingClientRect()`
- 读取 `visibleImage.getBoundingClientRect()`
- 用二者差值和图片透明 bounds 写入像素变量

其中 `visibleImage` 是动画元素，rect 并不是稳定布局事实。

## 之前为什么会误判

### 1. 第一轮：窗口尺寸 echo 很像根因

进入 resize 会改变外层窗口尺寸，Tauri/WebView 也会回传 resize event。

如果普通态窗口尺寸在编辑态初期被当作用户 resize 输入，确实可能反推出错误 scale。这条路径是真风险，也补了防护：进入编辑态时忽略普通布局尺寸的 stale echo，并等待 edit layout settle。

但它解释不了“重启第一次就复现”和“移动桌宠也恢复”。

### 2. 第二轮：菜单反馈姿态也很像根因

右键菜单会让桌宠进入 phone-call feedback pose，点击「调整大小」时又要退出临时姿态。如果 runtime 在 render 新姿态前先通知 visual geometry 刷新，就可能用新 geometry 测旧图片。

这条路径也是真风险，所以修正为先 render 再通知 `onModeChanged`，并让进入 resize 时先 dispatch `interrupt-rest-cycle` 再同步 UI。

但它仍然解释不了没有菜单姿态残留时的首帧偏小。

### 3. 最终定位：测量对象本身不稳定

前两轮都在查“什么时候测”，最终问题是“测了谁”。

只要测量对象是正在 transform 的 `.pet-image`，哪怕时序全对，某些动画相位下仍可能写出偏小框。

## 这次是怎么修的

### 1. `pet-visual-frame` 不再依赖 animated image rect

`src/asset-store/pet-visual-frame.ts` 改为：

- 仍读取稳定的 `subjectFrame.getBoundingClientRect()`
- 不再用 `visibleImage.getBoundingClientRect()` 参与像素框计算
- 使用 `resolveContainedImageRect(subjectFrameSize, geometry.imageSize)` 得到图片在 subject frame 内的稳定 contain 区域
- 再把 transparent bounds 映射到这个 contain 区域

这样基础呼吸、摇摆、动作 transform 都不会影响 resize 框的初始尺寸。

### 2. 保留窗口与姿态时序防护

本次最终根因是 animated rect，但前两轮发现的路径也值得保留：

- 进入 resize 时忽略普通布局尺寸的 stale native resize echo。
- 进入编辑态也等待 observed outer size settle。
- runtime 先 render 新图片，再触发 geometry refresh。
- control surface 进入 resize 时先退出临时姿态，再同步 resize UI。

它们不直接解决 animated rect，但能防止同类首帧错配从其他入口回来。

### 3. 新增回归测试

关键测试是 `src/asset-store/pet-visual-frame.test.ts`：

- 人为把 `.pet-image.getBoundingClientRect()` mock 成一个被动画 transform 后的偏小 rect。
- 验证输出的 `--pet-visual-*-px` 仍然来自稳定 subject frame contain 映射，而不是 animated image rect。

同时更新 `src/pet-app/visual-geometry.integration.test.ts`，让集成测试期望跟新的稳定测量合同一致。

## 后续排查原则

1. **resize 框线不能读取正在动画的元素 rect 作为布局事实。**
2. 如果用户描述“刚进入不对，动一下就恢复”，优先怀疑首帧测量缓存，而不是静态 CSS。
3. 如果 `getBoundingClientRect()` 用在 resize / hit-test / overlay 对齐上，必须先确认目标元素是否有 transform、animation、motion layer 或 flip。
4. 几何事实分两层：asset transparent bounds 是素材事实，subject frame / contain rect 是稳定布局事实；animated image rect 不是事实源。
5. 三轮以上才定位的问题，复盘时要保留误判路径，因为这些路径通常也是后续 bug 的真实入口。

## 验证方式

建议至少跑：

```bash
npx vitest run src/asset-store/pet-visual-frame.test.ts src/pet-app/visual-geometry.integration.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/control-surface.test.ts src/runtime/pet-runtime.test.ts src/pet-app/window-layout-sync.test.ts
npm run build
```

手测重点：

1. 重启后第一次进入 resize，框线不应偏小。
2. 连续多次打开/取消 resize，框线不应出现“先小后弹大”。
3. 等待桌宠基础呼吸动画处于不同相位后再进入 resize，框线仍应稳定。
4. 进入右键菜单后立刻点「调整大小」，不应拿到 phone-call 临时姿态的框线。
5. 拖动 resize 角点后，框线不应出现二次跳变。

## 一句话总结

**这次 resize 首帧偏小不是窗口尺寸、素材 bounds 或菜单姿态单独导致的，而是 resize overlay 把正在动画的 `.pet-image` rect 当成稳定布局事实；稳定方案是用 subject frame + asset geometry 计算框线，彻底绕开 animated DOM rect。**
