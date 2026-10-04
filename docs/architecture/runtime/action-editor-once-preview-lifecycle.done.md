# Action Editor Once Preview Lifecycle

> 状态：done  
> 最后更新：2026-10-04
> 适用范围：独立控制台 / 动作编辑动作组卡片 preview

## 背景

动作编辑的动作组卡片 preview 默认应对齐 runtime truth：用户在卡片里看到的动作模板、素材和播放语义，应尽量反映真实桌宠运行时会消费的事实。

但实际播放为 `once` 的动作有一个 authoring 可感知性问题：如果动作只在卡片挂载时播放一次，用户后续滚动到该卡片时往往只能看到动作已经结束后的待机 / 中性状态，难以判断当前动作模板实际是什么效果。

因此，`action editor action-card perceptibility preview` 是一个受控 UX 例外：它允许动作编辑卡片 preview 重复展示实际播放为 `once` 的动作，但不能改写动作组事实，也不能把 once 动作本身变成 CSS infinite loop。模板声明为 once、目标槽位实际投影为 loop 时，卡片按 live loop 展示，不进入本文的重复生命周期。

## 设计结论

动作编辑 once preview 的正确模型是 **preview-only applied action lifecycle**：

1. 初始进入 action phase。
2. DOM 保留实际 once 语义：`data-pet-playback-mode="once"`。
3. once 动作按目标组的实际节奏策略播放：preset 保持原速，uniform 使用作者周期。
4. 动作完成后，preview 清掉 applied action 相关数据并回到基础 / 待机态。
5. 待机态 hold 到约 4s 总周期结束；长动作完成后仍至少停留 500ms。
6. 再重新挂回同一个 once action，触发下一轮展示。

这个循环模拟的是 runtime applied action 的生命周期，不改变模板声明或目标组的播放事实。

## 必须保持的事实边界

- 实际播放为 once 时，动作卡片上的播放类型仍显示 `单次播放`。
- action editor model、动作组 contract、持久化选择和 runtime-consumable fact 保持原值；模板声明和 live projection 的差异仍由 runtime 槽位规则决定。
- preview action phase 应输出 `data-pet-playback-mode="once"`，而不是把 once 转成 `loop`。
- action phase 的时长来自 action editor model 的 `previewAppliedActionMotionDurationMs`，与 runtime lifecycle resolver 相同；缺少该投影的旧 helper 才回退到 preset requirement，不为了拉长间隔而整体放慢动作。
- `previewAppliedActionMotionCycleMs` 在 uniform 模板中传入 `data-pet-motion-cycle-ms` 与 `--pet-action-motion-cycle`；preset 模板不设置统一周期。重播恢复周期字段，回到 idle 时清掉。
- 卡片初次渲染与局部刷新继承宿主平台 / 功耗 profile，使用 runtime 的同一 preset 过滤规则。
- idle hold 是 preview-only 节奏，不属于 scheduler、orchestrator 或真实 runtime state。

## 为什么不用 CSS infinite cadence

之前尝试过用 CSS 把 once 动作包成 4s infinite cadence，例如 `pet-action-editor-preview-*-once-cadence`。这个方向被废弃，原因是它改变了问题的语义：

- 它让 once 动作本身变成一个无限动画，而不是模拟“播放一次 -> 清 applied action -> 回到基础态”的生命周期。
- 它绕过 runtime handoff 规则，容易出现连续播两次、泛白、角色位置跳变等现象。
- 它会把 idle hold 和动作 keyframe 混在同一段 CSS animation 中，后续新增 preset 时很容易再次产生 selector / layer 竞争。
- 它无法真实验证 DOM 上的 applied action 数据是否在 once 完成后被清掉。

因此，动作编辑 once preview 不应再引入 `data-action-editor-preview-loop-cadence="perceptible-once"` 或 `pet-action-editor-preview-*-once-cadence` keyframes。

## 当前代码落点

- `src/console/panels.ts` / `src/console/action-editor-preview-lifecycle.ts`
  - 渲染 runtime preview DOM。
  - 给 once preview 保留 preview-only 的 `data-action-editor-preview-action-id` / `data-action-editor-preview-effect-presets`，用于后续重新挂回 action phase。
  - 在控制台挂载和局部重绘后 armed preview lifecycle timer。
  - action phase 结束时清掉 applied action、playback、effect 和统一周期数据，并把 preview stage 标记回 idle。
- `src/suite/pet-action-editor-model.ts`
  - 投影目标槽位实际 motion cycle 和 once completion 时长，供卡片与 runtime 对照。
- `src/runtime/pet-motion-contract.ts`
  - 持有 motion preset once duration 与 required duration 计算。
  - 旧 helper 的 preview lifecycle 回退消费这些 duration；正式卡片消费完整的 runtime timing 投影。
- `src/styles/action-editor.css`
  - 只负责 canonical once / loop motion layer 的视觉表现。
  - 不拥有 action editor once preview cadence keyframes。
- `src/runtime/action-preview-session.ts`（2026-10-03 记录）
  - 共享隔离预览 session：playground 工作流预览、蓝图试演与 `动作模板` 展览页共用；它运行真实隔离 runtime，once 完成由 runtime motion lifecycle 与动作组 hold 决定，不复用本文的 4s perceptibility cadence，也不在 UI 层自建计时器。
  - loop 维持走 runtime presence lease（`presenceLeaseId` + 心跳续租 + 显式 `stop-action-group`），受控例外登记见 [pet-action-group-contract.done.md](./pet-action-group-contract.done.md)。
  - 2026-10-04：共享 session 默认消费解析后目标组的 runtime live playback；模板页、蓝图与新增动作预览保持同一执行解释，head-pat canonical once 的 live loop 不再被强制改为 once。预览传入宿主性能 profile，页面偏好变化时销毁重建。idle fallback 没有 applied action，入口明确拒绝试演。
  - 模板节奏使用显式 `motion.timingPolicy`：preset 采用各层原速，uniform 使用作者周期；复制保留策略，省略字段的旧用户定义仍为 uniform，详见 [motion semantics](./pet-action-motion-semantics.done.md)。
  - 2026-10-04：蓝图试演的 loop 请求改为有界模式（`loopHold: 'group-duration'`）。它保留动作组的实际循环运动，但不建立 presence lease，由 runtime 临时态返回在动作组停留时长到期时落下线路回落；蓝图因此不再出现只能手动停止的循环节点。`动作模板` 展览页与新增动作预览继续使用租约通道做持续观察。

## 回归护栏

- `src/console/action-editor-preview.test.ts`
  - once preview 初始为 action phase，且 `data-pet-playback-mode="once"`。
  - once duration 结束后，preview 进入 idle phase，并清掉 applied action / playback / effect dataset。
  - 普通 once 约 4s 总周期结束后重新进入 action phase；6000ms 长动作先完成再停留 500ms。
  - uniform 自定义模板按作者周期完成、清理和恢复，低功耗 loop 过滤与 runtime 相同。
- `src/styles.test.ts`
  - 反向约束 action editor once preview 不再出现 CSS infinite cadence selector 或 `pet-action-editor-preview-*-once-cadence` keyframes。
- `src/runtime/action-preview-session.test.ts` / `src/console/action-templates-page.test.ts`（2026-10-03）
  - 覆盖共享 session 的 once 按原速完成并回落、loop 仅显式停止、页面隐藏 / 销毁停止并清理，以及预览 override 不污染宿主 projection；这两处预览不引入 cadence keyframes。

## 与 runtime handoff 的关系

真实 runtime 的 once completion 仍由 runtime lifecycle 负责。action editor preview 的 timer 只服务控制台 authoring 可感知性，不应被复用为 runtime completion 机制。

两者共享的原则是：once 动作完成后，应让基础持续动效重新接管；视觉连续性由 once keyframe 终帧和基础动画起点对齐来保证，而不是通过冻结终帧或额外 runtime 状态来弥补。

若后续再次调整 action editor preview 节奏，应优先调整 preview lifecycle 的 idle hold，而不是改 CSS animation duration 或新增 infinite keyframes。
