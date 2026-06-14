# Action Group Data Model v2 Roadmap

> 状态：active
> 创建：2026-06-14
> 最近更新：2026-06-14
> 背景：动作组素材池 MVP 已完成，但当前底层仍是旧单图字段与 `actionGroupMaterialPools` 并存。下一阶段需要把“动作组拥有素材池”提升为 canonical suite data，避免多素材动作组长期依赖兼容投影。

## Problem

动作组素材池路线已经让产品能力从“替换当前图”升级为“一个动作组可以拥有多张候选素材”。当前实现能支撑 MVP，但数据模型仍然带着旧结构的历史形状：

- `appearanceSources` / `appearanceRefs` 仍按 `PetVisualSlot` 记录单张视觉素材。
- `createdActionGroups[].assetRef` / `imageSrc` 仍让用户新增动作组像是拥有一张当前图。
- `actionEditorActionGroupSettings` 保存时长和动作模板，和动作组本体分离。
- `actionGroupMaterialPools` 作为 suite-scoped 列表存在，但还不是动作组本体中的 canonical 字段。
- runtime / action editor read model 需要把旧单素材字段投影成素材池，再把素材池随机选择成单次运行时视觉。

这让当前代码里存在两套心智：

1. 产品和 UI 已经把动作组理解为“行为槽位 + 素材池 + 高级行为参数”。
2. 底层持久化仍然像“槽位单图 + 外挂素材池 + 分散设置”。

短期功能已经成立，但如果继续在这个结构上叠加 AI 批量 intake、Hatch 预置多候选、素材级权重、开放包 manifest v2 或未来可视化编辑器，后续会越来越难判断哪些字段才是事实来源。

## Goal

把动作组数据模型收束为：

> `PetSuite` 中的 action group 是 canonical authoring object；它直接拥有素材池和行为参数。旧单图字段只作为 legacy input / fallback / export compatibility，不再作为新写入主路径。

目标不是一次性删除所有旧字段，而是建立清晰迁移边界：

- 新保存路径优先写入 v2 action group data。
- 旧 preferences 和旧 `.zpet` 包仍可无迁移打开。
- 旧字段在 load / import 时投影为 v2 canonical action groups。
- runtime-facing projection 只消费统一 action group projection，不直接理解旧字段组合。
- package manifest 可以先保持 v1 兼容扩展，再根据开放格式路线决定是否升级 v2 manifest。

## Proposed Canonical Shape

第一阶段建议引入 suite-scoped canonical action group 结构。字段命名可在实现中按现有类型收敛，但语义应保持如下：

```ts
type PetSuiteActionGroupV2 = {
  id: string;
  stateGroupId: PetActionEditorStateGroupId;
  visualSlot: PetVisualSlot;
  name?: string;
  materialPool: PetActionGroupMaterialPoolV2;
  behavior: PetActionGroupBehaviorV2;
};

type PetActionGroupMaterialPoolV2 = {
  coverMaterialId?: string;
  materials: PetActionGroupMaterialV2[];
};

type PetActionGroupMaterialV2 = {
  id: string;
  assetRef: SuiteAssetRef;
  enabled: boolean;
  label?: string;
  weight?: number;
  tags?: string[];
};

type PetActionGroupBehaviorV2 = {
  durationMs: number;
  selectedAppliedActionId: string | null;
};
```

### Canonical Rules

- `actionGroup.id` 是动作组稳定主键；scheduler、trigger binding、action editor 和 runtime 都用它引用动作组。
- `material.id` 是素材池内稳定主键；封面、后续权重、标签、冷却、排序和批量编辑都引用它。
- `assetRef` 是唯一持久素材引用；不把 resolved URL、Vite URL、本机绝对路径或 data URL 当作 canonical suite fact。
- `coverMaterialId` 只影响 authoring / preview 展示；不等于运行时只使用这一张。
- `enabled` 决定素材是否参与运行时选择；MVP 仍是均匀随机，`weight` 仅作为后续扩展预留。
- `behavior` 承接动作组级时长和动作模板；素材级时长 / 模板不进入本轮。

## Legacy Compatibility

旧字段不能突然删除。它们应变成明确的 legacy 输入层：

- `appearanceRefs[slot]` / `appearanceSources[slot]`：没有 v2 素材池时，投影为该内置动作组的单素材池。
- `createdActionGroups[].assetRef` / `imageSrc`：没有 v2 素材池时，投影为该用户动作组的单素材池。
- `actionGroupMaterialPools`：作为 v1 material pool input，迁移或投影进 v2 action group 的 `materialPool`。
- `actionEditorActionGroupSettings`：投影进 v2 action group 的 `behavior`。
- `removedActionEditorActionGroupIds`、`triggerBindings`、`galleryItems`、`aiPersona` 等 suite-scoped 数据继续保持原职责，不被塞进动作组本体。

新写入策略建议分两段：

1. 双写期：保存 v2 action groups，同时继续写必要 v1 字段用于旧导出 / 回退。
2. 收口期：新 preferences / package 以 v2 为主，v1 字段只在 export compatibility 或 explicit downgrade 时产生。

## Runtime Boundary

runtime 不应直接读取 `appearanceRefs`、`appearanceSources`、`createdActionGroups[].assetRef` 或 `actionGroupMaterialPools` 的组合规则。

长期边界应是：

1. state / suite 层把当前 active suite 解析成 canonical action group projection。
2. asset resolver 把每个 material 的 `assetRef` 解析成 runtime-facing `src`。
3. runtime projection 过滤不可用动作组，并为触发绑定生成可用 action group set。
4. runtime 在动作组被触发后，从启用且可解析的 material 中选择一次素材。
5. renderer 和 image manager 只消费本次已解析的 visual snapshot。

这能保证“动作组选择”和“素材选择”继续分层，不让单张图片绕过动作组 contract 直接进入 scheduler。

## Package Format Direction

当前 `.zpet` v1 已支持 `actionGroupMaterialPools`。本路线不要求立即打破 v1，但需要把下一步选择说清楚：

- 短期：v1 manifest 继续读写 `actionGroupMaterialPools`，并允许内部 v2 canonical model 输出兼容字段。
- 中期：开放包格式路线评估 `version: 2`，把动作组本体、素材池和行为参数统一放进 manifest 的 canonical action groups。
- 长期：Hatch、Agent skill、社区脚本和未来桌宠实验室都生成同一套 canonical action group manifest，不再分别拼 `appearanceRefs` 和外部素材池。

无论是否升级 package version，导入边界仍必须保持：

- package refs 只指向包内 assets 或稳定 system asset id；
- 导入后 package refs 改写为 local user asset refs；
- 包内不携带 resolved URL、本机路径、临时 UI 状态或敏感凭据；
- 旧 v1 包继续可导入并投影到 v2 canonical model。

## Development Waves

### Wave 0: Contract And Current-State Audit

状态：pending。

- 在本路线中固定 v2 数据模型目标与 legacy 边界。
- 核对当前 `PetPreferences`、`PetSuite`、`PetPortableSuite`、package manifest、action editor model 和 runtime projection 的字段事实。
- 标记哪些架构文档需要在实现后回填，尤其是 `pet-action-group-contract`、`pet-suite-package-and-asset-store`、`preferences-state` 和开放包格式文档。
- 明确本轮不做素材级权重 UI、不做 AI 直接生图 intake、不做 Hatch 多候选预置。

### Wave 1: Canonical Projection Layer

状态：pending。

- 新增 v2 action group projection helper，把 active suite 的旧字段和 v1 素材池统一投影成 canonical action groups。
- 为内置动作组、用户新增动作组、旧单图字段、空素材池、禁用全部素材和缺失 asset ref 建立测试。
- 保持现有持久化不变，先让 action editor / runtime 可以消费统一 projection。
- 明确 `material.id` 生成策略，避免依赖数组 index 作为长期身份。

### Wave 2: Persistence And Editing Writes

状态：pending。

- 在 `PetSuite` / `PetPreferences` 中新增 v2 canonical action group storage。
- 动作编辑的素材池、恢复默认、启用 / 禁用、设置封面、时长和模板修改优先写入 v2 action groups。
- 保留 v1 双写或 compatibility projection，确保旧测试与旧包仍能工作。
- 为 load / save / sanitize / clone / suite switching / reset from template 增加回归测试。

### Wave 3: Runtime-Facing Projection Cleanup

状态：pending。

- 让 runtime projection 只接收 canonical action group projection。
- 把旧字段读取限制在 state / suite migration 或 compatibility helper 内。
- 确保非 `idle` 动作组只有存在可解析启用素材时才进入 runtime available set。
- 验证自由活动动作组选择和素材池随机选择仍然分层，且同一次动作播放期间素材稳定。

### Wave 4: Package Import / Export Compatibility

状态：pending。

- 导出时从 v2 canonical action groups 生成当前 v1 manifest 兼容字段。
- 导入 v1 manifest 时，把 `appearanceRefs`、`createdActionGroups` 和 `actionGroupMaterialPools` 合成为 v2 canonical suite data。
- 在 package review / success summary 中继续展示素材池数量。
- 评估是否需要单独开启 Open Zpet Format v2 路线；如果需要，本路线只完成内部 canonical 化，不直接切换公开格式主版本。

### Wave 5: Legacy Field De-emphasis

状态：pending。

- 把旧单图字段从新写入主路径降级为 legacy fallback。
- 清理 action editor model 中围绕 legacy single material 的命名，让兼容逻辑集中在少数 helper。
- 回填长期架构 / 产品文档，把“当前实现仍主要通过单素材字段”这类描述更新为新的当前事实。
- 迁移完成并验证后，将本文移动到 `docs/development/done/`，并更新 `docs/development/README.md`。

## Acceptance Criteria

- [ ] 新的 active suite canonical projection 可以表达内置动作组、用户动作组、素材池和动作组级行为参数。
- [ ] 素材池中的素材拥有稳定 material id，不再依赖数组 index 作为长期身份。
- [ ] 旧 preferences 无需用户手动迁移即可投影为 v2 action groups。
- [ ] 旧 `.zpet` v1 包可以导入，并完整恢复为 v2 canonical suite data。
- [ ] 新保存路径以 v2 action group data 为主，旧字段只作为兼容层或导出兼容产物。
- [ ] runtime projection 不直接组合旧单图字段，而是消费统一 action group projection。
- [ ] 动作组选择和素材选择仍是两层：scheduler / trigger 选择动作组，runtime 进入动作组后选择素材。
- [ ] `npm test` 和 `npm run build` 通过。
- [ ] 长期文档已回填，development README 已更新，本文完成后移入 `done/`。

## Non-Goals

- 不在本轮实现素材级权重 UI、冷却、标签管理或素材级时长。
- 不在本轮新增 AI 生图结果托盘或直接批量 intake。
- 不在本轮要求 Hatch package builder 直接生成多候选素材池。
- 不把 runtime 改成直接调度单张素材。
- 不删除旧字段导致现有用户数据或旧包失效。

## Open Questions

- v2 canonical action group storage 是否直接替换现有 `actionGroups` 字段，还是先新增 `actionGroupsV2` 并在稳定后改名？
- 双写期需要持续多久，是否需要显式 preferences schema version？
- package manifest 是否应在本路线内升级到 `version: 2`，还是交给 Open Zpet Format v2 独立路线？
- `material.id` 应使用 deterministic id、随机 id，还是基于 action group id + asset id 的稳定派生 id？
- 系统默认套组恢复默认时，应恢复完整默认素材池，还是继续允许只有单素材 fallback 的默认模板？
- `appearanceRefs` 在最终形态中是否完全保留为 portable package v1 compatibility 字段，还是仅保留在 legacy loader 内部？

## Related Roadmaps

- `done/2026-06-13-action-group-material-pool-roadmap.md`
- `2026-06-10-open-zpet-format-v1-migration-roadmap.md`
- `2026-06-13-action-editor-basic-advanced-split-roadmap.md`
- `2026-05-25-zpet-hatch-authoring-pipeline-roadmap.md`

## Related Files

- `src/state/pet-preferences-types.ts`
- `src/state/pet-preferences-sanitizers.ts`
- `src/state/pet-preferences-service-state.ts`
- `src/state/pet-preferences-suite-library.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/suite/pet-suite-asset-resolver.ts`
- `src/suite/pet-suite-package-manifest.ts`
- `src/suite/pet-suite-package-import.ts`
- `src/suite/pet-suite-package-export.ts`
- `src/pet-app/runtime-projection.ts`
- `src/runtime/pet-runtime.ts`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/architecture/assets/pet-suite-package-and-asset-store.done.md`
- `docs/product/开放桌宠包格式.md`
