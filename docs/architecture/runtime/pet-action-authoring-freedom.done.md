# Pet Action Authoring Freedom

> 状态：done
> 维护人：qzq
> 最后更新：2026-11-06
> 更新触发：补齐中性自由活动契约、作者内容归属与一次性升级边界

## 职责

这份文档定义 `z-pet` 后续实现“除静息状态组外，动作组尽量向用户开放最大限度自由编辑”时，围绕**用户可见 active PetSuite** 的长期架构边界。

它承接产品层的结论：

- `静息状态组` 是系统 fallback，必须始终保留；
- 其他动作组应尽量允许用户重写、删改、重配；
- 用户不应被固定在“头部点击只能摸头、下半部分点击只能害羞”这类默认语义里；
- 删除或禁用某类动作组后，运行时应安全无响应或回到静息，而不是出错。

本文不定义具体 UI 布局，也不要求一次性实现所有高级编排能力。它定义的是后续实现时各层应如何拆职责。

它也不把底层 `System Suite Template` 当作动作编辑或运行时的表面对象。系统默认桌宠已经由 `docs/architecture/state/default-suite-template-and-working-copy.done.md` 收口为：

```text
System Suite Template
  -> seed / reset
User-visible Working Suite
  -> normal PetSuite
```

因此本文里的“默认动作组”“默认触发绑定”都应理解为：系统模板在 seed / reset 时写入用户可见 working suite 的初始事实。seed 完成后，动作编辑、触发映射、导入导出和 runtime projection 都应消费同一只 active `PetSuite`，而不是在表面层区分“底层系统动作组”和“用户动作组”两套对象。

当前自由活动实现使用中性 `free-activity` 视觉槽位和执行态，具体素材、`display.name/description`、模板与时长属于各动作组；`scheduler.free-activity` 按稳定 group ID 选择。作者可创建任意数量的自由活动组，也可保留空池。默认角色的手机、冰棍等演出只属于该角色的 seed，不构成其他角色的动作要求。普通导入只接受 manifest v3；旧槽位数据按[离线一次性升级流程](../../ops/free-activity-upgrade.md)处理，旧组 ID 可作为不透明身份保留，不在运行时提供 alias 或兼容导出。

## 核心原则

### 1. Unified Suite Surface

表面层应保持完全统一的桌宠套组形态。

长期规则是：

- 动作编辑编辑的是当前 active `PetSuite` 中的动作组；
- 默认 working suite、用户新建 suite 和 imported suite 使用同一套动作组消费路径；
- `template-seeded` provenance 只说明 suite 最初来自系统模板，不让 runtime 或 action editor 进入另一条只读系统路径；
- system asset ref 只说明素材来源，不说明动作组或 suite 本体不可编辑；
- 系统模板只负责 seed / reset，不拥有用户日常编辑过程中的动作组事实；
- 若需要展示“来自默认模板”或支持“恢复默认”，应通过 suite policy / action authoring policy 的投影表达，而不是在 UI 或 runtime 中直接读取 System Suite Template。

这条原则的重点是：系统底层可以保留可靠默认来源，但用户日常看到和编辑的对象应始终是一只完整、普通、可导出、可复制的桌宠套组。

### 2. Idle Fallback Invariant

`idle` / `静息状态组` 是唯一必须保留的系统 fallback。

长期规则是：

- 用户不能删除静息状态组；
- 用户不能让运行时失去可回到静息态的能力；
- 当某个触发没有可执行动作组时，系统可以无响应并保持静息；
- 当自动调度没有可选动作组时，系统可以继续停留在静息态；
- 当 AI、控制面或外部输入请求了不可用动作时，应被拒绝、降级或无响应，而不是直接制造运行时错误。

这条 invariant 允许其他动作组高度自由。系统稳定性不应依赖“摸头、害羞、工作、自由活动”等非静息动作组一定存在。

### 3. Default Mapping Is Not Hard Rule

默认桌宠模板可以继续 seed 一套初始行为映射，例如：

- 头部点击默认触发摸头反馈；
- 下半部分点击默认触发害羞反馈；
- 空闲后默认进入自由活动动作组；
- AI 情绪默认映射到某些表情动作组。

但这些都应被理解为写入 working suite 的 **默认映射**，不是运行时硬规则，也不是底层 System Suite Template 在运行时持续施加的隐藏规则。

用户后续应可以把某个触发重新绑定到其他可执行动作组，例如：

- 头部点击触发开心表情；
- 下半部分点击触发跳跃动作；
- 某个 AI 情绪触发用户自定义动作组；
- 某个触发不绑定任何动作，表现为无响应。

## 目标架构

长期上，这个能力需要拆成四层事实：

```text
Suite action groups
  -> Action authoring policy
  -> Trigger binding projection
  -> Runtime action plan
```

### 1. Suite Action Groups

动作组仍然属于当前激活桌宠套组。

每个动作组至少应继续表达：

- 稳定 `id`
- 所属行为家族，例如 `idle`、`free-activity`、`user-feedback`、`expression`、`working`
- 图片语义或素材引用
- 当前动作模板绑定
- 时长或结束条件
- 是否为系统 fallback
- 可选的来源 / seed 元数据，用于 policy、恢复或展示，但不改变它作为 suite action group 的表面形态

与当前模型相比，后续关键变化是：

- 由系统模板 seed 出来的非静息动作组不应被视为必须保守维护的系统结构；
- 由系统模板 seed 出来的非静息动作组可以在 working suite 中被删除、禁用或重写；
- 用户创建动作组不应长期只局限在自由活动家族，除非产品刻意限制某个阶段的入口；
- 动作组 `id` 与触发语义应解耦，不能继续默认把 `feedback-head-pat` 等同于“头部点击”。
- action editor / runtime 不应因为 suite provenance 是 `template-seeded` 就直接读取 System Suite Template 或走特殊消费路径。

### 2. Action Authoring Policy

是否可编辑、可删除、可选哪些模板，不应散落在 UI 或 runtime 里，而应由一层 authoring policy 统一计算。

建议长期形成类似下面的投影：

```ts
type ActionGroupAuthoringPolicy = {
  canEditAsset: boolean
  canEditDuration: boolean
  canEditTemplate: boolean
  canDelete: boolean
  canBindToTriggers: boolean
  templateCatalogScope: "fallback-only" | "compatible-runtime-templates" | "all-runtime-templates"
  protectedReason?: "idle-fallback"
}
```

默认规则应是：

- `idle`：不可删除，模板和兜底语义受保护；
- 非 `idle`：尽量可编辑、可删除、可绑定触发、可从更宽的运行时模板库选择；
- 若某个动作模板因为 motion contract 或安全原因不能适配，应由 template catalog / validator 给出结构化原因，而不是在 UI 里写死 slot 限制。

这层 policy 属于 action editor model / suite projection 边界，不属于 DOM 渲染层。

### 3. Trigger Binding Projection

触发映射应成为独立配置层，而不是由点击位置或 AI token 直接写死到动作组 id。

建议长期引入应用级触发 token，例如：

```ts
type PetTriggerToken =
  | "pet-click.head"
  | "pet-click.body"
  | "context-menu.feedback"
  | "scheduler.free-activity"
  | "ai.action.expression"
  | "ai.action.expression-singing"
  | "ai.action.expression-crying"
  | "ai.action.expression-angry"
  | "ai.action.expression-happy"
  | "ai.action.expression-sleepy"
  | "ai.action.expression-smug"
  | "ai.action.expression-confused"
  | "ai.expression.happy"
  | "ai.expression.shy"
```

触发绑定表达的是：

```ts
type PetTriggerBinding = {
  triggerToken: PetTriggerToken
  actionGroupId: string | null
}
```

其中：

- `actionGroupId: null` 表示这个触发无响应；
- 指向已删除或不可用动作组时，投影层应把它整理为无响应或 fallback；
- 默认绑定由系统模板在 seed / reset 时写入 working suite，之后应作为 suite-scoped fact 随套组保存和导出；
- 触发绑定属于 suite-scoped data，因为它决定“这只桌宠如何回应用户”。

AI trigger token 分两层：`ai.action.*` 表达模型明确给出的 action token，应允许用户按具体表情动作组改写或禁用；`ai.expression.*` 表达 emotion-only fallback，目前只稳定开放 `happy` / `shy` 两个情绪入口。`expression-smug` 暂不新增 `smug` emotion，只能通过 explicit `actionToken` 触发或绑定。

控制面只负责把用户操作翻译成触发 token，例如把点击区域翻译为 `pet-click.head` 或 `pet-click.body`。它不应直接决定最终动作组。

### 4. Runtime Action Plan

运行时不应消费持久化 JSON，也不应理解动作编辑 UI 表单。

应用状态层应先把当前 active suite 整理成 runtime-facing projection：

```ts
type PetRuntimeActionProjection = {
  idleActionGroup: ResolvedActionGroup
  actionGroups: ResolvedActionGroup[]
  triggerBindings: Record<PetTriggerToken, string | null>
  schedulerPools: Record<string, string[]>
}
```

运行时接到触发后，流程应是：

```text
Control Surface / AI / Scheduler
  -> PetTriggerToken or runtime intent
  -> projection resolves actionGroupId
  -> Scheduler checks timing / interrupt policy
  -> Orchestrator builds transition plan
  -> Runtime executes resolved visual + adapted template
```

如果任一步发现目标不可用：

- 用户点击类触发：无响应，保持当前态或回到静息；
- 自动调度类触发：跳过本轮，继续静息等待；
- AI / 外部 agent 触发：走 dispatcher 的拒绝、降级或 fallback emotion；
- 永远不应因为缺少非静息动作组而破坏静息 fallback。

## 动作模板适配边界

现有系统已经有 `adaptAppliedPetActionForMode()` 这类“把动作模板投影到目标 mode”的能力，但目前只在部分自由活动场景里开放。

若要支撑高自由编辑，长期应把动作模板选择改成“兼容性校验 + 适配”，而不是简单按 slot 硬过滤。

建议拆成两层：

### Template Catalog

模板目录负责列出可选项。

它可以包含：

- 所有 runtime-registered 动作模板；
- 模板的基础 slot / 原始语义；
- 播放类型；
- effect presets；
- 适配能力声明；
- 不可适配原因。

### Template Adapter

模板适配器负责把选中的模板安全投影到目标动作组。

它应保证：

- motion contract 通过校验；
- playback mode、duration、effect presets 能被 runtime 消费；
- 目标动作组的 visual slot 不被模板原始 slot 强行覆盖；
- 如果模板不可适配，返回结构化失败，而不是让 runtime 半执行。

这意味着“用户可以自由选择”不等于“运行时无条件接受任何字符串”。自由度应建立在可解释、可校验的适配层上。

## 删除和空态语义

非静息动作组可删除后，系统必须把空态当成合法状态。

长期规则：

- 删除动作组不应删除静息 fallback；
- 删除动作组后，引用它的触发绑定应投影为无响应或提示用户修复；
- 某个行为家族没有动作组时，该行为家族不参与自动调度；
- 右键菜单或点击触发找不到动作时，不进入错误态；
- AI / 外部 agent 请求不可用动作时，由 dispatcher 降级或拒绝。

这条规则很重要：它让“用户删空反馈动作组”成为可支持的自定义结果，而不是异常。

## 各层职责

### Preferences / App State

负责：

- 保存 suite-scoped action groups；
- 保存 suite-scoped trigger bindings；
- 从 System Suite Template seed / reset working suite，并在完成后把结果作为普通 suite fact 保存；
- sanitize / migrate 旧字段；
- 生成 runtime-facing projection；
- 处理删除动作组后的悬空引用。

不负责：

- 执行动作；
- 解释 DOM 事件；
- 解析 provider tool call。
- 让 action editor 或 runtime 直接消费 System Suite Template。

### Action Editor

负责：

- 展示动作组；
- 展示 authoring policy；
- 编辑非静息动作组的素材、时长、模板、触发绑定；
- 在动作组卡片上展示触发标签，并把点击、右键、调度与 AI 触发方式作为动作组自身的单一可编辑属性呈现；多入口复用留给后续复制动作组能力承接；
- 阻止用户删除或破坏静息 fallback；
- 对悬空触发绑定或不可适配模板给出可理解反馈。
- 在表面层把 template-seeded working suite 当作普通 active suite 编辑。

不负责：

- 直接操纵 runtime 内部状态；
- 把 UI 下拉框当作 runtime truth；
- 绕过 projection 写运行时配置。
- 把 System Suite Template 当作当前编辑对象。

### Control Surface

负责：

- 把用户输入转换为 trigger token；
- 打开控制台或相关编辑表面；
- 分发 runtime-facing command。

不负责：

- 直接把点击位置写死到动作组 id；
- 拥有触发绑定事实；
- 决定动作组是否存在。

### Scheduler / Dispatcher

负责：

- 检查触发时机、冷却、打断资格；
- 处理 AI / 外部 agent 的 allowlist、降级、拒绝；
- 在动作组不可用时安全跳过。

不负责：

- 保存用户编辑结果；
- 解析图片素材；
- 渲染动作卡片。

### Orchestrator / Runtime

负责：

- 消费已经整理好的 action projection；
- 根据 actionGroupId 生成 transition plan；
- 对 selected template 执行安全适配后的 runtime action；
- 缺少非静息动作组时保持静息或无响应。

不负责：

- 读取持久化 JSON；
- 知道控制台表单结构；
- 维护用户触发绑定编辑 UI。

## 迁移路径

建议按下面顺序落地：

1. 已落地：固定统一 suite surface：action editor / runtime 只消费 active `PetSuite` projection，System Suite Template 只用于 seed / reset。
2. 已落地：固定 `idle` fallback policy：只有静息不可删除，非静息动作组删除为空态必须安全。
3. 已落地：抽出 authoring policy：把可删、可编辑、模板选择范围从 UI 特判迁到模型投影。
4. 已落地首轮：引入 trigger token：先把头部 / 下半部分点击从固定 action id 改成默认 trigger binding。
5. 已落地首轮：把 trigger bindings 放入 suite-scoped data：随套组复制、导入、导出；默认绑定只在 seed / reset 时由系统模板生成。
6. 已落地：放宽非静息模板选择，用 runtime template catalog + adapter 替代 slot-only 下拉；运行时对所有非静息 selected template 走 adapter。
7. 已落地：扩展动作组创建，从只允许自由活动开放到更多非静息行为家族，并保留静息 fallback 不可新增。
8. 已落地首轮：给控制台补触发映射编辑入口，让用户能直接改当前 runtime 消费的点击 / 右键反馈触发。
9. 已落地：扩展 scheduler / AI trigger 的可视化编辑入口，并把模板适配结果整理为结构化成功 / 失败事实。

## 当前代码落点

当前方案已落地。已完成 suite-scoped trigger bindings、runtime trigger target projection、action authoring policy、非静息 runtime template catalog / adapter、更多行为家族创建入口、点击 / 右键 / scheduler / AI trigger 映射编辑 UI，以及结构化模板适配成功 / 失败结果。

- `src/state/pet-system-suite-template.ts`：System Suite Template Registry 与默认模板 seed/reset 来源；
- `src/state/pet-suite-policy.ts`：suite provenance、template-seeded 判断与 suite policy projection；
- `src/state/pet-trigger-bindings.ts`：suite-scoped trigger token、默认绑定、clone 与 sanitize；
- `src/state/pet-preferences-types.ts`：`PetPreferences` / `PetSuite` / `PetPortableSuite` 的 `triggerBindings` 字段；
- `src/state/pet-preferences-suite-library.ts`：默认 working suite seed、旧 `default-suite` provenance migration、suite library sanitize、portable suite sanitize 与 trigger binding 悬空引用整理；
- `src/state/pet-preferences-service-state.ts`：删除动作组时同步把指向该动作组的 trigger binding 整理为无响应；
- `src/suite/pet-action-editor-model.ts`：动作组定义、可删除保护、创建动作组、模板摘要投影、全非静息 runtime template catalog 消费与 `ActionGroupAuthoringPolicy`；
- `src/console/action-editor.ts`：动作编辑卡片、全模板选择、动作组列表、非静息创建入口与卡片内点击 / 右键 / scheduler / AI 触发方式编辑 UI；删除 / 模板控件已消费 authoring policy；
- `src/console/action-editor-panel.ts`：动作组卡片交互、触发来源 / 具体触发规则行和偏好写回；
- `src/console/action-editor-create-group-panel.ts`：当前用户创建非静息动作组入口；
- `src/runtime/pet-feedback-target.ts`：点击位置解析为 `pet-click.head` / `pet-click.body` trigger token；
- `src/pet-app/control-surface.ts`：主窗口用户输入入口，仍负责控制面事件和 runtime command 分发；
- `src/pet-app/runtime-projection.ts`：从 preferences / suite action groups / trigger bindings 投影到 runtime-facing 配置；保留 actionGroupId 与 actionToken，悬空或已删除目标会投影为无响应；
- `src/pet-app/runtime-preferences.ts`：偏好变化时同步 runtime trigger bindings；
- `src/runtime/pet-runtime-contract.ts`：runtime trigger binding target command 与可消费 token 类型；
- `src/runtime/pet-runtime.ts`：点击、context-menu feedback 与 scheduler free-activity 通过 runtime trigger bindings 解析目标动作组；目标为空或不可用时安全无响应；
- `src/runtime/pet-orchestrator.ts`：当前根据 intent 和 selected action template 组织 transition plan，进入非静息动作组时按 selected template 走 runtime adapter；
- `src/runtime/pet-applied-actions.ts`：当前动作模板 registry、runtime template catalog、slot-local 查询与结构化 template adaptation 结果；
- `src/runtime/pet-motion-contract.ts`：模板 motion contract 的 typed check 与原有 throw-style validator；
- `src/chat/pet-chat-action-runtime-adapter.ts`：AI explicit action token 到 `ai.action.*` trigger binding 的桥接，binding 为 `null` 时按用户禁用处理，并保留 `happy` / `shy` emotion-only trigger fallback；
- `src/ai/pet-action-dispatcher.ts`：AI 动作意图进入运行时前的 allowlist / fallback 边界。

## 维护检查点

更新本文档或实现相关能力时，至少要核对：

- action editor / runtime 是否仍只消费 active `PetSuite` projection，而不是直接消费 System Suite Template；
- template-seeded working suite 是否在表面层仍与 user/imported suite 使用同一套动作组形态；
- `idle` 是否仍不可删除，并且仍可作为系统 fallback；
- 非静息动作组删除后，点击、自动调度、AI 触发是否都能安全无响应或降级；
- 控制面是否仍只产生 trigger token，而不是重新写死 action group id；
- trigger bindings 是否属于 suite-scoped data，并随套组复制、导入、导出；
- action editor 是否通过 authoring policy 展示编辑能力，而不是散落 UI 特判；
- runtime 是否只消费 projection，不读取持久化 schema；
- template adapter 是否负责兼容性校验，而不是让任意字符串直接进入 runtime；
- 动作编辑 preview 是否仍对齐 projection 和 runtime truth。

## Related Docs

- `docs/architecture/state/default-suite-template-and-working-copy.done.md`
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/product/桌宠套组产品说明.md`
- `docs/product/动作编辑产品说明.md`
- `docs/product/桌宠编辑模型.md`
