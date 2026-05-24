# 电话反馈“嘿！”动作交接抽帧复盘

> 当前事实来源：`docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md`、`docs/issue/closed/2026-04-24-pet-action-handoff-motion-layer-reset.md`
> 当前对应代码路径：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`
> 提示：本文是历史复盘，正文中的旧路径只作为排查线索；进入实现前以当前事实来源和当前代码路径为准。

## 背景

这次问题出现在电话反馈动作组的默认动作模板 `double-take / 嘿！` 上。

用户打开右键菜单后，桌宠进入 `feedback-phone-call` 姿态，并播放一次性动作：

- `double-take`
- `effectPresets: ['alert-pop', 'freeze-then-release']`
- `playbackType: 'once'`

一次性动作结束后，如果右键菜单仍打开，runtime 会保持 `feedback-phone-call` 语义态，只清掉 applied action，让基础持续动效继续接管。

最初的观感问题是：

1. 动作结束时角色会从上方突然掉回下面；
2. 改掉硬掉落后，仍然能看到一个明显“帧没对上”的抽帧。

## 最终结论

这次不是 runtime 状态机问题，而是两类 motion handoff 问题叠在了一起：

1. `freeze-then-release` 使用 `steps(1, end)`，导致 once 结束附近存在硬切释放，视觉上像从上方突然掉回原点。
2. `alert-pop` 终帧如果复制基础 `pet-sway` 的 `rotate: -1deg`，会和基础 `.pet-image` 自己的持续旋转叠加；清掉 applied action 时，外层重复旋转被移除，就会出现剩余的对帧抽动。

真正稳定的修法是遵守当前 motion layer ownership：

- 基础 `.pet-image` 持续拥有 `pet-breathe` / `pet-sway`；
- once sublayer 只拥有自己的临时动作贡献；
- once sublayer 在 completion 前必须回到自己的中性值；
- 不能为了“看起来对齐基础动画”而把基础层的旋转复制到外层 sublayer 终帧。

## 这次怎么修

### 1. 去掉 `freeze-then-release` 的硬步进

`pet-action-review-freeze-once` 和 `pet-action-review-freeze-loop` 不再使用 `steps(1, end)`。

once 动画改为平滑曲线，并在 `82%` 时提前回到中性姿态：

```css
82%,
100% {
  transform: translateY(0);
  filter: saturate(1);
}
```

这样 runtime 在 `durationMs = 1200` 到点清掉 applied action 时，`freeze` sublayer 已经稳定停在中性姿态一小段时间，不会在 cleanup 瞬间释放位移。

### 2. `alert-pop` 外层终帧回到自身中性旋转

早期 learning 记录过“把 `alert-once` 终帧设成 `rotate: -1deg`，对齐 `pet-sway` 起点”的修法。

但当前代码已经引入 motion layer stack 后，这个做法会变成旧坑：外层 sublayer 和基础 `.pet-image` 同时持有旋转。

当前正确终帧是：

```css
100% {
  transform: translateY(0) scale(1);
  rotate: 0deg;
}
```

`rotate: 0deg` 表示 `alert-pop` 自己的临时旋转贡献已经归零。基础 `pet-sway` 仍然由 `.pet-image` 持续执行，不需要也不应该被复制到外层。

## 为什么旧 learning 会误导这次修复

`docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md` 里的经验本身没有错，它解决的是“前一段动画终帧没有对齐后一段动画起点”的问题。

但那条经验形成时，还没有当前这套明确的 motion layer ownership。

引入 motion layer stack 后，判断方式要升级为：

- 如果基础动画和 action 动画在同一层负责同一属性，才需要直接对齐同一个属性值；
- 如果基础动画由 `.pet-image` 持续拥有，而 action 动画在外层 sublayer，只能让 action sublayer 回到自身中性值；
- 外层 sublayer 不能复制基础层当前姿态，否则 cleanup 会移除重复贡献并抽帧。

所以这次排查顺序应该同时读取：

1. `docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md`
2. `docs/issue/closed/2026-04-24-pet-action-handoff-motion-layer-reset.md`
3. `docs/architecture/runtime/pet-action-handoff-stability.done.md`

其中长期事实以后两者为准。

## 回归护栏

这次补强了 `src/styles.test.ts`：

- `freeze-once` 不能再用 `steps(1, end)`；
- `freeze-once` 必须在 `82%, 100%` 保持中性；
- `alert-once` 终帧必须是外层中性 `rotate: 0deg`；
- `alert-once` 终帧不能再写 `rotate: -1deg`。

这样以后如果有人重新把“对齐 `pet-sway` 起点”理解成外层复制基础旋转，测试会直接失败。

## 涉及文件

- `src/styles.css`
- `src/styles.test.ts`
- `docs/architecture/runtime/pet-action-handoff-stability.done.md`
- `docs/architecture/runtime/pet-runtime.done.md`
- `docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md`

## 验证

修复后验证：

```bash
npx vitest run src/styles.test.ts src/runtime/pet-runtime.test.ts src/runtime/pet-runtime.boundary.test.ts
npm run build
```

结果：

- 相关测试通过
- 生产构建通过

## 一句话总结

当前 motion layer 架构下，handoff 不是简单把 once 终帧复制成基础动画当前帧，而是让每一层只释放自己的临时贡献；基础 `.pet-image` 继续呼吸和摇摆，外层 once sublayer 必须干净回到自身中性值。
