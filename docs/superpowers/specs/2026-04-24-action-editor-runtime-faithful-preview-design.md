# Action Editor Runtime-Faithful Preview Design

> 状态：draft
> 日期：2026-04-24
> 触发原因：动作编辑中 `stretch-pop / 跳一跳` 与 `paw-tap / 爪爪轻点` 的 preview 在小卡片中看起来过于相似，但 playground action review 中能正确区分。

## 设计目标

动作编辑是长期 authoring 表面，因此它的 preview 必须遵守“所见即所得”：用户在动作编辑动作组卡片里看到的状态，应当等价于该动作组进入真实桌宠 runtime 后的可见状态。

这里的“等价”包含三层：

1. 使用同一份 runtime-consumable fact：动作模板、素材、播放模式、motion preset 和持续时间都来自动作编辑当前保存或即将保存的投影。
2. 使用同一类 runtime motion layer：`overshoot-bounce`、`scale-pulse`、`micro-tilt` 等 token 应落到与真实桌宠一致的 frame / scale / tilt / mask / image 承载层上。
3. 不为卡片可读性私自夸张动作：如果某个动作在真实 runtime 小尺寸下不明显，动作编辑 preview 也应忠实反映这一点，而不是在卡片里生成一个更“好看”的替代动作。

## 非目标

- 不重写 canonical action catalog。
- 不修改 `stretch-pop` / `paw-tap` 的动作对照表。
- 不把 playground action review 改成 runtime 事实来源。
- 不在动作编辑卡片里引入独立的展示增强 motion preset。

## 当前问题判断

当前数据链路没有发现 contract 漂移：

- `src/pet-playground-action-review-model.ts` 中 `stretch-pop` 是 `overshoot-bounce scale-pulse`，`paw-tap` 是 `overshoot-bounce micro-tilt`。
- `src/pet-applied-actions.ts` 中 `rest-tiptoe` 默认选择 `stretch-pop`，`rest-phone` 默认选择 `paw-tap`。
- `src/pet-action-editor-model.ts` 会把两者投影成不同的 `previewAppliedActionId` 与 `previewAppliedActionEffectPresets`。

真正的风险在 preview surface 层：动作编辑卡片复用 playground preview 的 `[data-action-review-preview-stage]` DOM / CSS 结构，而不是复用真实 runtime stage。两个动作共享强视觉 token `overshoot-bounce`，差异 token `scale-pulse` / `micro-tilt` 在动作编辑小卡片中不够显著，于是用户感知上像同一个动作。

这不是动作语义错误，但它违背了动作编辑作为 authoring 表面的 WYSIWYG 心智。

## 目标架构

动作编辑 preview 应新增或收敛到一个明确的 runtime-faithful preview 路径：

```text
action editor preferences / editable projection
  -> createDesktopPetActionEditorModel
  -> action editor preview view model
  -> runtime-stage-compatible preview markup
  -> existing runtime motion layer CSS
```

### 关键边界

#### 1. Playground action review

`pet-playground-action-review-demo.ts` 继续作为动作设计评审工具。它可以展示动作语义、base slot、motion token、英文名、中文名和评审说明。

它不承诺是动作编辑卡片的真实 runtime preview，也不作为动作编辑 WYSIWYG 的实现来源。

#### 2. Action Editor preview

动作编辑卡片 preview 必须回答：

> 当前动作组按已保存或即将保存的参数进入 runtime 时，桌宠会怎样表现？

因此它应消费 `PetActionEditorActionGroup.summary.previewAppliedActionId`、`previewTemplatePlaybackType`、`previewAppliedActionEffectPresets` 和当前 slot 的 resolved asset source，但 DOM 承载层应与 runtime stage 结构对齐。

#### 3. Runtime stage

真实 runtime 仍是最终表现事实来源。动作编辑 preview 可以缩放、裁剪到卡片容器，但不能改变 motion token 的语义落点。

## 实现方向

### 1. 抽出 runtime-compatible preview renderer

从当前 runtime stage 结构中抽出一个可用于静态 preview 的渲染函数，输入为：

- `slot`
- `assetSrc`
- `alt`
- `appliedActionId`
- `effectPresets`
- `playbackMode`

输出应包含与 live runtime 一致的 motion layer stack，并写入 runtime 风格的数据属性，例如 `data-pet-effect-presets` / `data-pet-playback-mode`。

### 2. 动作编辑卡片改用 runtime-compatible preview

`src/pet-console-app.ts` 中 `renderActionEditorActionGroupPreviewMedia()` 不再为普通 action preview 生成 playground preview stage，而是生成 runtime-compatible preview stage。

idle 的特殊 runtime preview 可以继续保留，但应与新 preview renderer 的结构尽量一致，避免 idle 成为另一条长期分叉。

### 3. 保留 playground preview CSS，但不让动作编辑依赖它

`styles.css` 中 `[data-action-review-preview-stage]` 相关规则继续服务 playground action review。

动作编辑 preview 应依赖 `.pet-stage[data-pet-effect-presets...]` 或等价 runtime layer selector，而不是依赖 `[data-action-review-preview-stage]`。

### 4. 测试约束

测试应覆盖：

- `rest-tiptoe` 动作编辑 preview 输出 `stretch-pop`、`overshoot-bounce scale-pulse`。
- `rest-phone` 动作编辑 preview 输出 `paw-tap`、`overshoot-bounce micro-tilt`。
- 动作编辑普通 action preview 不再包含 `[data-action-review-preview-stage]`。
- 动作编辑普通 action preview 使用 runtime motion layer class / data attributes。
- playground action review 仍保留 `[data-action-review-preview-stage]`，避免评审页被误迁移。

## 风险与取舍

采用 runtime-faithful preview 后，动作编辑卡片里的动作可能不如 playground 评审页“显眼”。这是符合所见即所得理念的取舍：动作编辑展示真实状态，playground 负责评审动作差异与语义说明。

如果后续需要更清楚地比较动作，应新增“打开评审 / 放大查看”入口，而不是在动作编辑卡片中改变真实动作表现。

## 成功标准

- 动作编辑 preview 的动作表现不再依赖 playground action review DOM。
- 动作编辑 preview 与 live runtime 使用同一类 motion layer 承载规则。
- `stretch-pop` 与 `paw-tap` 在动作编辑中即使仍共享 `overshoot-bounce`，其差异也来自真实 runtime motion layer，而不是 playground preview 的近似实现。
- 文档边界清楚：playground 是评审工具，action editor preview 是 WYSIWYG authoring surface。
