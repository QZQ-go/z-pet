# Pet Action Handoff Stability

> 状态：done
> 维护人：qzq
> 最后更新：2026-06-24
> 更新触发：motion keyframes 从聚合入口 `src/styles.css` 拆到 `src/styles/motion-keyframes.css` 后同步代码落点

## 职责

这份文档定义 `z-pet` 中桌宠动作交接稳定性的长期方案。

它专门回答：当桌宠从一个动作组、一次性 applied action 或临时态回到基础状态时，系统如何避免“抽帧 / 跳帧 / 瞬间偏移”这类视觉断点。

本文不新增产品行为，也不扩大当前 runtime 能力。它只把已经出现过的两类抽帧问题沉淀成可执行的架构原则、分层边界和后续测试方向。

## 背景与问题分类

当前已经出现过两类不同的动作抽帧：

### 1. 关键帧交接抽帧

记录在 `docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md`。

表现是：一次性动作结束、基础持续动画接管的瞬间，画面立刻偏一下。

根因是：前一个 `once` keyframe 的 `100%` 终帧没有对齐后续基础动画或 loop 动画的接管姿态。当前 motion layer contract 下，基础 `.pet-image` 持续拥有 `pet-sway`；因此 `alert-once` 这类外层 sublayer 必须在终帧收回到自身中性旋转 `rotate: 0deg`，不能复制基础 `pet-sway` 的 `rotate: -1deg`。

这类问题属于 motion keyframe 边界问题，不应优先通过 runtime 状态机、延迟清理或额外过渡状态遮盖。

### 2. 进入目标状态后延迟抽帧

本次 `rest-tiptoe` / `rest-looking` 回到 `idle` 后约 1s 出现抽帧，表现不是动作边界立刻抖，而是已经进入 `idle` 后，在翻牌完成或后续渲染时机附近再跳一下。

根因是：runtime renderer 在翻牌开始时已经把目标 face 的 idle 图片写入，翻牌完成回调又对已经显示的同一张图片重复写入相同 `src`。这会让浏览器重新触发图片或动画相关管线，表现为延迟抽帧。

这类问题属于渲染写入幂等性问题，不应通过修改 scheduler / orchestrator 的行为时序解决。

## 总原则

动作交接稳定性必须由两条边界共同守住：

1. **视觉姿态连续**：前一个动作的结束姿态必须和后一个动作的起始姿态一致。
2. **渲染写入幂等**：如果 runtime renderer 的目标视觉事实没有变化，就不应重复写 DOM、图片 `src` 或 motion dataset。

换句话说：

- 如果视觉语义在变，必须保证 keyframe / motion layer handoff 对齐；
- 如果视觉语义没变，renderer 必须避免制造新的浏览器级重载或动画重启。

## 分层方案

### Layer 1: Renderer Idempotence Guard

`src/runtime/pet-runtime-renderer.ts` 是运行时视觉落地层，负责舞台 class、face 可见性、图片 `src`、applied action dataset 与翻牌状态。

长期规则：

- 相同图片 `src` 不重复写入 `HTMLImageElement.src`。
- 相同 dataset 值不应重复触发语义变化；后续如果发现 dataset 重写也会造成动画重启，应把 dataset 写入统一收敛到幂等 helper。
- 翻牌开始负责预载目标 face；翻牌完成只负责收尾与必要同步，不应无条件重写已落地的相同视觉事实。
- renderer 不应通过延迟、双写或强制 reflow 来掩盖 handoff 问题。

这层防的是“目标状态已经正确，但 DOM 重复写入导致浏览器重启资源 / 动画”的问题。

### Layer 2: Motion Handoff Invariant

`src/styles/motion-keyframes.css` 和 motion preset keyframes 负责最终视觉姿态；`src/styles.css` 只是样式聚合入口。`src/runtime/pet-action-template-builtin.ts` 中的 V1 action definition 只引用 `effectPresets`；`src/runtime/pet-motion-contract.ts` 才是 motion preset、handoff metadata、once duration、runtime-once safety 和 canonical layer 的共享事实源。`pet-action-template-catalog.ts` 仅保留 registry 派生的兼容 review 投影。真正视觉连续性由 motion contract、motion layer 和 keyframe 共同保证。

长期规则：

- 所有 runtime 注册的 `once` action 必须拥有可解释的结束姿态。
- `once` action 的 `100%` 终帧必须对齐后续接管动画的起始姿态。
- 会在 once completion 时被清掉的 sublayer 不应使用 `steps(1, end)` 这类终点硬跳来释放位置；例如 `freeze-then-release` 必须在 completion 之前先回到中性姿态并短暂保持，避免清理 applied action 时出现“从上方掉回原点”的瞬移。
- 基础 `.pet-image` 已经持续拥有 `pet-breathe` / `pet-sway`；会被清掉的 once sublayer 终帧必须回到自身中性值，不能复制基础层当前旋转或缩放，否则清理 sublayer 时会移除一份重复姿态并产生抽帧。
- 对齐维度至少包括：`transform`、`rotate`、`clip-path`、`filter`、`opacity`。
- 如果某个 `once` action 结束后清掉 applied action 并回到基础持续动效，优先检查 keyframes，而不是先改 runtime。
- 如果某个 motion preset 使用同一 canonical layer 中的多个 sublayer，必须确保 sublayer 之间不会竞争同一个 `animation` 或同一份 transform 责任。

这层防的是“动作确实结束了，但下一段动画接管时姿态语言不一致”的问题。

### Layer 3: Runtime / Scheduler / Orchestrator Boundary

动作抽帧排查时，不应默认从调度器或编排器下手。

长期规则：

- `scheduler` 只负责触发时机、持续时间、取消与回退请求。
- `orchestrator` 只负责语义态、动作组选择、过渡计划与回退目标。
- `runtime` 负责把语义结果交给 renderer，并在一次性 applied action 完成后清掉它。
- `pet-motion-lifecycle` 负责 once action completion timer、stale completion token 和 live playback mode 投影。
- `renderer` 负责 DOM 和图片同步，但必须保持幂等，不拥有 once action lifecycle。
- `src/styles/motion-keyframes.css` / motion layer 负责视觉姿态连续。

只有当 mode、visual slot、applied action 或 return target 本身错误时，才应回到 scheduler / orchestrator 排查。若语义状态正确而画面跳动，优先按 renderer idempotence 和 keyframe handoff 排查。

## 推荐技术护栏

当前阶段不扩大边界，优先落地轻量护栏。

### 必须保留的短期护栏

1. `pet-runtime-renderer` 回归测试：返回 `idle` 的 flip 完成后，不应再次写入已落地 face 的相同 `src`。
2. `styles.test.ts` 回归测试：关键 `once` keyframe 的 `100%` 必须回到当前 motion layer ownership 下的接管姿态，例如 `alert-once` 的外层终帧 `rotate: 0deg`，不能叠加基础 `pet-sway` 的旋转。
3. runtime 测试：一次性 applied action 完成后应清理 dataset，并保持当前 mode / visual slot 语义正确。

### 后续可增强但暂不强制的护栏

1. 把 renderer 中 dataset / class 写入也收敛到幂等 helper。
2. 继续扩展 `src/runtime/pet-motion-contract.ts` 的 handoff metadata，例如新增 pose id、handoff target 或 property ownership。
3. 让测试从 shared motion contract 和 action definition 自动枚举 runtime 注册的 `once` action，校验它们的终帧是否满足 handoff contract。

这些增强项应在动作模板数量继续增加、CSS 文本校验开始变脆时再推进。当前不应为了防一个已知问题，立刻引入完整 motion schema 或新状态机。

## 新增动作时的检查流程

新增或修改 runtime action 时，按下面顺序检查：

1. 确认 action definition 的 `baseSlot`、`effectPresets`、`durationMs`、`playbackType` 是否正确。
2. 若 `playbackType = once`，确认 `100%` 终帧是否与后续基础动画起点对齐。
3. 若 action 会回到 `idle` 或清掉 applied action，确认 renderer 不会在回切完成时重复写入同一图片。
4. 若新增 motion preset，确认它落在 `src/runtime/pet-motion-contract.ts` / `pet-action-motion-semantics.done.md` 定义的 canonical motion layer 上。
5. 若多个 preset 同属 `frame`，必须使用 sublayer 或独立属性槽位，不能在同一个 selector 上互相覆盖 `animation`。
6. 补充对应回归测试后再认为该动作可进入 runtime 注册表。

## 排查顺序

当再次出现“抽帧 / 跳帧 / 瞬间偏移”时，按以下顺序定位：

1. **先确认语义状态是否正确**：mode、visual slot、applied action、face visibility 是否符合预期。
2. **如果语义错误**：查 `scheduler`、`orchestrator`、`runtime`。
3. **如果语义正确但边界立刻跳**：查 keyframe `100%` 与后续动画 `0%` 是否一致。
4. **如果语义正确但延迟跳**：查 renderer 是否存在重复 `src` / dataset / class 写入，或是否有完成回调重放了相同视觉事实。
5. **如果只在 preview 出现**：查 preview 是否偏离 runtime-aligned preview invariant。

## 与其他文档的关系

- `docs/architecture/runtime/pet-runtime.done.md` 定义 runtime、motion layer 与 applied action handoff invariant；本文把抽帧防复发方案独立展开。
- `docs/architecture/runtime/pet-action-motion-semantics.done.md` 定义 motion preset token、canonical motion layer 与命名边界；本文消费这些 layer 规则来定义 handoff 稳定性。
- `docs/architecture/runtime/pet-action-group-contract.done.md` 定义动作组 contract 与字段 ownership；本文不改变动作组字段，只约束动作组执行时的视觉交接。
- `docs/learning/2026-04-21-pet-action-handoff-keyframe-lessons.md` 保留旧问题复盘；本文把其中的经验提升为长期方案。

## 维护检查点

更新本文档时，至少核对：

- `src/runtime/pet-runtime-renderer.ts` 是否仍负责 face、图片和 applied action dataset 同步。
- `src/runtime/pet-motion-lifecycle.ts` 是否仍负责 once action completion timer 与 live playback mode 投影。
- `src/styles/motion-keyframes.css` 是否仍是 runtime motion keyframes 的主要执行位置，且 `src/styles.css` 是否仍正确导入它。
- `src/runtime/pet-motion-contract.ts` 是否仍持有 preset semantics、handoff metadata、once duration 和 runtime-once safety rule。
- `src/runtime/pet-action-template-builtin.ts` 是否仍是 builtin V1 action 的唯一手写来源，且 `pet-action-template-catalog.ts` 只作为 registry 派生的兼容投影。
- `src/styles.test.ts`、`src/runtime/pet-motion-lifecycle.test.ts`、`src/runtime/pet-runtime-renderer.test.ts`、`src/runtime/pet-runtime.test.ts` 是否仍覆盖关键 handoff 行为。
- 是否出现新的 motion layer、runtime action 或 preview 例外，需要同步更新本文。

## Summary

桌宠动作抽帧不应只靠人工观察修一次算一次。当前长期方案是：用 renderer 幂等性防止“进入目标状态后延迟抽帧”，用 motion handoff invariant 防止“动作边界立刻抽帧”，并通过轻量回归测试把这两类问题变成新增动作时必须守住的技术护栏。
