# Pet Action Authoring Freedom

> 状态：done
> 维护人：qzq
> 最后更新：2026-12-31
> 更新触发：套组编辑权限、动作组归属、自由活动契约与运行时投影变化

## 职责

本文定义可编辑套组的动作编排范围，以及所有桌宠共用的 `PetSuite` 运行时投影。

对用户创建或导入的套组，动作编辑遵循以下规则。

- `静息状态组` 是系统 fallback，必须始终保留；
- 其他动作组应尽量允许用户重写、删改、重配；
- 用户不应被固定在“头部点击只能摸头、下半部分点击只能害羞”这类默认语义里；
- 删除或禁用某类动作组后，运行时应安全无响应或回到静息，而不是出错。

本文不定义具体 UI 布局，也不要求一次性实现所有高级编排能力。它定义的是后续实现时各层应如何拆职责。

应用以保留的本机 ID `default-suite` 标识内置小 Z。`createBuiltinPetSuite()` 提供本版官方动作、素材和触发绑定，应用更新后在同一身份上刷新。用户从官网导入小 Z 包时，每次获得独立的 `imported` 套组，可以分别修改动作。[应用内置默认桌宠边界](../state/builtin-default-pet.done.md)

自由活动使用中性 `free-activity` 视觉槽位和执行态。每个动作组提供自己的素材、`display.name/description`、模板与时长，`scheduler.free-activity` 按稳定组 ID 选择。用户套组可以有多个自由活动组，也可以保留空池。玩手机、吃冰棍等演出由小 Z 自己的动作组定义。普通导入接受 manifest v3 和 v4。旧槽位数据使用[离线一次性升级流程](../../ops/free-activity-upgrade.md)，旧组 ID 可作为不透明身份保留。

## 核心原则

### 1. Unified Suite Surface

内置小 Z 与用户新建、导入的桌宠共用动作组、触发路由、试演和运行时投影。写入权限分两层判断。

1. `projectPetSuitePolicy` 按本机套组 ID 计算 `canEdit`。内置小 Z 的动作蓝图可查看和试演。控制台只为可编辑套组挂载动作写入事件，偏好操作层对内置目标返回 `suite-protected`。
2. 在可编辑套组内，`PetActionGroupAuthoringPolicy` 决定每个动作组能改哪些字段。`system` 素材引用只描述素材来源。同名、同图和包内来源声明都不能赋予套组内置身份。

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

内置小 Z 使用这些触发映射。

- 头部点击默认触发摸头反馈；
- 下半部分点击默认触发害羞反馈；
- 空闲后默认进入自由活动动作组；
- AI 情绪默认映射到某些表情动作组。

通用触发默认值来自 `DEFAULT_PET_TRIGGER_BINDINGS`。内置小 Z 另将 `pet-hover` 绑定到 `xiaoz-hover`。运行时按当前套组的路由解析目标。

用户在自己的套组中可以重配触发目标。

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
- 动作组自身的来源标记，用于判断组级编辑能力

动作组的 `id` 与触发语义独立。例如 `feedback-head-pat` 是动作组 ID，`pet-click.head` 是触发入口。可编辑套组中，用户创建组与允许移除的预设组可以删除。动作组的来源、是否可移除和素材引用都不能越过套组本身的写入权限。

### 2. Action Authoring Policy

是否可编辑、可删除、可选哪些模板，不应散落在 UI 或 runtime 里，而应由一层 authoring policy 统一计算。

可编辑套组使用以下动作组策略。

```ts
type PetActionGroupAuthoringPolicy = {
  canEditAsset: boolean
  canEditDuration: boolean
  canEditTemplate: boolean
  canDelete: boolean
  canBindToTriggers: boolean
  templateCatalogScope: "fallback-only" | "compatible-runtime-templates" | "all-runtime-templates"
  protectedReason?: "idle-fallback"
}
```

可编辑套组内的字段权限如下。

- `idle` 可调整素材和时长，保留静息回退，禁止删除、改绑模板和触发器。
- 非 `idle` 动作组可编辑素材、时长、模板与触发，删除权限由 `canDelete` 决定。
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
- `actionRoutes` 保存套组自己的触发、选组和完成回落规则。旧套组缺少路由时，可从 V2 动作组和 `triggerBindings` 派生路由。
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
- 在偏好加载时刷新内置小 Z 的官方内容，按目标套组 ID 保护写入。
- sanitize / migrate 旧字段；
- 生成 runtime-facing projection；
- 处理删除动作组后的悬空引用。

不负责：

- 执行动作；
- 解释 DOM 事件；
- 解析 provider tool call。
- 向动作编辑或运行时暴露绕过 `PetSuite` 投影的写入路径。

### Action Editor

负责：

- 展示动作组；
- 展示 authoring policy；
- 编辑非静息动作组的素材、时长、模板、触发绑定；
- 在动作组卡片上展示触发标签，并把点击、右键、调度与 AI 触发方式作为动作组自身的单一可编辑属性呈现；多入口复用留给后续复制动作组能力承接；
- 阻止用户删除或破坏静息 fallback；
- 对悬空触发绑定或不可适配模板给出可理解反馈。
- 内置小 Z 的蓝图提供查看和试演，套组编辑入口由 `canEdit` 控制。

不负责：

- 直接操纵 runtime 内部状态；
- 把 UI 下拉框当作 runtime truth；
- 绕过 projection 写运行时配置。
- 修改内置小 Z 的动作、台词、描述、素材和触发配置。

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

1. 动作编辑与运行时统一读取当前 `PetSuite` 投影，套组写入先检查 `canEdit`，再应用动作组权限。
2. 所有套组保留 `idle` 回退。可编辑套组删空非静息动作组时，运行时能安全跳过。
3. 已落地：抽出 authoring policy：把可删、可编辑、模板选择范围从 UI 特判迁到模型投影。
4. 已落地首轮：引入 trigger token：先把头部 / 下半部分点击从固定 action id 改成默认 trigger binding。
5. 套组的触发配置随普通套组复制、导入和导出，运行时读取当前套组的投影。
6. 已落地：放宽非静息模板选择，用 runtime template catalog + adapter 替代 slot-only 下拉；运行时对所有非静息 selected template 走 adapter。
7. 已落地：扩展动作组创建，从只允许自由活动开放到更多非静息行为家族，并保留静息 fallback 不可新增。
8. 已落地首轮：给控制台补触发映射编辑入口，让用户能直接改当前 runtime 消费的点击 / 右键反馈触发。
9. 已落地：扩展 scheduler / AI trigger 的可视化编辑入口，并把模板适配结果整理为结构化成功 / 失败事实。

## 当前代码落点

当前方案已落地。已完成 suite-scoped trigger bindings、runtime trigger target projection、action authoring policy、非静息 runtime template catalog / adapter、更多行为家族创建入口、点击 / 右键 / scheduler / AI trigger 映射编辑 UI，以及结构化模板适配成功 / 失败结果。

- `src/suite/pet-system-suite-template.ts` 通过 `createBuiltinPetSuite()` 构造本版小 Z 的官方内容。
- `src/state/pet-preferences-builtin.ts` 更新内置内容缓存，并检测写入候选中对内置内容的修改。
- `src/suite/pet-suite-policy.ts` 按保留 ID 判定内置身份，投影套组操作权限。
- `src/suite/pet-trigger-bindings.ts`：suite-scoped trigger token、默认绑定、clone 与 sanitize；
- `src/state/pet-preferences-types.ts`：`PetPreferences` / `PetSuite` / `PetPortableSuite` 的 `triggerBindings` 字段；
- `src/suite/pet-suite-normalization.ts` 清洗用户套组，跳过保留 ID 并整理悬空触发目标。
- `src/state/pet-preferences-service-state.ts`：删除动作组时同步把指向该动作组的 trigger binding 整理为无响应；
- `src/suite/pet-action-editor-model.ts` 定义动作组、创建和删除条件、动作模板摘要及 `PetActionGroupAuthoringPolicy`。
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

- 内置小 Z 与普通套组是否共用当前 `PetSuite` 的动作组投影。
- 内置小 Z 是否支持查看和试演，针对官方动作内容的写入是否按套组 ID 拒绝，同名导入套组是否仍可独立编辑。
- `idle` 是否仍不可删除，并且仍可作为系统 fallback；
- 非静息动作组删除后，点击、自动调度、AI 触发是否都能安全无响应或降级；
- 控制面是否仍只产生 trigger token，而不是重新写死 action group id；
- trigger bindings 是否属于 suite-scoped data，并随套组复制、导入、导出；
- action editor 是否通过 authoring policy 展示编辑能力，而不是散落 UI 特判；
- runtime 是否只消费 projection，不读取持久化 schema；
- template adapter 是否负责兼容性校验，而不是让任意字符串直接进入 runtime；
- 动作编辑 preview 是否仍对齐 projection 和 runtime truth。

## Related Docs

- [应用内置默认桌宠边界](../state/builtin-default-pet.done.md)
- `docs/architecture/ai/ai-pet-action-intents.done.md`
- `docs/product/桌宠套组产品说明.md`
- `docs/product/动作编辑产品说明.md`
- `docs/product/桌宠编辑模型.md`
