# 桌宠 resize 末帧瞬移与手动拖拽手感修复复盘

> 当前事实来源：`docs/architecture/host-shell-windowing.done.md`、`docs/design/resize-bottom-toolbar-design.md`
> 当前对应代码路径：`src/pet-app/control-surface.ts`、`src/pet-app/window-layout-sync.ts`、`src/pet-app/window-layout.ts`、`src/shell/pet-window.ts`、`src/pet-app/scale-style.ts`
> 提示：本文是历史复盘，正文中的旧路径只作为排查线索；进入实现前以当前事实来源和当前代码路径为准。

## 背景

这次收尾问题表面上看像一个 bug，实际上是两个相邻但不同的失败模式叠在一起：

1. 使用四个边角调整大小时，拖拽结束会在最后瞬移一下。
2. 为了消掉这一下，把手动 resize 改成拖拽过程中实时同步窗口后，手感又被破坏，桌宠会快速往下跑，甚至跑出屏幕。

这两个问题很容易被误判成同一件事，但用户感知其实很清楚：

- 第一阶段的问题是 **结束时多跳一下**。
- 第二阶段的问题是 **拖拽过程本身已经不对劲**。

只有把它们拆开，才能同时保住“结束不瞬移”和“拖拽手感正常”。

## 最终结论

这次稳定方案分成两层：

1. **退出 resize 编辑态时，要记住最后一次有效的 corner 信息。**
   否则保存 / 取消会退回固定锚点收口，用户就会看到最后那一下回弹。
2. **Windows manual resize 实时同步窗口时，当前锚点必须基于上一帧的主体位置计算。**
   不能用下一帧 scale 或“居中的新布局”去回推当前锚点，否则位移会逐帧累计，手感会迅速变坏。

一句话说就是：

- 结束瞬移来自 **收口时丢失最后拖拽 corner**；
- 拖拽手感崩坏来自 **实时同步时把 current anchor 算错了**。

## 第一阶段：为什么会有最后那一下瞬移

用户给出的观察非常关键：

> 假设桌宠中心原本在 `(x, y)`，拖右上角放大时，视觉上主体已经到了 `(x + A, y + B)`；但现在这套逻辑不允许编辑大小时改变中心，所以结束后又被设回 `(x, y)`。

这个判断和代码链路是对得上的。

### 根因

旧链路里：

- manual resize 在 `mouseup` 后，会按当前 corner 补一次编辑态窗口同步；
- 但保存 / 取消退出编辑态时，`activeResizeCorner` 已经被清掉；
- `window-layout-sync` 随后会回到固定的 top-left / center 稳定逻辑。

于是用户就会看到：

1. 拖拽时视觉上主体已经“顺着 corner 走了”；
2. 退出编辑态时，窗口又按固定锚点收口；
3. 最后一帧出现回弹。

### 修正

退出编辑态时不再只看当下 `activeResizeCorner`，而是保留：

- `lastResizeCorner`
- `pendingResizeExitCorner`

这样保存 / 取消时仍然知道“这轮 resize 最后是从哪个角拉的”，收口就能沿着这次 corner 对应的 opposite anchor 完成，不会退回通用中心修正。

## 第二阶段：为什么第一版修完后手感反而坏了

第一版修复之后，结束瞬移是消失了，但用户马上发现：

- 往任意方向拉，桌宠都会快速向下移动；
- 有时甚至会直接跑出屏幕；
- 这不是结束时的问题，而是拖拽过程中每一帧都在错。

这说明我们虽然拿掉了最后那一下补偿，但新的实时同步模型本身不稳定。

### 真正的根因

当时为了消掉 `mouseup` 才补窗口 frame 的跳变，我把 Windows manual resize 改成了：

- `mousemove` 时就执行窗口同步；
- `mouseup` 不再额外补一次；
- manual session 活跃时屏蔽 echoed resize。

方向本身没错，错的是拖拽时 `current anchor` 的几何来源。

旧的实时同步代码在“编辑态内持续 drag”这条分支里，用的是：

- 当前窗口布局 `previousLayout`
- 但按 **新的 `petScale`** 去推导 centered subject frame anchor

这样会造成一个问题：

- 当前帧窗口里，主体真实位置还是“上一帧 scale”的结果；
- 但算法却拿“下一帧 scale 下的 centered anchor”当 current；
- 每一帧都会多算一点位移；
- 偏移不断累积，最后就表现为窗口一直往下掉。

### 修正

实时同步时，必须明确区分：

- `current`：上一帧真实主体位置
- `next`：这一帧目标主体位置

所以 drag 过程中的 `syncWindowSizeKeepingPoint(...)` 最终改成：

- `current` 用 `previousScale + editing layout` 下的 subject frame anchor
- `next` 用 `petScale + editing layout` 下的 subject frame anchor

这样每一帧都是“从上一帧真实位置，走到这一帧目标位置”的增量同步，不会再把误差叠加下去。

## 这次是怎么修的

### 1. 保留退出时的最后 corner

在 `control-surface` 中新增并维护：

- `lastResizeCorner`
- `pendingResizeExitCorner`

它们只服务于 resize 编辑态退出收口，不改变拖拽过程中 scale 的单一事实来源。

### 2. manual resize 改为拖拽过程中同步窗口

在 Windows manual resize session 中：

- `mousemove` 时直接 `syncUi(previousState)`
- 不再只做 CSS 预览
- `mouseup` 不再补一次窗口同步

这样“拖拽中的视觉状态”和“真实窗口 frame”始终是同一条链路，不会在最后再补一刀。

### 3. manual session 期间忽略 resize echo

`window-listeners` 在 manual resize session 活跃时直接跳过 `onResized` 里的纠偏逻辑。

否则我们刚主动同步的 frame 又会被回传事件重新解释一遍，很容易引入第二套反馈环。

### 4. drag 过程的锚点改成 previous -> next

这是这次真正修好手感的关键：

- `current` anchor 用 `previousScale`
- `next` anchor 用 `petScale`

而不是再去使用“按下一帧 scale 居中后的 current anchor”。

## 之前为什么会误判

### 1. 以为“消掉最后瞬移”就等于修好 resize

其实最后瞬移只是用户最容易看到的症状之一。

如果拖拽过程中和真实窗口 frame 不是同一个模型，末帧跳变就算消掉了，也可能只是把问题转移成更差的拖拽手感。

### 2. 以为实时同步窗口一定会更自然

实时同步本身没有问题，但前提是 current / next 锚点定义正确。

否则它不是“更自然”，而是把错误从最后一帧扩散到每一帧。

### 3. 以为 center-stable current anchor 还能沿用

在 resize 编辑态里，尤其是 corner drag 时，用户真正盯着的是 subject frame 相对角点的关系，不是窗口中心。

一旦 current anchor 继续套用 centered geometry，就很容易把拖拽方向感算反或算偏。

## 推荐的后续维护原则

1. **把“退出收口逻辑”和“拖拽过程同步逻辑”分开看。**
2. **corner drag 结束后，如果还要退出编辑态，必须保留最后一次有效 corner。**
3. **manual resize 若采用实时窗口同步，current anchor 必须来自上一帧真实主体位置。**
4. **manual session 活跃时，要避免 resize echo 再次进入纠偏链路。**
5. **不要只验证“最后还会不会跳”，还要验证“拖拽过程中手感有没有被破坏”。**

## 涉及的关键文件

- `src/pet-app/control-surface.ts`
- `src/pet-app/window-layout-sync.ts`
- `src/pet-app/window-listeners.ts`
- `src/pet-app/control-surface.test.ts`
- `src/pet-app/window-layout-sync.test.ts`
- `src/pet-app/window-layout.integration.test.ts`

## 验证方式

本次修复后的建议验证命令：

```bash
npx vitest run src/pet-app/control-surface.test.ts src/pet-app/window-layout.integration.test.ts src/pet-app/window-layout-sync.test.ts
npm run build
npm test
```

手测重点：

1. 四个 corner 拖拽时，桌宠应顺着手势变化，不应持续往下掉。
2. 四个 corner 拖拽结束时，不应再出现最后那一下瞬移。
3. 保存和取消都应保持一致，不应一个顺、一个跳。
4. 连续多次进入 resize、拖拽、保存，窗口位置不应累积漂移。

## 一句话总结

**这次 resize 收尾问题不是单点 bug，而是“退出收口锚点丢失”和“manual 实时同步 current anchor 算错”两个问题叠在一起；稳定方案是退出时保留最后 corner，拖拽中用上一帧真实主体位置做 current anchor。**
