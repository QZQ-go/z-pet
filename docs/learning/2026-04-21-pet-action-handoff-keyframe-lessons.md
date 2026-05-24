# 桌宠动作交接关键帧错位问题复盘（action handoff hitch）

> 当前事实来源：`docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md`、`docs/architecture/runtime/pet-runtime.done.md`
> 当前对应代码路径：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/playground/pet-playground-action-review-model.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`
> 提示：本文是历史复盘，且部分结论已被后续 motion layer ownership 修正；进入实现前以当前事实来源和当前代码路径为准。

> 2026-05-13 补充：本文记录的是当时排查“终帧与后续基础动画起点不一致”的经验。当前 runtime 已经引入 motion layer ownership：基础 `.pet-image` 持续拥有 `pet-breathe` / `pet-sway`，外层 once sublayer 在清理前应回到自身中性值，而不是复制基础层的 `rotate: -1deg`。当前长期事实以 `docs/architecture/runtime/pet-action-handoff-stability.done.md` 和 `docs/issue/closed/2026-04-24-pet-action-handoff-motion-layer-reset.md` 为准。

## 背景

这次问题出现在桌宠右键菜单触发的 `feedback-phone-call` 姿态上。

当右键菜单打开时，桌宠会进入电话反馈动作：

1. 先播放一次性的 `double-take` 动作；
2. 菜单仍打开时，不应回到 `idle`；
3. 一次性动作播完后，应继续停留在 `feedback-phone-call` 姿态，并保持轻微持续运动。

前两点已经修对了，但第三点最开始仍然有明显观感问题：

- 一次性动作结束后，桌宠不会彻底停住；
- 但在切到持续轻动的那一瞬间，图片会**短暂向左跳一下**；
- 看起来像“关键帧没对准”，而不是“状态机切错了”。

## 最终结论

根因不是 runtime 状态切换错误，而是**一次性动画的终帧和后续持续动画的起始姿态没有对齐**。

这次具体是：

- `pet-action-review-alert-once` 的 `100%` 终帧是中性姿态；
- 后续基础持续动画里，`pet-sway` 的起始姿态是 `rotate: -1deg`；
- 所以一次性动作结束、applied action 被清掉、基础持续动画重新接管时，图片会先瞬间落到 `pet-sway` 的起点，视觉上就表现为**突然往左偏一下**。

也就是说，这不是“切换后动画没开”，而是**切换前后两段动画说的不是同一个视觉语言**。

## 关键证据

这次真正把问题钉死的，不是运行时测试，而是样式与运行时职责对照：

### 1. runtime 侧逻辑已经是对的

`src/pet-runtime.ts` 当前行为是：

- `feedback-phone-call` 的一次性动作播完后；
- 如果右键菜单仍开着，不回 `idle`；
- 只清掉当前一次性 applied action；
- 保持 `feedback-phone-call` 模式不变。

这意味着：

- **语义模式没跳**；
- **素材 slot 没换**；
- 真正切换的只是“有 applied action 的一次性特效” → “没有 applied action 的基础持续动效”。

### 2. 样式侧起止姿态不一致

`src/styles.css` 里关键两段是：

#### `pet-action-review-alert-once`

修复前的终帧：

```css
100% {
  transform: translateY(0) scale(1);
}
```

#### `pet-sway`

基础持续动画起点：

```css
0%,
100% {
  rotate: -1deg;
}
```

这两段动画交接时：

- 前者结束在“没有旋转”的终帧；
- 后者开始在“左倾 1 度”的起点；
- 所以 handoff 的第一帧必然产生一个轻微左跳。

## 这次是怎么修的

### 修正原则

不要急着改 runtime 或加过渡状态。

这类问题先问一件事：

> **前一段动画的终帧，是否和后一段动画的起点处于同一个视觉姿态？**

如果不是，优先修关键帧对齐，而不是加更多状态机分支。

### 具体改动

只改了 `src/styles.css` 里的 `pet-action-review-alert-once` 终帧：

```css
100% {
  transform: translateY(0) scale(1);
  rotate: -1deg;
}
```

这样一次性动作结束时，就先落到和 `pet-sway` 起点一致的左倾中性姿态。

交接后的视觉语义变成：

- once 动画结束；
- 姿态已经落在 `pet-sway` 的起点上；
- 基础呼吸 / 轻摆继续接管；
- 用户看到的是连续运动，而不是“跳一下再开始动”。

## 为什么这次不该去改 runtime

这次如果继续从 runtime 下手，很容易走偏：

- 加过渡状态；
- 延迟清 applied action；
- 给 `feedback-phone-call` 再补一个 loop action；
- 或者在 renderer 里做额外一次过渡 render。

这些都可能能“遮住问题”，但它们没有解释清楚：

> 为什么明明素材没换、模式没变，画面还是会跳？

答案就是：**关键帧交接没对齐。**

这类问题如果 runtime 已经没问题，越往逻辑层补，越容易把一个样式边界问题复杂化。

## 这次排查里最重要的经验

### 1. 动画切换问题要先区分“状态跳变”还是“姿态跳变”

如果用户描述的是：

- “会卡一下”
- “会瞬间偏一下”
- “像关键帧没对准”

那第一优先级应该是查：

- 前一个 keyframe 的 `100%`
- 后一个 keyframe / 基础动画的 `0%`

而不是先怀疑调度器或 orchestrator。

### 2. 一次性动作终帧必须和持续动作起点对齐

只要存在这种 handoff：

- `once` 动作结束
- `loop` 或基础长期动画接管

就要明确验证：

1. 位置是否一致；
2. 缩放是否一致；
3. 旋转是否一致；
4. 裁切 / clip-path 是否一致；
5. 透明度 / filter 是否一致。

只对齐其中一个维度通常不够。

### 3. “看起来像左偏一下” 往往就是 rotate 起点不一致

这次最有迷惑性的地方是：

- 用户感知的是“图片向左偏”；
- 但实际上并没有换图片，也没有改 `src`；
- 真正变化的是 `rotate: -1deg` 在 handoff 瞬间重新生效。

所以以后看到“左偏一下 / 右偏一下”这种描述，除了平移，还要立刻检查：

- `rotate`
- `transform-origin`
- `clip-path`

## 推荐的后续维护原则

1. **一次性动作和持续动作之间必须有明确的姿态对齐点。**
2. **能在 keyframe 终帧修的，不要优先去改 runtime。**
3. **如果 runtime 已经只是在清 applied action，就优先把问题当成样式交接问题看。**
4. **以后新增 live 动作时，应该补一条“终帧是否回到中性姿态”的样式回归测试。**

## 涉及的关键文件

- `src/styles.css`
- `src/styles.test.ts`
- `src/pet-runtime.ts`
- `src/pet-runtime.test.ts`

## 验证方式

本次修复后使用以下命令验证：

```bash
npx vitest run src/styles.test.ts src/pet-runtime.test.ts src/pet-runtime.boundary.test.ts src/pet-runtime-renderer.test.ts
npm run build
```

验证结果：

- 相关测试通过（70/70）
- `npm run build` 通过

## 一句话总结

**这次不是“动作切换逻辑错了”，而是 `alert-once` 的终帧没有对齐 `pet-sway` 的起始姿态；关键帧交接要收顺，最重要的是让前一段动画的终帧和下一段动画的起点说同一种视觉语言。**
