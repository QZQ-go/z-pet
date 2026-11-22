# Pet Action Motion Semantics

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-14
> 更新触发：`src/runtime/pet-motion-contract.ts` 中的 motion contract 变化、`src/runtime/pet-action-template-builtin.ts` / `src/runtime/pet-action-template-registry.ts` 中的 V1 动作模板变化、`src/runtime/pet-applied-actions.ts` 的 runtime label 投影变化、`src/suite/pet-action-editor-model.ts` / `src/console/app.ts` 的摘要字段变化、动作预设 token、中文标签、英文显示名或 motion layer 承载方式变化；内置模板收敛、默认候选或退休 ID 失效边界变化

## 职责

这份文档是 `z-pet` 当前关于**动作表达**和**动作语义**的长期架构事实来源。

它专门回答五件事：

- 什么是 canonical action expression
- 什么是 motion semantics
- 哪些名字是 contract 事实，哪些只是 runtime 或 UI 投影
- 中文标签、英文显示名、技术 ID / token 在当前模型里分别落在哪一层
- 当前代码里 `待机`、`静息`、`轻呼吸` 这类名称为什么容易漂移，以及以后该怎么判定
- motion preset token 到 runtime / preview 视觉承载层的长期映射边界

本文不定义新的产品行为，也不替代 `scheduler`、`orchestrator`、`runtime` 或 action editor 的实现文档。它只收口**术语边界**和**命名归属**。

## 当前代码事实来源

当前仓库里，动作相关语义分散在几层代码里：

- `src/runtime/pet-action-template-builtin.ts` / `src/runtime/pet-action-template-registry.ts`
	- 内置 V1 definition 的唯一手写来源，以及 builtin / user / imported 的统一查询和校验入口
- `src/runtime/pet-action-template-catalog.ts`
	- 只保留从 registry 派生的 legacy review / 诊断投影，不是生产模板事实源
- `src/runtime/pet-motion-contract.ts`
	- 当前 motion semantics 的共享 contract 来源
	- 持有 `PetActionEffectPreset`、`PET_ACTION_EFFECT_PRESET_SEMANTICS`、preset-to-layer 映射、once duration metadata、runtime-once unsafe preset 列表和 runtime action validation helper
- `src/runtime/pet-applied-actions.ts`
  - 把 action definition 投影成 runtime applied action
  - 允许 `runtimeLabelOverride`，例如把 `soft-breath` 的运行时 label 改成 `静息`
  - applied action 当前也不持有独立英文显示名，只持有 `reviewActionId` 和最终 `label`
- `src/suite/pet-action-editor-model.ts`
  - 生成 action editor action group 的 editable projection 和 derived summary
  - 当前会生成 `runtimeActionLabels`、`runtimeActionSummary`、`selectedAppliedActionEffectPresets` 等摘要字段
- `src/console/app.ts`
  - 把 action editor summary 继续渲染成控制台文案，例如 `当前动作：...`
- 交互蓝图与动作编辑控制台
	- 消费动作中文标签，以及对应的技术 ID / token
	- 旧的 playground 动作评审页已于 2026-09-11 删除；历史版本可从 Git 追溯

因此，当前仓库的核心问题不是“缺少动作名字”，而是**同一个语义在不同层被换了名字，且英文显示名与 technical ID / token 曾经被混写**。

## 术语边界

### 1. Canonical action expression

canonical action expression 指的是一条“桌宠要表达什么表演”的稳定定义。

在当前代码里，它至少由下面这些字段共同表达，来源是 `src/runtime/pet-action-template-builtin.ts` 的 V1 definition，并通过 registry 查询：

- `id`
- `label`
- `baseSlot`
- `effectPresets`
- `durationMs`
- `loopMode`
- `notes`

这里最重要的约束是：

- `id` 是稳定主键
- `label` 是该 action 当前绑定的中文名
- `englishName` 是该 action 当前绑定的人类可读英文显示名
- `baseSlot` 表示这条 action 绑定在哪个基础姿态语义上
- `effectPresets` 表示这条 action 采用哪些 motion semantics

也就是说，`soft-breath` 这条 definition 才是 canonical action expression。本体是“轻呼吸 / soft breath”这条动作提案，而不是 `idle` 这个 base slot，也不是控制台里后续出现的 `静息` 文案。

### 2. Motion semantics

motion semantics 指的是“这条 action 怎么动”，而不是“它属于哪个状态组”。

在当前仓库里，这层事实由 `PetActionEffectPreset` token 表达，定义在 `src/runtime/pet-motion-contract.ts`，其中 `PET_ACTION_EFFECT_PRESET_SEMANTICS` 持有 `id`、中文 `label`、`englishName` 和 handoff metadata。`src/runtime/pet-action-template-catalog.ts` 只消费并 re-export 这份 shared contract，避免 runtime、action editor、playground 和 CSS 测试各自解释 motion token。

例如：

- `translate-y-bob` 表示上下轻晃
- `micro-tilt` 表示细小歪头
- `soft-opacity-breath` 表示呼吸明暗

motion semantics 是 action expression 的组成部分，但不能反过来替代 action expression。

换句话说：

- `轻呼吸` 是 action
- `translate-y-bob` 和 `micro-tilt` 是它采用的 motion preset
- 不能把 `上下轻晃` 当成 action 名

### 3. Base slot semantics

`baseSlot` 表示基础姿态语义，也就是这条动作表达依附在哪个稳定姿态槽位上。

例如 `soft-breath.baseSlot = idle`。这只说明“轻呼吸当前复用待机姿态素材”，不说明：

- `idle` 就等于 `轻呼吸`
- `待机` 就是动作名
- `静息` 可以替代 `soft-breath` 成为 canonical id

### 4. Runtime label

runtime label 是 applied action 投影给运行时或 UI 的名字，不一定等于 canonical name。

当前唯一明确的例子在 `src/runtime/pet-applied-actions.ts`：

- `reviewActionId: 'soft-breath'`
- `runtimeLabelOverride: '静息'`

这意味着：

- `soft-breath` 仍是 canonical action id
- `轻呼吸` 仍是它在 definition 中的中文名
- `soft breath` 这类 human-readable English name 在 action definition 中存在，但不在 applied action contract 中重复持有
- `静息` 只是 applied action 层的运行时投影文案

### 5. Human-readable English name

human-readable English name 指的是面向人看的英文动作名，例如 `Soft Breath`、`Slow Blink` 这类 copy。

当前代码边界必须明确区分两种情况：

- 如果字段里存的是 `soft-breath`、`translate-y-bob`、`feedback-head-pat` 这类 kebab-case 值，它是技术 ID 或 token
- 只有在代码显式持有像 `Soft Breath` 这样的显示文案时，才能叫 human-readable English name

以当前仓库已读到的事实为准：

- `PetActionReviewDefinition` 持有 `englishName`
- `PetActionReviewBaseSlot` 持有 `englishName`
- `PetActionEffectPresetSemantic` 持有 `englishName`
- `PetAppliedPetAction` 仍不持有独立英文显示名

所以，当前 architecture contract 里，英文显示名已经是 review model 层的一部分，但**运行时 applied action 仍主要用技术 ID + 中文/运行时 label 投影**。因此英文显示名是 canonical review semantics 的事实之一，但不等于 runtime label。

### 6. Derived summary

derived summary 是从 runtime 或 action editor model 算出来的摘要，不是 contract 事实。

当前例子见 `src/suite/pet-action-editor-model.ts`：

- `runtimeActionLabels`
- `runtimeActionSummary`
- `canSwitchAction`
- `selectedAppliedActionEffectPresets`
- `hasRuntimeAction`

以及 `src/console/app.ts` 中最终显示的：

- `当前动作：...`
- `当前已应用动作：...`
- `该动作组尚未注册模板`

这些字段只能回答“当前投影里怎么看”，不能反向重定义 action 本体。

## Canonical contract、editable projection、derived summary 的分层

这三层必须长期分开。

| 层级 | 当前代码位置 | 允许包含什么 | 不允许拿来做什么 |
| --- | --- | --- | --- |
| Canonical action facts | `src/runtime/pet-action-template-builtin.ts` + `src/runtime/pet-action-template-registry.ts` | action id、中文标签、英文显示名、base slot、effect preset 引用、时长、loop mode、说明 | 不允许被 UI 文案覆盖成新的 canonical 名字，也不允许把英文显示名和技术 ID / token 混写 |
| Canonical motion contract facts | `src/runtime/pet-motion-contract.ts` | motion preset token、中文标签、英文显示名、handoff metadata、canonical motion layer、once duration、runtime-once safety rule | 不允许由 review model、action editor summary、CSS selector 或 renderer dataset 反向重定义 |
| Editable projection | `src/suite/pet-action-editor-model.ts` 中 `editable`，以及与之配套的 appearance / duration 设置 | 当前开放编辑的 `durationMs`、`selectedAppliedActionId`，以及该动作组对应素材是否自定义 | 不允许伪装成动作 contract 全量字段 |
| Derived summary | `src/suite/pet-action-editor-model.ts` 中 `summary`，`src/console/app.ts` 中的动作编辑文案 | 当前动作摘要、候选 applied action、可切换性、effect preset 摘要字符串、运行时投影 label | 不允许反向定义 canonical action 或 motion token |

当前 action editor 的稳定边界是：**动作编辑只编辑投影，动作编辑摘要只描述当前视图，canonical action 仍由上游 definition 持有。**

## 当前命名边界

### `待机`、`静息`、`轻呼吸`

这三个词当前在代码里分别落在不同层：

| 名称 | 当前来源 | 当前层级 | 正确理解 |
| --- | --- | --- | --- |
| `待机` | `src/asset-store/pet-visual-slots.ts` 中 `PET_VISUAL_SLOTS.idle.label` | base slot label | 基础姿态名，不是 action 名 |
| `轻呼吸` | `src/runtime/pet-action-template-builtin.ts` 中 `soft-breath.display.label` | canonical action label | `soft-breath` 这条 action definition 的中文名 |
| `静息` | `src/runtime/pet-applied-actions.ts` 中 `runtimeLabelOverride` | runtime projection label | applied action 的运行时别名，不是 canonical action id |

稳定规则只有一句话：

**当三者冲突时，以 action definition 的 `id + 中文 label + englishName` 作为 canonical action expression，以 base slot label / englishName 作为姿态名，以 runtime label 作为 UI 或运行时投影名。**

### `当前动作` 文案

`src/suite/pet-action-editor-model.ts` 的 `createRuntimeActionSummary()` 当前会输出：

- `当前动作：${selectedAppliedActionLabel}`
- `当前已应用动作：${runtimeActionLabels.join(' / ')}`

这类文案只是在 summarizing 当前 action editor selection，不是说动作编辑重新定义了 action contract。以后任何文档或 UI 如果引用这类文案，都必须明确写成“runtime summary”或“action editor summary”。

### `selectedAppliedActionEffectPresets`

该字段来自 `src/suite/pet-action-editor-model.ts`，本质是把 selected applied action 的 `effectPresets` join 成字符串。

因此它是 derived summary，不是新的 canonical motion schema。canonical motion token 仍然来自 `PetActionEffectPreset`。

## Canonical motion preset mapping

当前仓库中 stable motion preset token 及其中英标签如下。token、中文标签、英文显示名、handoff metadata 和 canonical motion layer 都定义在 `src/runtime/pet-motion-contract.ts` 的 `PET_ACTION_EFFECT_PRESET_SEMANTICS` / `PET_MOTION_PRESET_LAYERS` 中。

| Technical motion token | Chinese label | Human-readable English name | Canonical motion layer | Meaning note |
| --- | --- | --- | --- | --- |
| `translate-y-bob` | 上下轻晃 | Gentle vertical bob | `frame` | 轻微上下起伏，用来做呼吸感、漂浮感或低强度晃动 |
| `scale-pulse` | 轻微缩放 | Subtle scale pulse | `scale` | 通过细小放大缩小强调弹性或回应感 |
| `micro-tilt` | 细小歪头 | Micro tilt | `tilt` | 用小角度倾斜传达轻微注意、害羞或随视线变化 |
| `overshoot-bounce` | 回弹过冲 | Overshoot bounce | `frame` | 先冲出再回弹，强调跳动、点按、伸展或笨拙感 |
| `freeze-then-release` | 停顿后释放 | Freeze then release | `frame` | 先停住一拍，再恢复动作，适合眨眼或受惊后的释放 |
| `peek-hide-reveal` | 探头显隐 | Peek-hide reveal | `mask` | 做探出、躲闪、再露出的空间感表现 |
| `soft-opacity-breath` | 呼吸明暗 | Soft opacity breath | `image` | 通过轻微明暗起伏表达柔和、安静、半睡半醒 |
| `alert-pop` | 警觉弹起 | Alert pop | `frame` | 用短促突起表达注意到、受惊、反应触发 |

这里的 `Canonical motion layer` 是视觉执行层语义，不是新的 action 名，也不是 UI 分组。它用于约束 runtime 和 preview 在消费同一组 motion token 时，应该把动画效果落到哪一类承载层上。

长期允许的 layer 名义如下：

- `frame`：承载整体位移、回弹、弹起、停顿释放等影响主体空间位置或节奏的动作；
- `tilt`：承载旋转或歪头类动作；
- `scale`：承载缩放类动作；
- `mask`：承载探头、显隐、裁切类动作；
- `image`：承载透明度、亮度、图片自身呼吸明暗等不应改变外层几何的效果。

runtime 与 preview 不要求逐 DOM 完全一致，但不能把这张表当成可选建议。若某个 surface 需要偏离它，必须把偏离记录为 runtime-aligned preview 的受控 UX 例外，而不是在 CSS selector 中隐式特判。

注意：`frame` 是较宽的 canonical layer，当前动作定义中已经存在 `alert-pop + freeze-then-release`、`alert-pop + translate-y-bob` 这类同属 `frame` 的组合。因此 runtime 不能把所有 frame preset 都落到同一个 DOM 节点上。允许的做法是在 `frame` 内继续拆出由 layer 管理的 sublayer 或属性槽位；这些 sublayer 是执行细节，不改变 canonical motion layer 归属。

## Canonical action mapping

下表收口当前所有 action definition。action definition 来源是 `src/runtime/pet-action-template-builtin.ts`；motion preset 的中英标签和 layer contract 来源是 `src/runtime/pet-motion-contract.ts`。

| Technical action ID | Chinese label | Human-readable English name | Motion preset tokens | Motion Chinese labels | Meaning note |
| --- | --- | --- | --- | --- | --- |
| `soft-breath` | 轻呼吸 | soft breath | `translate-y-bob`, `micro-tilt` | 上下轻晃，细小歪头 | 低存在感呼吸感，当前绑定 `idle`，运行时别名是 `静息` |
| `slow-blink` | 慢眨眼 | slow blink | `soft-opacity-breath`, `freeze-then-release` | 呼吸明暗，停顿后释放 | 安静放松的柔和姿态，基础姿态是 `feedback-shy`，可作为害羞类动作组的循环候选 |
| `sleepy-float` | 昏昏漂浮 | sleepy float | `translate-y-bob`, `soft-opacity-breath` | 上下轻晃，呼吸明暗 | 半睡半醒的漂浮感，当前绑定 `rest-popsicle` |
| `happy-sway` | 快乐摇摆 | happy sway | `peek-hide-reveal`, `micro-tilt` | 探头显隐，细小歪头 | 明确 loop，左右往返摇摆；`feedback-head-pat` 的默认模板 |
| `expression-pop` | 弹起回落 | pop and settle | `alert-pop`, `scale-pulse` | 警觉弹起，轻微缩放 | 通用单次弹起回落，当前绑定 `expression`、`expression-happy`、`rest-tiptoe`、`feedback-phone-call`，并作为 `feedback-head-pat` 的共享单次候选 |
| `expression-singing-pop` | 探头显现 | peek out | `scale-pulse`, `micro-tilt` | 轻微缩放，细小歪头 | 保留轻快歪头弹出的丰富动效并统一为探头显现；当前绑定 `expression-singing`、`expression-smug`，也作为 `rest-looking` 默认模板 |
| `expression-angry-pop` | 强力回弹 | strong rebound | `alert-pop`, `micro-tilt` | 警觉弹起，细小歪头 | 明确回应或强烈反应的代表组合，当前绑定 `expression-angry`，也复用到 `working`、`rest-phone` 和 `feedback-shy` |
| `smug-tilt` | 轻轻歪头 | gentle tilt | `micro-tilt`, `scale-pulse` | 细小歪头，轻微缩放 | 轻柔、俏皮的反馈，当前暂借 `feedback-shy` 素材 |
| `notice-loop` | 轻快回应 | bright response | `alert-pop`, `translate-y-bob` | 警觉弹起，上下轻晃 | 独立的 loop 模板，保留摸头槽位的持续回应轨迹；单次回应使用共享的 `expression-pop` |
| `shy-hide` | 害羞躲闪 | shy hide | `peek-hide-reveal`, `soft-opacity-breath` | 探头显隐，呼吸明暗 | 被看见后轻轻缩回去，当前绑定 `feedback-shy` |
| `tiny-wave` | 小小挥手 | tiny wave | `scale-pulse`, `micro-tilt` | 轻微缩放，细小歪头 | 小幅友好挥手，当前绑定 `feedback-phone-call` |
| `thinking-tilt` | 思考歪头 | thinking tilt | `micro-tilt`, `soft-opacity-breath` | 细小歪头，呼吸明暗 | 工作边上的轻微思考感，当前绑定 `feedback-thinking` |
| `loading-sway` | 加载摇摆 | loading sway | `translate-y-bob`, `soft-opacity-breath` | 上下轻晃，呼吸明暗 | 低优先级等待中的小动作，基础姿态是 `working`；`idle` 槽位仍只保留单一静息模板 |

当前表情默认模板为：`expression-crying → smug-tilt`（大哭使用轻轻歪头）、`expression-sleepy → sleepy-float`（困倦使用昏昏漂浮）、`expression-confused → smug-tilt`（疑惑使用轻轻歪头）。已退役的 `expression-crying-pop` 只作为旧配置中的不可用显式引用保留，不建立 alias、自动替换或兼容副本。

## 命名与引用规则

以后只要文档、UI、注释或模型字段要引用动作语义，按下面顺序判断：

1. 先问自己说的是不是一条 action definition
   - 如果是，引用技术 `action id`，必要时配对中文 `label` 和英文 `englishName`
   - 英文显示名不能替代 `action id`
2. 再问自己说的是不是 motion preset
   - 如果是，引用 `PetActionEffectPreset` token，必要时补中文标签
   - 若界面另外显示英文可读文案，也必须和 token 分开写
   - 若需要说明视觉执行落点，引用 canonical motion layer，而不是直接引用某个 CSS selector
3. 如果说的是基础姿态
   - 引用 `baseSlot` id 或对应 base slot label
4. 如果说的是当前运行时显示名
   - 明确标注它是 runtime label 或 action editor summary

具体禁止项：

- 禁止把 base slot label 当作 canonical action name
- 禁止把 runtime label override 当作新的 action id
- 禁止把英文显示文案和技术 ID / token 混写成同一个字段含义
- 禁止把 joined effect preset 字符串当作 motion schema 来源
- 禁止让控制台上的“当前动作”文案反向定义 contract
- 禁止让 motion preset 绕过 canonical motion layer 直接定义长期 `.pet-image` selector 行为

## V1 动作模板定义与 registry

自 ZP-2026-0101 起，动作模板的可序列化事实源是
`src/runtime/pet-action-template-registry.ts` 的
`PetActionTemplateDefinitionV1`。它只保存动作身份、展示信息、基础槽位、
安全 motion preset 组合、播放类型、节奏策略和模板自己的 `motionCycleMs`：

```ts
{
  schemaVersion: 1,
  id,
  display: { label, englishName?, description? },
  baseSlot,
  motion: { effectPresets, playbackType, motionCycleMs, timingPolicy? },
  notes?
}
```

内置模板直接以 V1 definition 定义在 `src/runtime/pet-action-template-builtin.ts`，
由 `src/runtime/pet-action-template-registry.ts` 与用户 / 导入模板使用同一套
validator、查询和 target-slot adaptation。旧 catalog 只从 registry 单向派生
review / 诊断结构，不再作为生产模板事实源。`runtimeRegistered`、来源、可删除性
和 fallback anchor 属于 registry entry，不进入 portable definition。
旧 catalog 的 `durationMs` / `loopMode` 只在迁移时映射为
`motion.motionCycleMs` / `motion.playbackType`。

ID 在套组内唯一，内置 ID 保留。作者入口建议使用 `user/` 前缀，但合法的
历史 / 导入 ID 不因缺少前缀被改写；不同套组可以独立拥有同名模板。复制套组
深拷贝定义，切换套组同时替换模板投影。包导入在写入素材前拒绝重复 ID、
内置 ID 冲突、未知版本和非法 motion 定义，本地损坏数据恢复可以过滤非法
定义，但保留动作组的显式引用用于诊断。

内置模板的 definition 目录就是可播放目录：除系统基线 `idle-baseline` 外，
`src/runtime/pet-action-template-metadata.ts` 的注册集合覆盖全部内置定义。
2026-11-14 之前 `slow-blink` / `shy-hide` / `tiny-wave` / `loading-sway`
只存在于 definition 目录而未注册，动作计划按 definition 选到它们之后，
套组里保存的有效选择会在 runtime 被静默回退，蓝图只能报「未注册到 runtime
播放」。现在“能定义却不可播放”的内置模板不再允许存在；不再需要的模板应像
`double-take` / `notice-pop` 一样从 definition 目录退休，而不是留在目录里
不可执行。

`baseSlot` 记录创作的基础姿态，不限制在其他有效视觉槽位使用该模板。用户
模板的周期是 500–60000ms 的整数，并需满足各 preset 的最短运动时长；同一
validator 用于作者保存、包导入和 runtime 适配。`motion.timingPolicy` 是 V1 的
向后兼容可选字段，值为 `uniform` 或 `preset`：省略时沿用旧用户定义的统一
周期，`motionCycleMs` 同时驱动各动效层与 once 完成计时；`preset` 使用 motion
contract 中各层独立的 once / loop 节奏，不向 CSS 施加统一周期。

内置定义显式使用 `preset`；原样复制保留该策略，执行解释不再由 registry
source 决定。preset once 的完成预算保留 `motionCycleMs`，但 working 槽位
会在最长 preset 层结束时交还基础动效；loop 没有 once 完成计时。作者可显式
切换为统一周期。旧用户模板及修复前已保存的副本不自动改写，以免覆盖其创作
节奏；需要保留内置原速时重新复制或选择预设节奏。克隆、套组切换和 `.zpet`
往返保留显式策略。

动作组仍单独持有停留时长、触发、素材池和回落目标。动作组引用模板 ID；模板
缺失或目标槽位不兼容时，validator 返回结构化 reason，editor、preview 和
runtime 将该选择标记为不可用，不静默改用另一模板。

### 预览执行上下文（ZP-2026-0102）

2026-10-05 起，模板的 `motion.playbackType` 决定所有可用目标槽位的播放方式。
runtime 不再把 `manual + feedback-head-pat + once` 隐式变为 loop。
`happy-sway` 与 `expression-singing-pop` 分别代表左右循环摇摆和单次探头，`notice-loop`
代表持续回应，`expression-pop` 代表共享的单次弹起回落；preset 的 loop / once 轨迹仍保持各自
现有实现。同一模板跨槽位、复制后、在模板页 / 蓝图 / runtime 中沿用同一轨迹。
默认 head-pat 的无显式选择轮换仅使用循环候选；显式选择可使用单次模板。
preview override 只服务受控预览请求，不替代模板保存事实。预置各层周期与
uniform 周期分开展示，once 完成时间从 lifecycle resolver 推导。

旧套组与包的 `actionTemplatePlaybackVersion` 缺失时，由读取迁移边界一次性
物化旧 head-pat 的实际效果：默认 / 历史 `peek-out` 引用转为 `happy-sway`，
其他仍可查询到的 once 模板生成保留原 preset、周期和策略的套组级循环副本，并仅替换
该 head-pat 动作组的引用。已退役的 `double-take` / `notice-pop` 不在当前 registry
中，迁移保留其显式 ID 作为不可用引用，不建立 alias、静默替换或专用循环副本；非
head-pat 的原引用保持 once。迁移后版本为 2，随复制与包往返保留；新配置不再重复迁移。
V2 动作组优先，旧字段由更新后的 canonical 重新投影；失效模板不会删除动作组，素材、
触发、停留和回落配置保持不变，用户可在编辑器中重新选择有效模板。
实施与历史回归见 [ZP-2026-0107](../../tasks/done/ZP-2026-0107-explicit-action-template-playback.md)；其中
`notice-pop` 的专用迁移规则仅代表历史版本，已由 ZP-2026-0123 的失效显式引用边界取代。

当前套组或蓝图指定的目标动作组身份在浏览模板时保留，跨槽位适配沿用该组的
槽位、素材池和停留上下文。无目标时使用模板基础槽位的第一组，模板库使用
默认桌宠 bundled 素材；当前桌宠动作分区只投影有可用素材的动作组。隔离替换按
动作组 ID 生效，不合并同槽位实例。
预览继承宿主平台与功耗 profile，过滤效果与正常 runtime 相同。
正常 runtime 的直接播放、绑定触发和 scheduler 同样以目标组的模板选择
执行，避免同槽位其他组的选择覆盖本组。显式素材池缺少可用资源时不借用
旧图片字段；模板库仍可使用明确标示的默认 bundled 预览素材。

`idle` 是基础待机驱动的 fallback anchor，orchestrator 不创建 idle applied
action。模板页禁用该目标的播放并显示“待机模板暂不支持试演”，共享 session
拒绝该请求，不将基础呼吸报告为模板执行；idle-base 模板仍可适配到有效的
非 idle 目标试演。循环试演的持续 presence lease、蓝图试演的有界 loop（按动作组
停留时长回落，不再依赖租约）与动作卡片的可感知性 cadence 仍是显式受控例外，见
[preview lifecycle](./action-editor-once-preview-lifecycle.done.md)。

调查基线及复现范围见[调查报告](../../material/reports/action-template-runtime-consistency-investigation-2026-10-04.md)，
修复与验证已完成，回执见[ZP-2026-0102](../../tasks/done/ZP-2026-0102-action-template-runtime-consistency.md)。

## 与其他文档的关系

- `docs/architecture/runtime/pet-action-group-contract.done.md` 定义动作组 contract、ownership 和 action editor 投影边界
- 本文补足“同一动作在不同层到底该叫什么”的语义命名规则
- `docs/architecture/runtime/pet-runtime.done.md` 定义 runtime-aligned preview、unified action item 与 runtime motion layer invariant
- `docs/architecture/runtime/pet-orchestrator-design.done.md`、`pet-scheduler-design.done.md` 继续分别负责行为组织和调度时机

如果以后继续拆分 `src/runtime/pet-action-template-builtin.ts`、`src/runtime/pet-action-template-registry.ts` 或 `src/runtime/pet-motion-contract.ts`，本文件应更新代码位置，但**不要改变这里已经确立的术语边界**，除非上游 contract 本身真的变化。

## Summary

当前仓库里，`soft-breath / 轻呼吸 / soft breath` 才是 canonical action expression，`translate-y-bob` 这类值才是 technical motion token，`Gentle vertical bob` 这类文案是它的人类可读英文显示名，`idle / 待机 / Idle` 是基础姿态语义，`静息` 是 runtime projection label。motion token 的 label、handoff、duration、runtime-once safety 和 canonical layer 由 `src/runtime/pet-motion-contract.ts` 持有，并必须通过 canonical motion layer 落到 runtime / preview 的视觉承载层上。只要把英文显示名、技术 ID / token、runtime label 和 motion layer 持续分开，动作命名与动作执行就不会再被 UI 文案、摘要字段或 CSS 特判带偏。
