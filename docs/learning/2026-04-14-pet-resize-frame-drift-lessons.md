# 桌宠缩放框漂移问题复盘（scale shrink drift）

> 当前事实来源：`docs/architecture/assets/pet-asset-geometry-boundary.done.md`、`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`
> 当前对应代码路径：`src/pet-app/scale-style.ts`、`src/pet-app/layout.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/visual-geometry.ts`、`src/runtime/pet-stage.ts`、`src/styles/pet-stage.css`
> 提示：本文是历史复盘，正文中的旧路径只作为排查线索；进入实现前以当前事实来源和当前代码路径为准。

## 背景

这次问题最开始看起来像素材边界不准、custom asset 错位、overlay 几何异步错乱。

但用户后来补充了一条决定性信息：

1. **拉到 100% 时，图片始终在框正中间。**
2. **只要往小缩，图片就会相对框往右下角偏。**
3. **这对任意图片都成立，不是某一张素材特例。**

这三条一起出现时，问题本质已经不是图片边界提取，而是 **缩放时有两套尺寸合同没有保持一致**。

## 最终结论

根因是：

- `pet-stage` / `pet-resize-overlay` 使用的是 JS 按固定 320×440 基准算出来的缩放尺寸；
- `.pet-subject-frame` 却还在 CSS 里通过 `100vw / 100vh` 推导出来的 `--pet-subject-base-width/height` 再乘一次 `--pet-scale`；
- 当真实窗口跟着缩小时，`100vw / 100vh` 本身已经变小，于是 `.pet-subject-frame` 实际上被 **重复缩放了一次**。

结果就是：

- 框和 overlay 还在按“正确的单次 scale”工作；
- 图片容器已经变成“窗口先缩一次 + CSS 再缩一次”；
- scale 越小，偏差越大，视觉上就表现为图片逐渐往 **右下角** 漂移。

## 关键证据

这次真正把问题钉死的不是单元测试，而是 live 页面测量。

在浏览器里模拟 Tauri 缩窗场景：

- viewport: `304 × 364`
- `petScale = 0.5`

修复前，真实 DOM 测到：

- `overlayRect.width = 160`
- `subjectRect.width = 80`

也就是：

- overlay 还按 320 × 0.5 = 160 工作；
- subject frame 又被 CSS 缩成了 80；
- 图片被居中放在这个更小的 subject frame 里，于是相对 overlay 明显错位。

这条证据和用户观察完全一致：

- `100%` 正常；
- 越缩越偏；
- 所有图片都一样。

## 之前为什么会误判

### 1. 一开始太像图片几何问题

因为 visual frame 本身就是围绕图片轮廓算的，所以第一直觉很容易怀疑：

- alpha threshold 不对
- custom idle 图几何提取失败
- mode 切换时旧几何残留

这些方向并不是完全错，但它们解释不了“**所有图片在 100% 都正常**”。

### 2. 测试环境没覆盖真实缩窗条件

在 jsdom / 常规测试里，`100vw` 和真实桌面窗口缩放联动不明显，所以“viewport 先缩，再乘 scale 一次”的错误不容易暴露。

必须把窗口尺寸缩到和 scale 一致的真实运行态，问题才会彻底显形。

## 这次是怎么修的

### 修正原则

让以下三层都使用 **同一组显式尺寸变量**：

1. `.pet-stage`
2. `.pet-subject-frame`
3. `.pet-resize-overlay`

而不是让其中一层继续从 `100vw / 100vh` 自行推导。

### 具体改动

#### 1. `src/pet-stage.ts`

在 `renderPetStage()` 里直接根据固定基准算出：

- `--pet-subject-frame-width`
- `--pet-subject-frame-height`

并把它们和 `--pet-scale` 一起作为 stage 的 inline style 输出。

这样在 `petScale = 0.5` 时，渲染合同就是明确的：

- width = `160px`
- height = `220px`

不会再依赖当时窗口 viewport 有多大。

#### 2. `src/styles.css`

把以下选择器改成优先吃显式 frame 尺寸：

- `.pet-stage`
- `.pet-subject-frame`
- `.pet-resize-overlay`

核心思想是：

- 允许 `--pet-stage-width/height` 作为 fallback 保留；
- 但正常运行时优先使用 `--pet-subject-frame-width/height`；
- 避免 CSS 重新走 viewport 推导路径。

#### 3. `src/pet-layout-contract.test.ts`

新增专门回归测试，锁定两件事：

1. `renderPetStage()` 在缩放时会输出显式 frame 尺寸；
2. CSS 会让 stage 和 subject frame 都优先使用这组显式尺寸。

## 修复后的 live 验证

同样在：

- viewport: `304 × 364`
- `petScale = 0.5`

修复后再次测量：

- `subjectRect.width = 160`
- `overlayRect.width = 160`

也就是：

- subject frame 和 overlay 终于回到同一个坐标系；
- 之前那个 `80 vs 160` 的结构性错配被消掉了；
- 用户看到的“越缩越往右下偏”也就随之消失。

## 这次排查最重要的经验

### 1. 用户提供的“规律性”比截图本身更有价值

最关键的不是“框偏了”，而是：

- 100% 正常
- 越缩越偏
- 所有图都这样

这三条一旦成立，就应该优先怀疑：

- scale 参与了两套不同的尺寸合同
- 或者同一个 scale 在某层被重复应用

而不是继续围绕图片边界打转。

### 2. live DOM 测量比 mock 更能说明问题

这次真正定案的是直接量：

- `subject-frame`
- `overlay`
- `visible image`

在真实缩窗下的宽高和位置关系。

尤其是 `subjectRect.width = 80`、`overlayRect.width = 160` 这种证据，一眼就能说明问题不是“感觉偏了”，而是两套合同真的不一致。

### 3. viewport 派生尺寸不能和显式缩放合同混用

一旦窗口本身也在变化，就不能让某一层继续依赖：

- `100vw`
- `100vh`

再去推导 stage / frame 尺寸。

因为窗口变化本身已经带来了一次缩放，再乘 `--pet-scale` 就很容易形成双重缩放。

## 以后遇到类似问题的排查顺序

1. 先问用户：问题是否只在某个 scale 出现，还是所有 scale 都出现。
2. 如果 100% 正常、缩小时变差，优先查 **尺寸合同**，不要先查图片边界。
3. 直接量 live DOM：
   - stage
   - subject frame
   - overlay
   - visible image
4. 如果任何两层在同一 scale 下尺寸不一致，先修合同，再看几何细节。

## 涉及的关键文件

- `src/pet-stage.ts`
- `src/styles.css`
- `src/pet-layout-contract.test.ts`
- `src/pet-stage.test.ts`
- `src/pet-app/visual-geometry.integration.test.ts`
- `src/pet-app/app.integration.test.ts`

## 验证方式

本次修复后使用以下命令验证：

```bash
npx vitest run src/pet-layout-contract.test.ts src/runtime/pet-stage.test.ts src/pet-app/visual-geometry.integration.test.ts src/pet-app/app.integration.test.ts
npm run build
```

验证结果：

- 相关回归测试通过（52/52）
- `npm run build` 通过
- live 页面验证通过：修复后在缩窗 + `scale = 0.5` 下，`subject-frame` 与 overlay 同宽同高

## 一句话总结

**这次不是图片框选算法错了，而是缩放时 `subject-frame` 和 overlay 落在了两套不同的尺寸合同里；修复的关键是把 stage、subject-frame、overlay 全部收敛到同一组显式 frame 尺寸变量。**
