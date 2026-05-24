# Pet Action Handoff Motion Layer Reset Issue

> 历史路径提示：本文记录 2026-04-24 的已归档问题；当前 motion handoff 事实以 `docs/architecture/runtime/pet-action-handoff-stability.done.md`、`docs/architecture/runtime/pet-action-motion-semantics.done.md` 与 `docs/architecture/runtime/pet-runtime.done.md` 为准。
> 当前对应代码路径：`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-runtime-renderer.ts`、`src/runtime/pet-motion-lifecycle.ts`、`src/styles/motion-keyframes.css`、`src/styles.test.ts`

> 状态：resolved
> 记录日期：2026-04-24
> 关联架构：`docs/architecture/runtime/pet-action-handoff-stability.done.md`
> 关联代码：`src/styles.css`、`src/styles.test.ts`、`src/pet-runtime-renderer.ts`、`src/pet-runtime-renderer.test.ts`

## 背景

本次在排查桌宠动作交接抽帧时，先后发现了三类相关但不同层级的问题：

1. renderer 重复或延迟写入相同视觉事实，会造成进入目标状态后的延迟抖动。
2. applied action 清理时，如果基础图片层参与了临时 compositing hint，可能出现“略模糊 → 清晰”的视觉切换。
3. once action 的外层 motion sublayer 如果在终帧持有与基础动画重复的旋转，会在清理 applied action 时出现“先左偏，随后突然回正”的抽帧。

当前修复已按轻量护栏处理这些已知表现，但这份 issue 记录的是：后续仍需要系统化处理 motion layer 的 end-pose contract，避免新增动作时复发。

## 已观察到的现象

### 踮脚动作组 / 跳一跳

`rest-tiptoe` 默认动作 `stretch-pop` 使用：

- `effectPresets: ['overshoot-bounce', 'scale-pulse']`
- `durationMs: 1600`
- `playbackType: 'once'`

用户观察到：

- `跳一跳` 播放完成后，动作衔接初看正常；
- 桌宠进入基础摆动并向左偏；
- 随后突然回正，发生明显抽帧；
- 早期还伴随“略模糊 → 清晰”的视觉变化。

根因拆解：

- 模糊变化来自 `.pet-image` 曾被包含在 `.pet-stage[data-pet-effect-presets] ... { will-change: ... }` 中；applied action 清理后该 compositing hint 被撤掉。
- 回正抽帧来自外层 `pet-action-review-overshoot-once` 终帧持有 `rotate: -1deg`，而底层 `.pet-image` 的 `pet-sway` 本身也在负责左右摆。两者叠加后，清理外层 applied action 时会移除额外旋转，造成突然回正。

### 看手机动作组 / 爪爪轻点

`rest-phone` 默认动作 `paw-tap` 使用：

- `effectPresets: ['overshoot-bounce', 'micro-tilt']`
- `durationMs: 1000`
- `playbackType: 'once'`

用户观察到：

- 也能看到轻微“模糊 → 清晰”；
- 但抽帧不明显。

推测原因：

- 它同样经过 applied action compositing hint 的开关，因此会有类似清晰度变化。
- 但相比 `stretch-pop`，`paw-tap` 没有 `scale-pulse`，且 runtime duration 与 CSS once 动画时长更接近，所以抽帧不如踮脚明显。

## 当前已做的局部修复

当前分支已经采用轻量方式缓解已知问题：

1. renderer 写入幂等化：相同图片、dataset、class、face visibility 不重复写。
2. once action 重复 render 不再重启完成计时器。
3. 回到 `idle` 的 flip 在开始阶段同步两面 idle 图片，避免 completion 阶段再延迟写入。
4. `.pet-image` 不再跟随 applied action 开关获得/失去 `will-change`。
5. `pet-action-review-tilt-once`、`pet-action-review-overshoot-once`、`pet-action-review-alert-once` 的终帧不再在外层叠加会与基础动画竞争的旋转。
6. `styles.test.ts` 已从 runtime 注册的 once action 自动收集 preset，并要求对应 preset 有 end-pose contract。

这些修复能覆盖当前发现的用户可见问题，但还不是完整的 motion schema。

## 已系统化的防护

本轮后续修复把 motion handoff 从“人工维护 CSS 正则”提升为轻量 preset contract：

1. runtime `once` action 使用到的 preset 必须在 `PET_ACTION_EFFECT_PRESET_SEMANTICS` 中声明 handoff metadata。
2. metadata 明确 `endPose`、`handoffTarget` 与该 preset 临时拥有的 `ownsProperties`。
3. `styles.test.ts` 会从 runtime 注册的 `once` action 自动枚举 preset，并校验：
   - CSS once keyframe 存在；
   - CSS once 动画时长不超过 action `durationMs`；
   - `100%` 终帧把声明拥有的属性收回 neutral；
   - runtime `once` action 不使用会覆盖 `.pet-image` base animation ownership 的 image-layer preset。

这意味着未来新增 runtime `once` action 时，如果忘记声明 handoff metadata，或终帧再次持有会与基础层竞争的属性，测试会直接失败。

## 为什么还需要后续系统化修复

当前 handoff contract 仍主要依赖 CSS 文本测试和人工判断。随着动作模板继续增加，下面几类风险会扩大：

- 某个新 once preset 在外层 sublayer 终帧写入了会与基础动画叠加的 `rotate`、`scale` 或 `transform`。
- action definition 的 `durationMs` 明显长于 CSS once 动画时长，导致终帧被 `fill-mode: both` hold 很久；如果终帧不是严格中性，cleanup 时会变成明显抽帧。
- 同一个 preset 在不同 base slot 上可能需要不同 handoff target；纯 CSS 正则很难表达这一点。
- preview、runtime、action editor authoring 对“动作结束姿态”的理解可能再次漂移。

## 后续建议

后续如果动作模板继续增加，建议把当前轻量合同升级为显式 motion end-pose metadata，但不要在没有需求压力时一次性引入完整 schema。

建议优先级：

1. 在 action / preset 层引入轻量 metadata，例如：
   - `endPose`
   - `handoffTarget`
   - `ownsProperties`
2. 让 runtime 注册的 once action 自动校验：
   - CSS once 动画是否存在；
   - CSS 动画时长是否小于或等于 `durationMs`；
   - end pose 是否不会和基础动画重复拥有同一视觉属性。
3. 明确 motion layer ownership：
   - 基础 `.pet-image` 拥有长期 `pet-breathe` / `pet-sway`；
   - action sublayer 只拥有临时位移、缩放、遮罩、滤镜或局部姿态；
   - action sublayer 的终帧应回到自身中性值，而不是复制基础动画的当前值。
4. 如果 action editor authoring 后续允许用户新增动作模板，必须在保存前校验 handoff contract。

## 排查提示

如果以后再次出现“抽帧 / 跳帧 / 突然回正”，优先检查：

1. 当前 mode、visual slot、applied action 是否语义正确。
2. 是否有相同视觉事实被 renderer 重复写入。
3. 是否有 applied action 清理时撤掉的 `data-pet-effect-presets` 影响到 `.pet-image` 或长期基础动画层。
4. once keyframe 的 `100%` 是否把外层 sublayer 收回中性，而不是复制基础动画的姿态。
5. CSS once 动画时长和 action definition `durationMs` 是否存在较长 hold window。

## 当前结论

本次问题不应继续通过延迟清理、强制 reflow 或改 scheduler/orchestrator 来遮盖。当前长期方向已经落成第一层系统化防护：motion layer ownership 和 end-pose handoff contract 被显式写入 preset metadata，并由 runtime once action 自动测试守住。后续若 action editor authoring 允许用户新增动作模板，再把同一合同接入保存前校验。
