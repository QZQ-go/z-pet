# Action Editor Preview Perceptible Once Design

> 状态：draft
> 日期：2026-04-24
> 触发原因：动作编辑动作组卡片中的 `once` 动作模板只播放一次，用户后续滚动到该卡片时只能看到回到待机或终帧后的静态结果，难以感知动作模板本身。

## 设计目标

动作编辑的动作组 preview 仍然以 runtime truth 为默认参照，但这次需要新增一个明确命名的 authoring 例外：**为了让用户在滚动浏览动作组时持续看见动作模板效果，动作编辑 preview 可以把 `once` 动作模板按 `loop` 方式播放。**

这条例外只改变 preview 的播放执行方式，不改变动作模板本身：

1. 动作卡片上的播放类型仍显示 `单次播放`。
2. `PetActionEditorActionGroup.summary.selectedTemplatePlaybackType` 和 `previewTemplatePlaybackType` 仍保留 canonical `once`。
3. 真实 runtime 仍按 `once` 播放，并在完成后清掉 applied action，由基础状态接管。
4. 持久化数据、动作组 contract、scheduler / orchestrator / runtime handoff 语义都不被 preview 反向改写。

## 非目标

- 不把所有 preview 都改成循环播放。
- 不修改 playground action review 的播放语义。
- 不修改 canonical action catalog 中的 `playbackType` / `playbackMode`。
- 不改变 `once` 动作完成后的 runtime 回退或 handoff 规则。
- 不把动作卡片的属性标签从 `单次播放` 改成 `循环播放`。

## 当前问题判断

现有架构已经把动作编辑 preview 收敛为 runtime-faithful preview：动作模板、素材、motion preset 与播放类型都来自 `createDesktopPetActionEditorModel()` 产出的同一份 projection。

这个默认方向是正确的，但 `once` 动作在小卡片 preview 里有一个产品层问题：

- 用户不一定在页面初次渲染时就看到下方动作组。
- `once` 动作可能已经播放完毕，卡片只剩静态待机或中性终帧。
- 此时 preview 虽然忠实，但失去了 authoring feedback 的核心价值：用户看不出当前动作模板“怎么动”。

因此这不是 runtime bug，而是动作编辑 authoring surface 需要的受控 UX 例外。

## 方案比较

### 方案 A：在 `pet-action-editor-model` 中把 preview playback 改成 `loop`

优点是下游渲染简单，所有 preview 消费者都能直接拿到可感知的播放方式。

缺点是 model 字段 `previewTemplatePlaybackType` 目前仍被理解为 runtime-consumable fact 的投影；在这里改写会让卡片语义、测试语义和文档术语混在一起，后续容易误以为 `once` 模板本身已经变成 `loop`。

### 方案 B：在 `pet-console-app` 的动作编辑 preview 渲染边界做 `once -> loop` 转换（推荐）

优点是分层最清楚：model 继续保留 canonical fact，卡片标签继续展示 `once`，只有 action editor preview stage 在输出 DOM 的 `data-pet-playback-mode` 前应用 perceptibility override。

缺点是需要用一个命名 helper 和测试把这个例外固定住，否则后续维护者可能把它误删为“和 model 不一致”。

### 方案 C：用 CSS 让 `once` 动画自动重播

优点是 TypeScript 改动少。

缺点是会污染 runtime selector：真实 runtime 也依赖 `data-pet-playback-mode="once"`，CSS 级别很难只改动作编辑 preview 而不影响 live runtime。这个方案风险最大，不采用。

## 目标架构

采用方案 B。

动作编辑动作组 preview 的数据流保持为：

```text
canonical applied action
  -> pet-action-editor-model summary keeps playbackMode = once | loop
  -> pet-console-app action editor preview renderer
  -> resolveActionEditorPreviewPlaybackModeForPerceptibility(once => loop)
  -> data-pet-playback-mode on action editor preview stage
```

### 关键边界

#### 1. Canonical action card

动作卡片继续展示当前动作模板的真实属性。若模板是 `once`，卡片的 `播放类型` 输出仍为 `单次播放`。

#### 2. Action Editor preview execution

动作编辑 preview stage 不是新的动作事实来源。它只在执行播放时使用 `loop` 来保持动作可见，帮助用户理解动作模板。

推荐命名为 `resolveActionEditorPreviewPlaybackModeForPerceptibility()`，避免把它误读成普通 playback resolver。

#### 3. Runtime

真实 runtime 不消费这个 override。`src/pet-runtime-renderer.ts` 仍按真实 `once` 安排 completion，`src/pet-runtime.ts` 仍在 completion 后清 applied action。

#### 4. 文档固化

长期事实应落在 architecture 文档，而不是只留在本 spec：

- `docs/architecture/runtime/pet-runtime.md`：把它列为 Runtime-Aligned Preview Invariant 下的已批准 UX 例外。
- `docs/architecture/runtime/pet-action-group-contract.md`：说明 preview 的执行播放方式可以为 authoring 可感知性偏离，但 contract / editable projection 不变。
- `docs/architecture/state/control-surface.md`：说明动作编辑作为 authoring surface 允许这个 preview-only 例外。

## 测试约束

需要覆盖两类事实：

1. 卡片事实不变：`once` 模板仍显示 `单次播放`，model summary 不被改成 `loop`。
2. preview 执行变更：动作编辑动作卡片中的 runtime preview 对 `once` 模板输出 `data-pet-playback-mode="loop"`，同时保留对应的 `data-pet-applied-action-id` 和 `data-pet-effect-presets`。

最直接的回归点是 `src/pet-console-app.test.ts`；若实现没有改 model，`src/pet-action-editor-model.test.ts` 只需维持现有 canonical once 断言，不应改成 loop。

## 成功标准

- 用户滚动到下方动作组卡片时，`once` 动作模板仍能持续播放，能直接感知动作效果。
- 动作卡片属性、选中模板、持久化选择和 runtime 行为仍标记并执行为 `once`。
- 代码里存在命名清晰的 preview-only override，而不是散落的字符串特判。
- 长期 architecture 文档明确承认该例外，后续维护者不会把它误当成 runtime drift。
