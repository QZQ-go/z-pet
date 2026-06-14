# Action Editor Basic / Advanced Split Roadmap

> 状态：done
> 创建：2026-06-13
> 最近更新：2026-06-14
> 背景：动作编辑主表面暴露了过多底层行为参数，普通用户只想配置动作组素材时需要面对时长、模板和触发映射。
> 定位：本文只处理 Basic / Advanced 信息架构拆分；动作组一对多素材池由 `2026-06-13-action-group-material-pool-roadmap.md` 作为已收口主路线追溯。
> 收口：Wave 0-4 已完成；动作卡片默认层聚焦预览、素材摘要与素材池管理，高级行为参数折叠到卡片内高级区，长期产品 / runtime contract 已回填。

## Problem

当前动作编辑已经具备很强的 authoring 能力，但它把几类不同心智的内容放在同一张动作组卡片里：

- 表现素材：动作组当前使用哪张图片。
- 表现参数：动作组停留多久、使用哪个动作模板、播放类型是什么。
- 触发映射：点击、空闲调度、AI 情绪等入口如何绑定到动作组。
- 系统摘要：状态组、触发标签、运行时模板摘要、默认 / 自定义状态。

这导致普通用户进入动作编辑时，会把“配置动作素材”误解成“编辑行为系统”。以自由活动里的 `rest-popsicle` 为例，用户的真实目标可能是把“吃冰棍”这类槽位扩展成“喝水、吃饼干、吃蛋糕”等素材表现；底层仍由空闲后的随机自由活动机制选择是否触发，不需要用户先理解 `scheduler.free-activity`、持续时长、动作模板和回退规则。

本文不把“多素材随机表现”当成附属优化。它是动作编辑 Basic 层的目标形态，单独由素材池路线图定义数据结构、运行时选择和导入导出边界。本文负责确保这些素材能力不会继续和高级行为参数挤在同一张卡片里。

## Original Code Facts

当前相关实现集中在：

- `src/suite/pet-action-editor-model.ts`
  - 内置动作组定义包含 `id`、`behaviorState`、`visualSlot`、用户可读名称、状态组文案和规则摘要。
  - `PetActionGroupSetting` 保存 `durationMs` 与 `selectedAppliedActionId`。
  - `PetActionEditorActionGroupEditableProjection` 把 `durationMs`、`selectedAppliedActionId`、`imageSrc` 和 `isCustomized` 聚合为同一层 editable projection。
- `src/console/action-editor.ts`
  - `renderActionEditorActionCardList()` 在每张动作组卡片里同时渲染预览 / 换图、停留时长、动作模板、触发方式和播放类型。
  - `formatActionEditorActionSummaryMeta()` 当前输出 `时长 · 当前模板摘要 · Default/Custom`。
  - `renderActionEditorTriggerField()` 把触发方式作为动作卡片里的可编辑 fieldset。
- `src/console/action-editor-panel.ts`
  - 卡片交互同时处理图片替换、时长保存、模板保存和触发映射保存。
  - `persistTriggerRule()` 直接写入 suite-scoped `triggerBindings`。
- `src/state/pet-preferences-types.ts`
  - `PetSuite` / `PetPortableSuite` 保存 `actionEditorActionGroupSettings`、`actionGroups`、`createdActionGroups` 和 `triggerBindings`。
- `src/state/pet-trigger-bindings.ts`
  - 触发绑定已经是独立的 suite-scoped fact；默认值包括用户点击、空闲自由活动、AI 表情和思考状态。

这说明数据层已经具备拆分基础：触发映射不是必须和素材编辑绑定在同一个 UI 表单里。短期可以优先调整产品与 UI 投影，不需要立即迁移持久化 schema。

## Product Decision

动作编辑应拆成两层：

### Basic Layer

默认入口面向大多数用户，只回答：

- 这是什么动作组。
- 触发这组动作时会使用哪些动作素材。
- 这个动作组当前有多少启用素材，以及卡片封面是哪张。
- 如何管理素材池、恢复默认素材或进入轻量图片选择器。
- 当前动作组是否未配置素材。

Basic layer 不默认展示或编辑：

- 触发条件、触发 token、触发来源。
- 触发概率、随机池、冷却、打断规则。
- 停留时长。
- 动作模板和播放类型。
- scheduler delay / jitter 等底层节奏。

### Advanced Layer

高级层承接进阶用户和维护者需求，默认折叠或进入独立高级页：

- 停留时长。
- 动作模板。
- 播放类型摘要。
- 触发方式 / trigger binding。
- 未来的行为倾向、权重、冷却、是否参与随机池。
- 调试型规则摘要，例如“空闲后触发，随机选择动作组，再回到静息态”。

Advanced layer 是“调行为表现参数”，不是普通用户的首屏主任务。

## Recommended Terminology

为了减少底层味道，Basic layer 中建议区分：

- `动作组`：稳定行为槽位，例如“吃东西”“摸头反馈”“开心表情”。
- `动作素材`：该槽位可使用的图片表现，例如“吃冰棍”“喝水”“吃饼干”。
- `当前使用`：这个动作组目前绑定的素材。
- `候选素材`：当前套组图库里适合继续替换的素材。

`rest-popsicle` 这类内部命名可以继续存在，但 UI 不必把用户绑定在“冰棍”这个具体物品上。它可以显示为更泛化的“吃东西动作组”或“自由活动：吃东西”，并把冰棍、喝水、饼干理解为这个动作组的素材表现。

## Proposed UX

### Action Card Default State

默认卡片只保留：

- 预览图。
- 动作组名称。
- 一行轻量状态标签，例如状态组和素材状态。
- `更换图片` / `恢复默认`。
- 可选的“管理素材”或“添加素材”入口。

触发标签可以保留为只读、低噪声摘要，但不应在默认卡片里直接出现触发编辑控件。更好的表达是：

- 普通模式：显示“自由活动”“用户反馈”“表情”等人类可懂类别。
- 高级模式：显示具体 `pet-click.head`、`scheduler.free-activity`、`ai.action.expression-*`。

### Advanced Disclosure

每张卡片可以有一个 `高级设置` 折叠区，或列表顶部有 `显示高级参数` 开关。第一波建议使用卡片内折叠区，改动最小：

- 把当前 `停留时长`、`动作模板`、`触发方式`、`播放类型` 移入折叠区。
- 保留现有保存逻辑和数据结构。
- 默认折叠；展开状态属于 local UI state，不进入 `.zpet`。

### Picker Flow

现有轻量图片选择器方向正确，应继续保持：

- 从动作组上下文进入。
- 只展示当前套组图库空间 + 可用系统素材。
- 点击素材后立即应用。
- 返回后回到动作组列表。

后续可以在 picker 中加入“添加到这个动作组的候选素材”的概念，但不要让用户进入全局素材管理心智。

## Data Model Direction

短期不改 schema：

- `appearanceRefs` / `appearanceSources` 继续表达内置动作组的素材绑定。
- `createdActionGroups[].assetRef` / `imageSrc` 继续表达用户动作组素材绑定。
- `actionEditorActionGroupSettings` 继续保存 `durationMs` 和 `selectedAppliedActionId`。
- `triggerBindings` 继续保存 suite-scoped 触发映射。

动作组一对多素材池需要新增 first-class suite data，不在本文展开。主路线见 `2026-06-13-action-group-material-pool-roadmap.md`，本文只保留信息架构拆分所需的兼容前提。

素材池方向的最小形态类似：

```ts
type PetActionGroupMaterialBinding = {
  actionGroupId: string;
  primaryAssetRef: SuiteAssetRef | null;
  candidateAssetRefs: SuiteAssetRef[];
};
```

具体字段、兼容策略、runtime 随机选择和 `.zpet` 打包规则以素材池路线图为准。

## Development Waves

### Wave 0: Product And Contract Cleanup

状态：已完成，2026-06-13。产品文档已明确 Basic 素材池管理与 Advanced 行为参数拆分，runtime contract 已补充投影边界。

- 更新 `docs/product/动作编辑产品说明.md`，把“当前稳定开放”改成基础层与高级层。
- 更新 `docs/product/桌宠编辑模型.md`，明确普通用户优先管理动作素材池，高级参数后置。
- 更新 `docs/architecture/runtime/pet-action-group-contract.done.md`，把 “current editable projection” 拆成 basic projection 与 advanced projection。
- 与 `2026-06-13-action-group-material-pool-roadmap.md` 对齐：Basic 层目标形态是素材池，不是单图替换。

### Wave 1: UI Split Without Schema Migration

状态：已完成，2026-06-14。动作卡片默认层已收敛到预览、低噪声标签、素材摘要、`更换图片`、`管理素材池` 和 `恢复默认`；时长、动作模板、触发方式与播放类型已进入 `<details data-action-editor-advanced>`。

- 在 `ActionEditorPanelState` 增加高级展开状态，例如 `expandedAdvancedActionGroupIds` 或全局 `showAdvancedActionControls`。
- 调整 `renderActionEditorActionCardList()`：
  - 默认卡片只渲染图片预览、换图 / 恢复默认、名称和低噪声标签。
  - 将 `duration`、`action template`、`trigger field`、`playback` 移入 `<details data-action-editor-advanced>`。
  - `formatActionEditorActionSummaryMeta()` 默认不再把时长和模板塞进主摘要；高级区内保留。
- 保留 `data-action-editor-duration`、`data-action-editor-action-template`、`data-action-editor-trigger-*` 等测试选择器，但它们只在高级区中出现。

### Wave 2: Tests And Copy

状态：已完成，2026-06-14。动作卡片、时长 / 模板、触发绑定和样式契约测试已覆盖高级折叠区中的行为参数；主摘要已降噪为状态组与素材状态，高级摘要继续承接时长和模板信息。

- 更新 `src/console/action-editor-card.test.ts`：
  - 默认卡片应能找到换图入口。
  - 默认卡片不直接显示触发 fieldset、时长 slider、模板 select。
  - 展开高级区后这些控件存在且可保存。
- 更新 `src/console/action-editor-duration-template.test.ts` 和 `src/console/action-editor-panel.test.ts`，必要时先展开高级区再测试时长、模板和触发映射。
- 更新 `src/styles-action-editor.test.ts`，为高级折叠区补低噪声样式契约。

### Wave 3: Material-Centric Enhancements

状态：已完成 / 部分产品决策保留，2026-06-14。动作编辑主文案已转向动作组与动作素材池；`rest-popsicle` 泛化命名和新增动作组表单分层仍保留为后续小 polish，不再阻塞本路线收口。

- 将部分 UI 文案从“slot / rest-popsicle”转为“动作组 / 动作素材”。
- 对自由活动食物类动作组评估是否泛化命名，例如把“冰棍动作组”产品展示为“吃东西动作组”。
- 评估新增动作组表单是否也拆为基础字段和高级字段：基础先填名称与图片，高级再选状态组、基准槽位、模板、时长。

### Wave 4: Material Pool Integration

状态：已完成，2026-06-14。素材池主路线已落地 read model、管理 UI、持久化、导入导出与运行时随机选择；本文信息架构拆分已与素材池默认卡片对齐。

对接素材池主路线，而不是在本文内重新定义多素材能力：

- 默认卡片展示素材数量和素材池状态。
- `管理素材` 入口跳转到素材池管理视图。
- 高级区继续只承接动作组级时长、模板、触发绑定等行为参数。
- 确保单素材 legacy projection 与多素材池 projection 在 Basic 卡片里表达一致。

## Acceptance Criteria

- [x] 在 legacy 单素材阶段，普通用户进入动作编辑，首屏主要任务是选择动作组并替换 / 恢复图片。
- [x] 素材池路线落地后，首屏主要任务升级为选择动作组并管理 / 恢复动作素材池。
- [x] 默认卡片不出现可编辑触发控件、时长 slider、动作模板 select。
- [x] 高级用户仍可通过明确的高级入口调整时长、模板和触发映射。
- [x] 现有 preferences 和 `.zpet` 包无需迁移即可继续工作。
- [x] 非默认 / 导入套组的未配置素材仍显示空态，不借用默认角色素材。
- [x] 删除或禁用非静息动作组后，触发绑定仍按现有投影安全降级。

## Open Questions

- Basic layer 是否应该允许“添加动作组”，还是只允许“添加素材候选”？当前产品继续允许受控新增动作组，素材池管理是普通路径。
- “冰棍动作组”是否立即改名为“吃东西动作组”，还是先保留内部名、只改展示名？当前不阻塞本路线，后续按文案 polish 处理。
- 高级入口是每张卡片一个折叠区，还是页面级“高级模式”开关？当前实现选择每张卡片一个折叠区。
- 触发绑定是否应该完全移到独立“高级行为”页面，而不是留在动作卡片里？当前保留在卡片高级区，未来如行为 authoring 复杂化再独立评估。
- 本文第一波 UI 拆分是否应等待素材池 read model，还是先以 legacy 单素材 projection 落地？已与素材池 read model 一起落地并收口。

## Related Files

- `docs/development/done/2026-06-13-action-group-material-pool-roadmap.md`
- `src/suite/pet-action-editor-model.ts`
- `src/console/action-editor.ts`
- `src/console/action-editor-panel.ts`
- `src/state/pet-preferences-types.ts`
- `src/state/pet-trigger-bindings.ts`
- `docs/product/动作编辑产品说明.md`
- `docs/product/桌宠编辑模型.md`
- `docs/product/桌宠素材编辑流程.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/architecture/state/scheduler-config-and-action-duration.done.md`
