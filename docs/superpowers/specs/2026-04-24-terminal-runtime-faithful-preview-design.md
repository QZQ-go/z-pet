# Terminal Runtime-Faithful Preview Design

> 状态：draft
> 日期：2026-04-24
> 触发原因：桌宠终端中 `stretch-pop / 跳一跳` 与 `paw-tap / 爪爪轻点` 的 preview 在小卡片中看起来过于相似，但 playground action review 中能正确区分。

## 设计目标

桌宠终端是长期 authoring 表面，因此它的 preview 必须遵守“所见即所得”：用户在终端动作组卡片里看到的状态，应当等价于该动作组进入真实桌宠 runtime 后的可见状态。

这里的“等价”包含三层：

1. 使用同一份 runtime-consumable fact：动作模板、素材、播放模式、motion preset 和持续时间都来自终端当前保存或即将保存的投影。
2. 使用同一类 runtime motion layer：`overshoot-bounce`、`scale-pulse`、`micro-tilt` 等 token 应落到与真实桌宠一致的 frame / scale / tilt / mask / image 承载层上。
3. 不为卡片可读性私自夸张动作：如果某个动作在真实 runtime 小尺寸下不明显，终端 preview 也应忠实反映这一点，而不是在卡片里生成一个更“好看”的替代动作。

## 非目标

- 不重写 canonical action catalog。
- 不修改 `stretch-pop` / `paw-tap` 的动作对照表。
- 不把 playground action review 改成 runtime 事实来源。
- 不在终端卡片里引入独立的展示增强 motion preset。

## 当前问题判断

当前数据链路没有发现 contract 漂移：

- `src/pet-playground-action-review-model.ts` 中 `stretch-pop` 是 `overshoot-bounce scale-pulse`，`paw-tap` 是 `overshoot-bounce micro-tilt`。
- `src/pet-applied-actions.ts` 中 `rest-tiptoe` 默认选择 `stretch-pop`，`rest-phone` 默认选择 `paw-tap`。
- `src/pet-terminal-model.ts` 会把两者投影成不同的 `previewAppliedActionId` 与 `previewAppliedActionEffectPresets`。

真正的风险在 preview surface 层：终端卡片复用 playground preview 的 `[data-action-review-preview-stage]` DOM / CSS 结构，而不是复用真实 runtime stage。两个动作共享强视觉 token `overshoot-bounce`，差异 token `scale-pulse` / `micro-tilt` 在终端小卡片中不够显著，于是用户感知上像同一个动作。

这不是动作语义错误，但它违背了终端作为 authoring 表面的 WYSIWYG 心智。

## 目标架构

终端 preview 应新增或收敛到一个明确的 runtime-faithful preview 路径：

```text
terminal preferences / editable projection
  -> createDesktopPetTerminalModel
  -> terminal preview view model
  -> runtime-stage-compatible preview markup
  -> existing runtime motion layer CSS
```

### 关键边界

#### 1. Playground action review

`pet-playground-action-review-demo.ts` 继续作为动作设计评审工具。它可以展示动作语义、base slot、motion token、英文名、中文名和评审说明。

它不承诺是终端卡片的真实 runtime preview，也不作为终端 WYSIWYG 的实现来源。

#### 2. Terminal preview

终端卡片 preview 必须回答：

> 当前动作组按已保存或即将保存的参数进入 runtime 时，桌宠会怎样表现？

因此它应消费 `PetTerminalActionGroup.summary.previewAppliedActionId`、`previewTemplatePlaybackType`、`previewAppliedActionEffectPresets` 和当前 slot 的 resolved asset source，但 DOM 承载层应与 runtime stage 结构对齐。

#### 3. Runtime stage

真实 runtime 仍是最终表现事实来源。终端 preview 可以缩放、裁剪到卡片容器，但不能改变 motion token 的语义落点。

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

### 2. 终端卡片改用 runtime-compatible preview

`src/pet-console-app.ts` 中 `renderTerminalActionGroupPreviewMedia()` 不再为普通 action preview 生成 playground preview stage，而是生成 runtime-compatible preview stage。

idle 的特殊 runtime preview 可以继续保留，但应与新 preview renderer 的结构尽量一致，避免 idle 成为另一条长期分叉。

### 3. 保留 playground preview CSS，但不让终端依赖它

`styles.css` 中 `[data-action-review-preview-stage]` 相关规则继续服务 playground action review。

终端 preview 应依赖 `.pet-stage[data-pet-effect-presets...]` 或等价 runtime layer selector，而不是依赖 `[data-action-review-preview-stage]`。

### 4. 测试约束

测试应覆盖：

- `rest-tiptoe` 终端 preview 输出 `stretch-pop`、`overshoot-bounce scale-pulse`。
- `rest-phone` 终端 preview 输出 `paw-tap`、`overshoot-bounce micro-tilt`。
- 终端普通 action preview 不再包含 `[data-action-review-preview-stage]`。
- 终端普通 action preview 使用 runtime motion layer class / data attributes。
- playground action review 仍保留 `[data-action-review-preview-stage]`，避免评审页被误迁移。

## 风险与取舍

采用 runtime-faithful preview 后，终端卡片里的动作可能不如 playground 评审页“显眼”。这是符合所见即所得理念的取舍：终端展示真实状态，playground 负责评审动作差异与语义说明。

如果后续需要更清楚地比较动作，应新增“打开评审 / 放大查看”入口，而不是在终端卡片中改变真实动作表现。

## 成功标准

- 终端 preview 的动作表现不再依赖 playground action review DOM。
- 终端 preview 与 live runtime 使用同一类 motion layer 承载规则。
- `stretch-pop` 与 `paw-tap` 在终端中即使仍共享 `overshoot-bounce`，其差异也来自真实 runtime motion layer，而不是 playground preview 的近似实现。
- 文档边界清楚：playground 是评审工具，terminal preview 是 WYSIWYG authoring surface。
