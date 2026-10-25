# Action Group Material Pool Roadmap

> 状态：done
> 创建：2026-06-13
> 最近更新：2026-06-14
> 背景：动作编辑的长期价值不只是替换某一张动作图，而是让一个稳定动作组拥有多张可随机使用的动作素材，提升桌宠表现变化性。
> 收口：Wave 0-5 与 import / review polish 已完成；Wave 6 AI 生成结果 intake 按产品决策暂缓到 post-MVP，后续另开独立路线。

## Problem

当前动作编辑把动作组和素材基本处理成一对一关系：

- 一个内置动作组通过 `visualSlot` / `appearanceSources` 指向当前图片。
- 一个用户新增动作组通过 `createdActionGroups[].assetRef` / `imageSrc` 指向当前图片。
- 运行时触发动作组时，只能使用该动作组当前解析到的那一张表现素材。

这让“吃雪糕”这类动作很容易变成单一表现：即使 AI 生图一次产出了多张都很好看的雪糕图，用户最后也只能选一张作为当前素材。更进一步，“吃东西”这种行为槽位天然可以容纳吃雪糕、吃饼干、喝水、吃蛋糕等多种表现，但当前模型会迫使用户把它们拆成多个动作组，或反复替换当前图。

目标不是让普通用户理解行为调度，而是让用户在 Basic 入口里自然完成：

> 这个动作组会随机使用这些图片。

## Product Decision

动作编辑的长期基础层应从“替换当前图片”升级为“管理动作组素材池”。

### Basic Layer

默认入口面向大多数用户，核心任务是：

- 查看一个动作组是什么行为槽位，例如“吃东西”“摸头反馈”“开心表情”。
- 查看这个动作组当前启用了哪些动作素材。
- 添加多张动作素材到这个动作组。
- 删除、禁用或恢复某张动作素材。
- 设置一张封面 / 预览素材，用于卡片展示和 authoring 对照。
- 在运行时预期上理解：触发这个动作组时，会从启用素材里随机选择一张表现。

Basic layer 不要求用户理解：

- 动作组由哪个 trigger token 触发。
- 空闲调度、AI 表情入口或点击入口如何绑定。
- 每张素材是否有单独时长、权重或冷却。
- runtime template 如何将图片转成动作。

### Advanced Layer

高级层承接行为参数和细粒度控制：

- 动作组级时长。
- 动作组级动作模板。
- 动作组级触发绑定。
- 素材级启用 / 禁用。
- 后续素材级权重、出现倾向、冷却或标签。
- 后续批量调整一组动作组的模板、时长或触发策略。

第一阶段建议只实现动作组级素材池；素材级权重和时长先不进入 MVP。

## Terminology

- `动作组`：稳定行为槽位，例如“吃东西”“摸头反馈”“开心表情”。
- `动作素材`：动作组下可被使用的图片表现，例如“吃雪糕 A”“吃雪糕 B”“喝水”“吃饼干”。
- `素材池`：某个动作组拥有的一组候选动作素材。
- `启用素材`：运行时可以随机选中的素材。
- `封面素材`：动作编辑卡片默认展示的素材；不一定拥有更高运行时概率。
- `默认素材`：系统或套组作者为该动作组提供的原始素材。

内部仍可保留 `rest-popsicle` 这类稳定 id，但产品展示应尽量泛化为“吃东西”这类动作组名称。雪糕、饼干和喝水是素材表现，不应反过来把动作组锁死为“冰棍槽位”。

## User Stories

- 作为普通用户，我用 AI 生成了 4 张吃雪糕图，都很好看，我想全部塞进“吃东西”动作组里，让桌宠空闲时随机出现不同雪糕表现。
- 作为普通用户，我想把“喝水”和“吃饼干”也放进“吃东西”，而不是创建一堆我不理解触发规则的新动作组。
- 作为套组作者，我想给一个动作组预置多张候选素材，让导入者打开后就能看到这个动作组有变化性。
- 作为高级用户，我仍然想调“吃东西”这个动作组的时长、动作模板和触发方式，但这些不是普通入口的第一屏任务。

## Proposed UX

### Action Card Default State

动作组卡片默认展示：

- 动作组名称，例如“吃东西”。
- 一张封面预览。
- 素材数量摘要，例如“已启用 5 张素材”。
- 少量低噪声状态标签，例如“自由活动”“Custom”。
- 主操作：`管理素材`。
- 次操作：`恢复默认素材`，仅作用于该动作组素材池。

默认卡片不直接展示时长、动作模板和可编辑触发控件。

### Material Manager

从动作组卡片进入素材管理后，用户看到当前动作组的素材池：

- 素材网格：展示已加入该动作组的素材。
- 每张素材提供预览、启用 / 禁用、移出素材池。
- 支持设置封面素材。
- 支持添加素材：从当前套组图库空间、可用系统素材或新上传 / AI 生成结果加入。
- 如果素材池为空，展示空态并引导添加素材。

第一阶段可以复用现有轻量 picker，但语义从“选择后替换当前图”改为“选择后加入素材池或设为当前封面”。需要在 UI 上明确区分：

- `添加到素材池`：不移除已有素材。
- `设为封面`：只影响编辑卡片展示，不等于运行时只用这一张。
- `只使用这一张`：高级或危险操作，可把素材池收敛为单素材。

### Runtime Behavior

触发动作组时，运行时从该动作组的启用素材中选择一张素材：

- MVP 使用均匀随机。
- 如果没有启用素材，回退到默认素材或现有空态 / 降级规则。
- 如果动作组被删除或禁用，触发绑定继续按现有规则安全降级。
- 选择素材发生在动作组触发时，而不是调度器选择动作组之前。

这意味着空闲自由活动仍然先决定触发“吃东西”动作组；进入动作组后，再从“吃东西”的素材池中随机选择雪糕、喝水或饼干等表现。

## Data Model Direction

当前一对一字段仍需要兼容，但素材池应成为动作组表现素材的 first-class suite data。

建议新增 suite-scoped 结构：

```ts
type PetActionGroupMaterialPool = {
  actionGroupId: string;
  coverAssetRef: SuiteAssetRef | null;
  materialRefs: PetActionGroupMaterialRef[];
};

type PetActionGroupMaterialRef = {
  assetRef: SuiteAssetRef;
  enabled: boolean;
  label?: string;
};
```

### Compatibility

- 旧的 `appearanceSources` / `appearanceRefs` 可迁移或投影成单素材素材池。
- 旧的 `createdActionGroups[].assetRef` / `imageSrc` 可投影成用户动作组的单素材素材池。
- 没有素材池字段的旧 preferences 和 `.zpet` 包继续按当前单素材规则工作。
- 新写入时可以先双写一段时间：素材池作为主数据，旧字段作为 fallback / 导出兼容字段。

### Open Format

`.zpet` 导入导出需要打包素材池引用到的 assets：

- manifest 需要描述动作组素材池。
- package validator 需要校验 material refs 指向包内或可解析 asset。
- 导入 review 应显示动作组素材数量，避免用户误以为只导入了一张图。

## Development Waves

### Wave 0: Product Contract

状态：已完成，2026-06-13。长期产品与 runtime contract 已回填；后续进入 read model / projection 前仍需核对当前代码事实。

- 更新 `docs/product/动作编辑产品说明.md`：动作编辑 Basic 主任务从“替换素材”升级为“配置动作组素材池”。
- 更新 `docs/product/桌宠编辑模型.md`：动作组是一组行为槽位，素材池是动作组的表现集合。
- 更新 `docs/product/桌宠素材编辑流程.md`：把“替换当前图”扩展为“添加 / 管理动作素材”，保留单图替换作为兼容子流程。
- 更新 `docs/architecture/runtime/pet-action-group-contract.done.md`：明确动作组触发和素材选择是两层选择。

### Wave 1: Read Model And Single-Source Projection

状态：已完成，2026-06-14。`PetActionEditorActionGroup.materialPool` 已成为 action editor read model 的一等投影；旧单素材字段会被投影为只读 legacy 单素材池。

- 在 action editor model 中新增 material pool projection。
- 对没有素材池数据的动作组，从现有单素材字段投影出一个只读单素材池。
- 区分 `coverMaterial`、`enabledMaterials`、`usesLegacySingleMaterial`。
- 测试旧 preferences、默认套组、导入套组和用户新增动作组的投影兼容。

### Wave 2: Basic UI Material Pool Manager

状态：已完成，2026-06-14。动作卡片展示素材摘要与 `管理素材池` 入口；素材池子页支持从当前套组图库 / 系统素材加入、启用 / 禁用、移出、设置封面与恢复该动作组默认素材池。

- 动作卡片默认展示素材数量、封面预览和 `管理素材`。
- 新增动作组素材管理视图或子页。
- 从 picker 添加素材到素材池，不再默认替换已有素材。
- 支持启用 / 禁用、移出素材池、设置封面。
- 单素材旧动作组进入管理页时可继续添加更多素材；旧单图替换入口保留为兼容流程。

### Wave 3: Persistence And Import / Export

状态：已完成，2026-06-14。`PetPreferences` / `PetSuite` / `PetPortableSuite` 已持久化 `actionGroupMaterialPools`，包导入导出会打包素材池引用的 assets，并保持旧字段 fallback；导入 review / 成功摘要会显示包内动作组素材池数量，避免多素材池包被误解为单图导入。

- 在 `PetSuite` / `PetPortableSuite` 增加素材池字段。
- 保存素材池编辑结果。
- `.zpet` 导入导出打包素材池引用的 assets。
- package validation 覆盖素材池；导入 review / 成功摘要显示素材池数量。
- 明确旧字段 fallback 和新字段优先级。

### Wave 4: Runtime Random Material Selection

状态：已完成，2026-06-14。运行时进入动作组时会从启用素材中均匀随机选择一张，并在同一次动作播放期间保持稳定；无可用素材时继续走旧单素材 / 默认降级。

- 在动作组触发到 runtime action projection 时选择素材。
- MVP 使用均匀随机，并保证同一次动作播放期间素材稳定。
- 空素材池、禁用全部素材、asset 丢失时走现有安全降级。
- 为自由活动动作组增加覆盖：触发动作组选择和素材选择不可互相污染。

### Wave 5: Advanced Behavior Editor Alignment

状态：已完成，2026-06-14。动作卡片首屏聚焦封面、素材摘要和素材池管理；时长、动作模板、播放类型和触发绑定已迁入卡片内的高级参数折叠区。

- 把时长、动作模板、触发绑定迁入高级区或高级页。
- 保留动作组级参数，不在第一阶段引入素材级时长 / 模板。
- 后续评估素材级权重、冷却、标签和批量调参。

### Wave 6: AI Generation Intake

状态：deferred / post-MVP，2026-06-14 产品决策。当前素材池 MVP 以“当前套组图库 / 系统素材可加入素材池”为收口边界；AI 生图结果一旦进入当前套组图库即可被素材池管理器接收。仓库当前没有独立 AI 生图结果托盘或直接生图入口，因此直接生图 / 结果托盘 / Hatch 预置多素材候选不进入本轮 MVP。

Hatch 现有边界也不能直接替代这个入口：当前 package builder 只把 required active slot 写入 `appearanceRefs` / action groups，把 optional `gallery-candidate` 写入 `galleryItems`；它不写 `actionGroupMaterialPools`，App 入口也只通过 `.zpet` 导入链路消费 Hatch package，不读取 run folder 或 provider 结果。后续恢复本 wave 时需要另开路线并先确认产品方向：

- 动作编辑内新增 AI 生成结果托盘 / 批量 intake，把生成结果先安装为当前套组图库素材，再批量加入素材池。
- Hatch / authoring pipeline 在 `.zpet` manifest 中直接写入 `actionGroupMaterialPools`，把 profile 中的多候选素材预置到对应动作组素材池。

- AI 生图结果支持批量加入某个动作组素材池。
- 支持对一组生成图批量命名、筛选、启用和丢弃。
- Hatch / authoring pipeline 可以为某些动作组预置多素材候选。
- 生成失败或部分失败时，已成功素材仍可加入素材池。

## Acceptance Criteria

- [x] 一个动作组可以拥有多张启用素材。
- [x] 普通用户可以从动作组上下文添加多张图片，而不是只能替换当前图片。
- [x] 运行时触发该动作组时，会从启用素材中选择一张表现。
- [x] 旧 preferences 和旧 `.zpet` 包无需迁移即可继续工作。
- [x] 新 `.zpet` 包能携带动作组素材池并完整导入导出。
- [x] 默认动作编辑卡片不把触发 token、时长和动作模板作为首屏主任务。
- [x] “恢复默认”语义明确：清空该动作组素材池并恢复默认单素材 fallback，不影响其他动作组。
- [x] AI 生图结果批量加入素材池：MVP 决策为 deferred；当前已具备图库素材 intake 基础，直接生图 / 结果托盘 / Hatch 预置多候选另开 post-MVP 路线。

## Open Questions

- 素材池 MVP 是否需要素材级权重，还是均匀随机足够？
- 封面素材是否默认参与随机，还是允许“仅作封面不参与运行时”？
- `appearanceSources` 与素材池双写期要持续多久？
- 用户新增动作组的素材池是否必须至少一张启用素材才能保存？
- “添加素材”是否应允许直接调用 AI 生图，还是先进入独立 AI 生成结果托盘，或由 Hatch `.zpet` package 预置 `actionGroupMaterialPools`？
- 默认套组是否要立刻把 `rest-popsicle` 展示名泛化为“吃东西”？

## Related Roadmaps

- `2026-06-13-action-editor-basic-advanced-split-roadmap.md`
- `../../tasks/done/ZP-2026-0005-open-zpet-format-v1-migration-roadmap.md`
- `../../tasks/deferred/ZP-2026-0001-hatch-authoring-pipeline-roadmap.md`

## Related Files

- `src/suite/pet-action-editor-model.ts`
- `src/console/action-editor.ts`
- `src/console/action-editor-panel.ts`
- `src/state/pet-preferences-types.ts`
- `src/state/pet-trigger-bindings.ts`
- `src/asset-store/pet-appearance.ts`
- `src/asset-store/pet-bundled-assets.ts`
- `docs/product/动作编辑产品说明.md`
- `docs/product/桌宠编辑模型.md`
- `docs/product/桌宠素材编辑流程.md`
- `docs/product/开放桌宠包格式.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
