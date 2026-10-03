# Action Editor Once Preview Lifecycle

> 状态：done  
> 最后更新：2026-10-03
> 适用范围：独立控制台 / 动作编辑动作组卡片 preview

## 背景

动作编辑的动作组卡片 preview 默认应对齐 runtime truth：用户在卡片里看到的动作模板、素材和播放语义，应尽量反映真实桌宠运行时会消费的事实。

但 canonical `once` 动作有一个 authoring 可感知性问题：如果动作只在卡片挂载时播放一次，用户后续滚动到该卡片时往往只能看到动作已经结束后的待机 / 中性状态，难以判断当前动作模板实际是什么效果。

因此，`action editor action-card perceptibility preview` 是一个受控 UX 例外：它允许动作编辑卡片 preview 重复展示 canonical `once` 动作，但不能改写动作组事实，也不能把 once 动作本身变成 CSS infinite loop。

## 设计结论

动作编辑 once preview 的正确模型是 **preview-only applied action lifecycle**：

1. 初始进入 action phase。
2. DOM 保留 canonical once 语义：`data-pet-playback-mode="once"`。
3. once 动作按 motion preset 的原始 once duration 播放。
4. 动作完成后，preview 清掉 applied action 相关数据并回到基础 / 待机态。
5. 待机态 hold 到约 4s 总周期结束。
6. 再重新挂回同一个 once action，触发下一轮展示。

这个循环模拟的是 runtime applied action 的生命周期，而不是改变动作模板的 canonical playback type。

## 必须保持的事实边界

- 动作卡片上的播放类型仍显示 `单次播放`。
- action editor model、动作组 contract、持久化选择和 runtime-consumable fact 仍保持 `once`。
- preview action phase 应输出 `data-pet-playback-mode="once"`，而不是把 once 转成 `loop`。
- action phase 的时长来自 `src/runtime/pet-motion-contract.ts` 中的 once duration / preset requirement，不应为了拉长间隔而整体放慢动作。
- idle hold 是 preview-only 节奏，不属于 scheduler、orchestrator 或真实 runtime state。

## 为什么不用 CSS infinite cadence

之前尝试过用 CSS 把 once 动作包成 4s infinite cadence，例如 `pet-action-editor-preview-*-once-cadence`。这个方向被废弃，原因是它改变了问题的语义：

- 它让 once 动作本身变成一个无限动画，而不是模拟“播放一次 -> 清 applied action -> 回到基础态”的生命周期。
- 它绕过 runtime handoff 规则，容易出现连续播两次、泛白、角色位置跳变等现象。
- 它会把 idle hold 和动作 keyframe 混在同一段 CSS animation 中，后续新增 preset 时很容易再次产生 selector / layer 竞争。
- 它无法真实验证 DOM 上的 applied action 数据是否在 once 完成后被清掉。

因此，动作编辑 once preview 不应再引入 `data-action-editor-preview-loop-cadence="perceptible-once"` 或 `pet-action-editor-preview-*-once-cadence` keyframes。

## 当前代码落点

- `src/console/app.ts`
  - 渲染 runtime preview DOM。
  - 给 once preview 保留 preview-only 的 `data-action-editor-preview-action-id` / `data-action-editor-preview-effect-presets`，用于后续重新挂回 action phase。
  - 在控制台挂载和局部重绘后 armed preview lifecycle timer。
  - action phase 结束时清掉 `data-pet-applied-action-id`、`data-pet-playback-mode`、`data-pet-effect-presets`，并把 preview stage 标记回 idle。
- `src/runtime/pet-motion-contract.ts`
  - 持有 motion preset once duration 与 required duration 计算。
  - preview lifecycle 只消费这些 duration，不重新定义 CSS duration。
- `src/styles/action-editor.css`
  - 只负责 canonical once / loop motion layer 的视觉表现。
  - 不拥有 action editor once preview cadence keyframes。
- `src/runtime/action-preview-session.ts`（2026-10-03 记录）
  - 共享隔离预览 session：playground 工作流预览、蓝图试演与 `动作模板` 展览页共用；它运行真实隔离 runtime，once 完成由 runtime motion lifecycle 与动作组 hold 决定，不复用本文的 4s perceptibility cadence，也不在 UI 层自建计时器。
  - loop 维持走 runtime presence lease（`presenceLeaseId` + 心跳续租 + 显式 `stop-action-group`），受控例外登记见 [pet-action-group-contract.done.md](./pet-action-group-contract.done.md)。

## 回归护栏

- `src/console/action-editor-preview.test.ts`
  - once preview 初始为 action phase，且 `data-pet-playback-mode="once"`。
  - once duration 结束后，preview 进入 idle phase，并清掉 applied action / playback / effect dataset。
  - 约 4s 总周期结束后，preview 重新进入 action phase。
- `src/styles.test.ts`
  - 反向约束 action editor once preview 不再出现 CSS infinite cadence selector 或 `pet-action-editor-preview-*-once-cadence` keyframes。
- `src/runtime/action-preview-session.test.ts` / `src/console/action-templates-page.test.ts`（2026-10-03）
  - 覆盖共享 session 的 once 按原速完成并回落、loop 仅显式停止、页面隐藏 / 销毁停止并清理，以及预览 override 不污染宿主 projection；这两处预览不引入 cadence keyframes。

## 与 runtime handoff 的关系

真实 runtime 的 once completion 仍由 runtime lifecycle 负责。action editor preview 的 timer 只服务控制台 authoring 可感知性，不应被复用为 runtime completion 机制。

两者共享的原则是：once 动作完成后，应让基础持续动效重新接管；视觉连续性由 once keyframe 终帧和基础动画起点对齐来保证，而不是通过冻结终帧或额外 runtime 状态来弥补。

若后续再次调整 action editor preview 节奏，应优先调整 preview lifecycle 的 idle hold，而不是改 CSS animation duration 或新增 infinite keyframes。
