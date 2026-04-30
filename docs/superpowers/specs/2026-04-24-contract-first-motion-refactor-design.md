# Contract-First Motion Refactor Design

> 状态：draft  
> 日期：2026-04-24  
> 触发问题：`docs/issue/2026-04-24-pet-action-handoff-motion-layer-reset.md`  
> 上游文档：`docs/architecture/runtime/pet-action-handoff-stability.md`、`docs/architecture/runtime/pet-action-motion-semantics.md`、`docs/architecture/runtime/pet-runtime.md`  
> 关联历史方案：`docs/superpowers/specs/2026-04-24-pet-motion-handoff-contract-design.md`、`docs/superpowers/plans/2026-04-24-runtime-motion-layers-implementation.md`、`docs/superpowers/specs/2026-04-24-action-editor-runtime-faithful-preview-design.md`

## 目标

把桌宠 action motion 从“review model + CSS selector + renderer dataset + action editor projection 各自解释”收口成一条 contract-first 链路。

这次不是继续修某个 `once` keyframe，也不是继续给 `styles.test.ts` 增加 CSS 文本正则；目标是让 runtime、action editor preview、playground review、保存前校验和 CSS execution layer 都围绕同一份 motion contract 推导自己的职责。

最终要解决三类复发风险：

1. runtime `once` action 清理 applied action 时，临时 sublayer 仍持有非中性终帧，导致抽帧或突然回正；
2. runtime 与 action editor / playground preview 对同一个 `effectPreset` 的 layer ownership 理解漂移；
3. action editor authoring 后续允许创建或保存动作模板时，没有保存前 handoff contract 校验，只能靠测试或肉眼发现问题。

## 非目标

- 不重写 scheduler、orchestrator 或行为状态机。
- 不把 CSS keyframe 改成运行时动态生成。
- 不让 action editor 拥有重新定义 action catalog 或行为图的权力。
- 不改变现有动作的用户语义；视觉变化只应来自 layer contract 更准确地承载原有 preset。
- 不删除现有 handoff regression tests；它们应迁移到共享 contract 之上继续存在。

## 当前事实

当前相关事实源分散在几处：

- `src/pet-playground-action-review-model.ts` 持有 canonical action item、`effectPresets`、`playbackType`、`durationMs`，以及当前轻量 `handoff` metadata。
- `src/pet-applied-actions.ts` 把 canonical action 投影成 runtime applied action。
- `src/pet-runtime-renderer.ts` 把 applied action 写成 `data-pet-effect-presets` / `data-pet-playback-mode`，并承担 once action 完成计时。
- `src/styles.css` 负责真正执行 runtime 和 preview motion。
- `src/styles.test.ts` 自动枚举 runtime `once` action，并用 CSS 文本测试守住终帧中性和 duration contract。
- `src/pet-action-editor-model.ts`、`src/pet-preferences.ts`、`src/pet-console-app.ts` 共同构成 action editor authoring、保存与 preview 投影边界。

这套结构已经有第一层防护，但 contract 仍然没有成为独立领域模块；renderer 仍同时承担 DOM 应用与 once 生命周期计时；action editor 保存链路也还没有直接消费 motion handoff validation。

## 目标架构

推荐架构是新增共享 motion contract 层：

```text
canonical action catalog
  -> shared motion contract module
    -> runtime applied-action projection
    -> runtime motion lifecycle / completion scheduling
    -> CSS adapter tests
    -> action editor preview model
    -> action editor save-time validation
```

### 1. Shared motion contract module

新增或抽出一个专门模块，例如 `src/pet-motion-contract.ts`。

它负责承接目前散落在 review model 中的 motion contract 事实：

- `PetActionEffectPreset`
- canonical motion layer：`frame | tilt | scale | mask | image`
- playback type：`once | loop`
- handoff metadata：`endPose`、`handoffTarget`、`ownsProperties`
- runtime once safety rule：哪些 preset 可进入 runtime once action，哪些只能用于 loop / image-layer baseline
- preset-to-layer mapping

`src/pet-playground-action-review-model.ts` 继续持有 action item catalog，但不再让 motion layer / handoff rule 只是 review model 的附属字段。review model 应导入 motion contract，而不是反向成为所有 runtime / action editor 校验的唯一入口。

### 2. Runtime projection 与 lifecycle 分离

`src/pet-applied-actions.ts` 继续负责把 action item 投影成 runtime applied action，但它应通过 shared contract 验证：

- selected action 是否存在；
- `effectPresets` 是否都有 contract；
- runtime `once` action 是否允许这些 presets；
- `durationMs` 是否能覆盖 CSS once duration adapter 中声明的执行时长。

`src/pet-runtime-renderer.ts` 应收缩为幂等 DOM sink：

- 同步 stage class；
- 同步 face visibility；
- 同步 image `src`；
- 同步 `data-pet-effect-presets` / `data-pet-playback-mode`；
- 处理 flip 预热和完成收尾。

once action 完成计时不应长期留在 renderer 中。它更适合进入 runtime 内部的 motion lifecycle helper，例如 `src/pet-motion-lifecycle.ts`。这个 helper 只理解 applied action identity、playback mode、duration 和 stale completion token，不写 DOM。

### 3. Runtime motion layers 成为 contract 执行面

runtime stage 应使用稳定 motion layer stack：

```html
<div data-pet-motion-layer="frame">
  <div data-pet-motion-layer="tilt">
    <div data-pet-motion-layer="scale">
      <div data-pet-motion-layer="mask">
        <img class="pet-image" />
      </div>
    </div>
  </div>
</div>
```

CSS selector 不应再把多个 independent preset 长期挤到 `.pet-image` 或组合 selector 上竞争 `animation`。每个 preset 应按 shared contract 的 layer 落点选择目标：

| Layer | 典型 preset | Runtime 目标 |
| --- | --- | --- |
| `frame` | `translate-y-bob`、`overshoot-bounce`、`freeze-then-release`、`alert-pop` | `[data-pet-motion-layer="frame"]` |
| `tilt` | `micro-tilt` | `[data-pet-motion-layer="tilt"]` |
| `scale` | `scale-pulse` | `[data-pet-motion-layer="scale"]` |
| `mask` | `peek-hide-reveal` | `[data-pet-motion-layer="mask"]` |
| `image` | `soft-opacity-breath` | `.pet-image` |

这条规则让 `stretch-pop` 的 `overshoot-bounce + scale-pulse` 与 `paw-tap` 的 `overshoot-bounce + micro-tilt` 真正落到不同 sublayer，而不是靠 selector 特判维持差异。

### 4. Action Editor preview 与保存前校验接入同一 contract

action editor 当前稳定编辑的是动作组投影：素材、时长、动作模板。它不应拥有完整 action contract，但它必须在保存或预览时消费 runtime-consumable motion contract。

保存前校验应至少覆盖：

1. `selectedAppliedActionId` 指向已注册 action；
2. action 的 `effectPresets` 都存在 shared contract；
3. 如果 action 是 runtime `once`，所有 preset 都满足 handoff contract；
4. action editor editable duration 不应短于该 action 的 required once CSS duration；
5. 用户创建的 free-activity action group 不能绕过 runtime once safety rule。

action editor preview 应使用 runtime-compatible preview renderer，而不是继续复用 playground action review DOM 作为事实来源。playground 仍是动作评审表面；action editor 是 WYSIWYG authoring 表面。

## 数据流

### Runtime 执行流

```text
PetActionReviewCanonicalItem
  -> validateMotionContractForRuntimeAction()
  -> createAppliedPetAction()
  -> pet runtime current renderedAppliedAction
  -> motion lifecycle arms completion if playbackType === once
  -> renderer applies visual facts idempotently
  -> CSS executes selectors by data attrs + motion layer stack
```

### Action Editor 保存流

```text
action editor editable projection
  -> sanitize preferences shape
  -> validateActionEditorActionMotionSelection()
  -> persist preferences
  -> pet-app projects selectedAppliedActionIds / freeActivityActionGroups
  -> runtime consumes same action contract
```

### Preview 流

```text
action editor action group summary
  -> runtime-compatible preview renderer
  -> stage-like data attrs
  -> same preset-to-layer CSS contract
```

## 文件边界

### 新增或重构

- `src/pet-motion-contract.ts`
  - shared motion types、preset metadata、layer mapping、handoff rules、validation helpers。
- `src/pet-motion-lifecycle.ts`
  - once action completion scheduling、stale token guard、duration ownership；不接触 DOM。
- `src/pet-runtime-preview-renderer.ts` 或等价 helper
  - 为 action editor preview 输出 runtime-compatible motion layer markup。

### 修改

- `src/pet-playground-action-review-model.ts`
  - 保留 action catalog；从 motion contract 导入 preset 类型和 semantics。
- `src/pet-applied-actions.ts`
  - 投影 runtime action 前消费 shared validation。
- `src/pet-runtime.ts`
  - 持有 motion lifecycle helper；接收 completion 后清 applied action 并重渲染。
- `src/pet-runtime-renderer.ts`
  - 移除或收缩 once timer；保留幂等 DOM 应用。
- `src/pet-stage.ts`
  - 输出 runtime motion layer stack。
- `src/styles.css`
  - runtime preset selector 按 layer target 迁移。
- `src/styles.test.ts`
  - 从 shared contract 枚举 preset / layer / handoff，而不是从 review model 旁路推导。
- `src/pet-action-editor-model.ts`、`src/pet-preferences.ts`、`src/pet-console-app.ts`
  - 接入 action editor preview / save-time validation。

## 测试策略

测试应按 contract 分层，而不是只按文件分层。

1. Contract unit tests
   - preset 都有 layer mapping；
   - runtime once presets 都有 handoff；
   - image-layer preset 不能进入 unsafe runtime once path；
   - CSS duration adapter 可解析并小于等于 action duration。

2. Runtime lifecycle tests
   - once action completion 不依赖 renderer；
   - stale completion 被忽略；
   - 重复 render 同一 action 不重启 timer；
   - completion 后 runtime 清 applied action，mode / visual slot 不漂移。

3. Renderer tests
   - 相同 src / dataset / class / face visibility 不重复写；
   - renderer 不需要理解 handoff metadata；
   - flip 开始阶段同步 idle 图片，completion 不补写相同视觉事实。

4. CSS / layer tests
   - 每个 preset target 正确 layer；
   - runtime motion layer stack 存在；
   - once keyframe `100%` neutralizes declared owned properties；
   - 不再依赖永久组合 selector 来表达两个独立 presets。

5. Action Editor authoring tests
   - 保存 unsafe once selection 会被 sanitize 或拒绝；
   - free-activity created group 不能绕过 motion contract；
   - action editor preview 使用 runtime-compatible layer markup；
   - playground review 仍保留自己的 review DOM，不被误当 runtime truth。

## 迁移顺序

推荐分五步迁移，避免一次性大爆炸：

1. 抽出 `pet-motion-contract.ts`，保持行为不变，让现有 tests 改从 shared contract 读取。
2. 引入 runtime motion layer DOM，并迁移 CSS selector 到 layer target。
3. 抽出 `pet-motion-lifecycle.ts`，让 renderer 从 once timer 中退出。
4. 让 action editor preview 使用 runtime-compatible markup。
5. 在 `pet-preferences.ts` / action editor save path 中接入保存前 motion contract validation。

每一步都必须保持 `npm test` 与 `npm run build` 可通过；如果某一步需要大范围测试调整，应先写 failing test，再做最小迁移。

## 风险与缓解

- **风险：抽出 contract 后循环依赖。** motion contract 只能定义 token、layer、handoff 与 validation helper；action catalog 可以依赖它，不能让它依赖 action editor 或 runtime。
- **风险：renderer 计时迁移引入 action completion 回归。** 先用现有 `pet-runtime-renderer.test.ts` 的 once / stale completion 场景复制到 lifecycle tests，再移动实现。
- **风险：CSS layer 迁移改变视觉细节。** 迁移时保留 keyframe 名称、duration 和 easing，优先只换 selector target。
- **风险：action editor save-time validation 太严格。** 初期只 validate runtime-consumable facts，不阻止非 runtime / draft-only preview 数据。
- **风险：旧文档重复。** 本 spec 作为激进整合方案；轻量 handoff contract 与 runtime layer implementation 是它的已完成/可复用子步骤，不再作为最终边界。

## 验收标准

- `PetActionEffectPreset`、layer mapping、handoff metadata 和 runtime once safety rule 有独立 shared contract 模块。
- runtime renderer 不再长期拥有 once action lifecycle；它只负责幂等 DOM 视觉事实应用和 flip 过渡。
- runtime CSS preset selector 按 canonical motion layer target 执行。
- action editor preview 使用 runtime-compatible motion layer markup，不再把 playground action review DOM 当 WYSIWYG truth。
- action editor save/load path 能阻止或修正违反 motion handoff contract 的 runtime-consumable action selection。
- 现有 issue 中的“跳一跳后左偏再回正”“模糊到清晰”“新增 once preset 终帧不安全”都被 contract 和 tests 覆盖。
- `npm test` 与 `npm run build` 通过。

## 后续计划入口

实现计划应基于本设计拆成独立任务，而不是直接执行旧的轻量计划。旧计划中可复用的部分包括：

- metadata-driven `styles.test.ts`；
- runtime motion layer DOM stack；
- action editor runtime-faithful preview 的 WYSIWYG 边界。

新的 implementation plan 应额外加入：

- shared contract module extraction；
- renderer lifecycle extraction；
- action editor save-time validation。
