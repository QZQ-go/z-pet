ID: ZP-2026-0106
Kind: maintenance
Priority: P2
Title: 动作模板 V1 Registry 单一事实源迁移
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-05
Scope: action-template-registry, action-template-catalog, runtime-projection, migration, authoring
Source: user-confirmation-2026-10-05
Parent: ZP-2026-0010
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0101, ZP-2026-0102, ZP-2026-0103, ZP-2026-0104
Related: docs/tasks/doing/ZP-2026-0100-action-template-effect-viewer.md, docs/tasks/verifying/ZP-2026-0105-action-template-library-and-current-pet.md, docs/architecture/runtime/pet-action-motion-semantics.done.md, docs/architecture/runtime/pet-action-group-contract.done.md, docs/product/动作编辑产品说明.md

# 动作模板 V1 Registry 单一事实源迁移

## 当前交接摘要（2026-10-05）

本轮实现和验收已完成。内置模板已迁移到 `pet-action-template-builtin.ts` 的唯一 V1 来源，runtime、动作编辑、模板查看器、样式契约和 renderer fixture 已改为消费 registry projection；旧 catalog 仅保留 V1 单向兼容投影。迁移基线保持为 16 项（15 个动作定义 + `idle-baseline`），其中 11 个 runtime-registered 项和 4 个未注册诊断项。

已完成验证：`npx tsc --noEmit`、`npm test`（306 files / 3700 passed / 1 skipped）、`npm run build`、`npm run docs:check`、`git diff --check`；来源边界测试覆盖生产代码不得导入 legacy catalog，冻结 fixture 覆盖 ID、标签、槽位、preset、播放类型、周期和 registry metadata。动作模板页已在 WebView `1100×760`、`820×620`、`560×420` 三档完成回归，宽屏预览、中屏纵向布局和窄屏列表布局均可用且无页面级横向滚动。

调查基于 `d91c8db8`。当前迁移基线是：旧 catalog 有 15 个动作定义和 1 个 `idle-baseline` 系统基线；其中 11 个 builtin entry 允许 runtime 播放，4 个 canonical 动作定义保留为未注册 / 诊断项。这个数量只用于本次迁移的等价性基线，不限制以后经独立任务调整模板目录；实施前需核对届时 HEAD 与本基线的差异。

## 背景与问题

`src/runtime/pet-action-template-registry.ts` 已定义 `PetActionTemplateDefinitionV1`，也统一了 builtin、user、imported 模板的校验和查询入口。但当前内置数据流仍然是：

```text
pet-action-template-catalog.ts
  -> PET_ACTION_REVIEW_CANONICAL_ITEMS
  -> createDefinitionFromReviewItem()
  -> PetActionTemplateDefinitionV1 / registry entry
  -> runtime / editor / preview / viewer projection
```

这造成了几个长期问题：

- 内置模板的 ID、标签、基础槽位、effect preset、周期和播放类型仍在旧 `PetActionReviewDefinition` 形状中人工维护；V1 只是适配结果。
- `runtimeRegistered`、删除策略和 fallback anchor 从旧 canonical item 再次回填 registry entry，portable definition 和 registry metadata 的边界容易被误解。
- runtime、动作编辑模型、模板查看器和样式契约测试仍有直接读取旧 catalog 的路径；部分 user/imported V1 模板还要投影回旧 canonical shape 才能复用展示逻辑。
- `idle-baseline`、base slot / 默认素材目录和动作模板本体共存于同一个旧文件，后续再删重或改名时容易把模板事实、素材事实和系统兜底事实一起改动。

这不是重新设计动作模板，也不是继续删模板数量，而是把已经确认的 V1 结构真正提升为内置模板的唯一人工定义来源。

## 不可变的领域边界

“单一事实源”只针对动作模板本体，不能把所有动作相关信息塞进一个文件：

- `PetActionTemplateDefinitionV1` 唯一持有模板 `id`、`display`、`baseSlot`、`motion` 和 `notes`。
- `pet-motion-contract.ts` 继续是 8 个 `PetActionEffectPreset` 的语义、安全校验和 handoff 事实源。
- visual slot、默认素材和图片目录继续由 asset / appearance 相关模块负责，不迁入 portable template definition。
- `runtimeRegistered`、`source`、`deletable`、`isFallbackAnchor` 继续属于 registry entry 元数据，不写回 V1 portable definition。
- 动作组继续持有素材池、停留时长、触发、回落目标和 `selectedAppliedActionId`；模板不持有这些字段。
- 触发 token、AI action token 和动作组默认 / 共享映射继续由各自的 binding / runtime projection 模块负责。
- `idle-baseline` 继续以同一 V1 结构表达定义，`system-baseline` role 在 registry 元数据或派生层表达；它仍是诊断 / fallback 项，不被伪装成可播放模板，也不因迁移被删除。
- 保持 `schemaVersion: 1`、套组存储与 `.zpet` 版本边界，不重命名持久化引用字段 `selectedAppliedActionId`。本任务是内部源码迁移，不要求批量改写用户数据。

## 目标

完成后应满足：

1. 内置模板本体只在 V1 builtin definitions 中人工定义一次。
2. builtin、user、imported 模板通过同一个 registry / validator 查询、适配和报告错误。
3. runtime、蓝图 Inspector、动作模板页、隔离 preview、authoring preview、`.zpet` 导入导出都消费 V1 registry 投影。
4. 旧 catalog 最多作为旧数据迁移和历史诊断边界，不再作为生产模板事实源。
5. 迁移前后保持模板 ID、当前中文标签、默认动作映射、目标槽位适配、播放生命周期、节奏策略和 fallback 行为等价。

## 计划分步交付

### Phase A：冻结 V1 边界与迁移 fixture

- 固定 V1 字段的所有权，确认 `display`、`baseSlot`、`motion`、`timingPolicy` 和 `notes` 的语义不再依赖旧 catalog 字段名。
- 从当前 15 个动作定义 + `idle-baseline` 生成一份迁移基线 fixture，锁定 ID、标签、英文名、基础槽位、preset 顺序、播放类型、周期和 role 元数据。
- 单独整理 builtin registry metadata，明确 runtime registration、fallback anchor 和可删除性不属于 portable definition。
- 盘点所有旧 catalog 生产消费者和测试消费者，标出允许暂留的迁移 / 诊断边界。

### Phase B：建立唯一 builtin V1 来源

- 在 registry 所属模块建立 builtin V1 definitions；每个模板的 identity、display、baseSlot 和 motion 组合只保留一份手写定义。类型、静态 builtin 数据和 registry 查询可拆为单向依赖的模块，避免 builtin 数据反向导入 registry 实现形成循环；单一来源不等于单个大文件。
- 将 base slot / 默认素材目录从模板定义中拆成独立的 visual-slot 事实，模板只保留槽位引用。
- 将 `idle-baseline` 转为同一 V1 集合中的显式 role 投影，保留不可删除和 fallback anchor 语义。
- 用独立 metadata 表或构造器生成 registry entries，禁止从旧 canonical item 反查注册状态。
- 分类 `group`、`requiresNewArt` 等旧展示元数据逐项审计消费者：仍有用途的保留在非 portable 元数据层，无消费者的再删除；不能仅由 baseSlot 猜测并改变既有分类。迁移途中旧 catalog API 如仍有调用，只能从新的 V1 来源单向派生，不能留下第二份手写定义。
- 保留现有 runtime ID、用户可见标签和默认行为；不在本任务中顺便重命名或删除模板。

### Phase C：迁移所有生产消费者

- 迁移 `pet-applied-actions.ts` 的 builtin 读取、默认动作映射和跨槽位适配，使其只从 registry entry / V1 definition 获取模板本体。
- 迁移 `pet-action-editor-model.ts`、蓝图 workflow view model、`action-templates-view-model.ts` 和动作模板页，移除对旧 canonical definition 的生产依赖。
- 将 user/imported V1 模板的展示分组改为从 V1 `baseSlot` / registry metadata 派生，不再伪造旧 `PetActionReviewCanonicalItem` 作为第二事实源。
- 迁移 `PetAppliedPetAction`、preview session、新增动作预览和 runtime contract 检查；运行时 applied action 仍可作为派生投影存在，但不能反向补回模板本体事实，且目标动作组上下文与当前 live playback 规则必须不变。
- 迁移样式 / runtime motion 契约测试，使测试从 V1 builtin fixture 或 registry 查询预期，而不是直接枚举旧 catalog。

### Phase D：兼容读取、导入导出与退役边界

- 保留当前接受的历史模板 JSON 的单向迁移函数：旧字段在既有 sanitize / 导入边界转换为 V1，迁移保持幂等。模板定义版本与包格式版本分开，不恢复已经拒绝的旧 `.zpet` 格式，也不扩展现有导入范围。
- 省略 `timingPolicy` 的历史 user/imported 定义继续按 `uniform` 解释；builtin 显式使用 `preset`，不能因重写 registry 改变节奏。
- 缺失模板引用继续保留为诊断项；禁止因为 registry 重写而静默改用默认模板或另一个代表模板。
- 旧 adapter 只能被迁移、兼容导入和历史诊断调用；为暂留 adapter 增加 deprecated 注释和覆盖范围测试。
- 当所有生产消费者迁移并且兼容入口有独立覆盖后，删除旧 catalog 中的手写模板定义、运行时注册白名单和不再需要的反向转换。

### Phase E：收尾与长期事实回填

- 更新动作模板 motion semantics、动作组 contract、动作编辑产品说明和 0100 / 0105 的当前交接摘要，明确 V1 builtin source 与兼容 adapter 的边界。
- 为“禁止生产代码直接导入 legacy catalog”增加静态或结构测试，允许迁移边界保留明确白名单。
- 记录迁移前后 fixture 对照、旧包往返结果、失败诊断和回滚证据，再把任务移动到 `verifying`；只有完整验收通过后才进入 `done`。

## 验收标准

### 来源与消费

- 内置模板的 `id`、展示字段、基础槽位、motion preset、播放类型和周期在源码中只有一份人工定义。
- runtime、action editor、blueprint、template viewer、preview、authoring preview 和 package import/export 均通过 registry 查询 V1 definition；生产代码不直接依赖旧 catalog。
- 旧 `PetActionReviewCanonicalItem` 若暂留，只能作为迁移 / 诊断派生结构，不能反向定义 V1 或驱动生产 runtime。
- builtin、user、imported 三类模板使用同一 validator、target-slot adaptation 和结构化失败原因。

### 行为兼容

- 迁移基线中的 builtin ID、11 个 runtime-registered 项、4 个未注册诊断项和 `idle-baseline` role 均保持可解释；未来目录变化另立任务。
- 默认动作映射、共享代表模板和跨槽位适配结果不变；动作组仍只保存模板引用和自身行为字段。
- `preset` / `uniform` timing policy、`feedback-head-pat` 的 live loop 规则、working once 的完成预算、`soft-breath` 的运行时“静息”标签投影、目标动作组素材上下文、性能 profile、idle fallback、显式空素材池和缺失引用诊断均通过回归矩阵。
- 复制、套组切换、受支持包格式的 `.zpet` 往返、历史模板 JSON 迁移和损坏数据恢复不会产生悬空引用、静默替换或重复迁移副作用。未知版本、非法定义、重复 ID 和内置 ID 冲突继续在写入素材前拒绝。

### 工程门禁

- 相关 unit / contract / package tests 通过。
- `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check` 通过。
- 如迁移触及模板页或 Inspector，按 UI contract 在 `1100×760`、`820×620`、`560×420` 做 WebView 回归；DComp 不作为默认门禁。

## 非目标

- 不在本任务中重新设计动作组、触发 token、AI action token 或蓝图信息架构。
- 不因为单源迁移而继续删减、重命名、合并或新增动作模板。
- 不修改 8 个 motion preset 的语义、CSS 动画或渲染后端。
- 不建立全局模板市场、独立模板包、参数化 preset 或新的用户编辑入口。
- 不把 registry metadata、素材目录、动作组停留 / 触发 / 回落字段塞入 portable V1 definition。
- 不强制立即删除旧 adapter；只有所有生产消费者迁移并有兼容覆盖后才退役。

## 风险与回滚

### 风险

- 直接删除旧 catalog 可能漏掉 CSS 契约测试、历史包迁移或诊断路径，导致构建通过但旧数据无法解释。
- 把 registry entry metadata 写入 V1 会污染导出格式，使 builtin 与 user/imported 生命周期混在一起。
- 迁移默认映射时改变 `preset` / `uniform` 或目标槽位 live playback，会复现 0102 已修复的预览与 runtime 漂移。
- 把旧 canonical 全集直接改成 runtime 可播放集合，会丢失缺失引用诊断和 `idle-baseline` fallback 语义。

### 回滚

- 按阶段形成可回退的提交。Phase B 切换来源后，暂留的生产兼容方向只能是 V1 → 旧消费结构；外部历史 JSON → V1 属于独立数据兼容入口，两者不能混用。
- 若受支持包往返、节奏、fallback 或运行时对照失败，回退该阶段代码到上一个通过验证的版本。需要恢复旧 catalog 来源时通过 Git 回退完成，不在运行中保留两套可切换的手写模板定义。
- 回滚不得删除或重写现有套组的 `selectedAppliedActionId`、`actionTemplates` 或历史包内容；必要时只回退代码读取路径。

## 长期结论回填

完成后应更新：

- `docs/architecture/runtime/pet-action-motion-semantics.done.md`：将 V1 builtin definitions 明确为唯一内置模板事实源，并说明旧 catalog 仅为兼容迁移边界。
- `docs/architecture/runtime/pet-action-group-contract.done.md`：确认动作组引用 registry 模板 ID，registry metadata 不进入动作组或 portable definition。
- `docs/architecture/runtime/pet-action-handoff-stability.done.md`：更新模板字段来源，保留既有 handoff 与完成计时契约。
- `docs/product/动作编辑产品说明.md`：保持蓝图为唯一写入入口，模板页只读消费 registry。
- `docs/tasks/doing/ZP-2026-0100-action-template-effect-viewer.md` 与 `docs/tasks/verifying/ZP-2026-0105-action-template-library-and-current-pet.md`：补充迁移后的消费边界和验证证据。

## 主要代码入口

- `src/runtime/pet-action-template-registry.ts`
- `src/runtime/pet-action-template-catalog.ts`
- `src/runtime/pet-motion-contract.ts`
- `src/runtime/pet-applied-actions.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/console/action-templates-view-model.ts`
- `src/runtime/action-preview-session.ts`
- `src/runtime/action-preview-session.test.ts`
- `src/playground/pet-action-workflow-preview.test.ts`
- `src/console/action-editor-custom-group-form.ts`
- `src/state/pet-preferences-suite-library.ts`
- `src/suite/pet-suite-package-manifest.ts`
- `src/suite/pet-action-template-package.test.ts`
- `src/state/pet-action-template-persistence.test.ts`
- `src/styles-contract-test-helper.ts`
- `src/styles-runtime-motion.test.ts`
- `src/runtime/pet-action-template-registry.test.ts`
- `src/runtime/pet-applied-actions.test.ts`
- `src/console/action-templates-view-model.test.ts`
- `src/console/action-templates-page.test.ts`

## 证据与回执

本任务创建时的调查依据：

- `docs/architecture/runtime/pet-action-motion-semantics.done.md` 的 V1 registry 章节
- `docs/architecture/runtime/pet-action-group-contract.done.md` 的模板引用边界
- `docs/tasks/done/ZP-2026-0101-action-template-definition-and-authoring.md` 至 `ZP-2026-0104-action-template-visual-family-convergence.md`
- `docs/tasks/doing/ZP-2026-0100-action-template-effect-viewer.md`
- `docs/tasks/verifying/ZP-2026-0105-action-template-library-and-current-pet.md`
- `docs/records/2026/2026-10/2026-10-05.md` 的当前模板收敛基线

本文件保留迁移计划与最终验收回执，任务已完成并归档到 `done/`。
