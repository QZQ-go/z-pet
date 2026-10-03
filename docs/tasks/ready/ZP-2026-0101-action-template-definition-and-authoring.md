ID: ZP-2026-0101
Kind: feature
Priority: P1
Title: 动作模板数据结构与用户创作能力
Owner: qzq
Created: 2026-10-03
Updated: 2026-10-03
Scope: action-template-schema, action-template-registry, action-template-authoring, import-export, runtime-validation
Source: user-confirmation-2026-10-03
Parent: ZP-2026-0010
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/tasks/doing/ZP-2026-0100-action-template-effect-viewer.md, docs/architecture/runtime/pet-action-group-contract.done.md, docs/architecture/runtime/pet-action-motion-semantics.done.md, docs/architecture/runtime/pet-action-authoring-freedom.done.md, docs/product/动作编辑产品说明.md

# 动作模板数据结构与用户创作能力

## 目标

为 z-pet 建立正式的、可序列化的动作模板定义，使用户以后可以基于已有 motion preset 组合和制作可复用的动作模板，并让动作模板能够被套组、蓝图、预览和 runtime 共同消费。

本任务首版只支持**组合现有安全 motion preset**。它不开放任意 CSS / JavaScript 动画，也不把动作模板展览页变成编辑器。动作模板展览页继续保持只读理解与试演；正式创作入口仍在交互蓝图及其内部编辑流程。

## 当前交接摘要（2026-10-03）

- 当前事实：内置动作模板主要由 `src/runtime/pet-action-template-catalog.ts` 的 `PetActionReviewDefinition` / `PetActionReviewCanonicalItem` 表达；motion token 与 handoff / layer / once 安全校验由 `src/runtime/pet-motion-contract.ts` 表达。
- 当前事实：`PetSuiteActionGroupV2.behavior.motion.selectedAppliedActionId` 只保存动作组选择的模板 ID；动作组自己拥有触发、停留时长、素材池与回落语义。
- 当前事实：`ZP-2026-0100` 已完成只读动作模板展览页和共享预览内核，但没有用户模板定义、模板 registry 或模板导入导出能力。
- 本任务判断：用户组合现有 preset 制作模板的能力值得建立；任意 CSS / JS 动画插件属于另一项高复杂度工作，不纳入本任务。
- 下一步：先完成 schema、registry、validator、版本迁移和 import/export 边界，再评估创作 UI 与模板包格式。

## 设计边界

动作模板与动作组必须保持分离：

- **动作模板**回答“这段动作怎么动”，包括动作身份、基础姿态语义、motion preset 组合、播放类型和运动周期。
- **动作组**回答“什么时候动、使用哪组素材、动多久、结束后去哪”，包括 trigger、duration、material pool 和 return target。
- **runtime applied action** 是模板经过兼容性检查和目标 mode 适配后的运行时投影，不是新的模板事实源。
- **展示摘要**只能从上述事实派生，不能反向定义模板 contract。

建议的首版 canonical 定义形状：

```ts
type PetActionTemplateDefinitionV1 = {
  schemaVersion: 1;
  id: string;
  display: {
    label: string;
    englishName?: string;
    description?: string;
  };
  baseSlot: PetVisualSlot;
  motion: {
    effectPresets: PetActionEffectPreset[];
    playbackType: 'once' | 'loop';
    motionCycleMs: number;
  };
  notes?: string;
};
```

`runtimeRegistered`、compatibility result、是否可删除、fallback role、来源和 authoring policy 应属于 registry / projection 层；动作组停留时间不能写入模板的 `motionCycleMs`。

## 计划分步交付

### Phase A：schema 与事实源收敛

- 评估是否将现有 `PetActionReviewDefinition` 提升为公开的 `PetActionTemplateDefinitionV1`，或提供无重复字段的适配层。
- 固化 `schemaVersion`、稳定 ID、display、base slot、motion preset、播放类型和运动周期的含义。
- 明确内置、用户创建、导入模板的 ID namespace、来源和生命周期。
- 明确模板引用缺失、删除、复制套组和跨版本迁移规则。
- 不改变当前 runtime motion contract，不从 CSS 数值反推模板字段。

### Phase B：registry、validator 与 runtime adapter

- 建立模板 registry，同时提供 built-in / user / imported 三类来源的统一查询接口。
- 将现有内置 catalog 接入 registry，保持旧 action ID、默认模板和 fallback 语义兼容。
- 为模板提供结构化校验结果：缺失 preset、once 不安全、handoff metadata 缺失、运动周期不足、目标 slot 不兼容等。
- 复用 `adaptAppliedPetActionForMode()` 和现有 motion contract，禁止任意字符串直接进入 runtime。
- 让动作模板查看器、蓝图 Inspector、动作编辑 preview 和 runtime 读取同一 registry 事实。

### Phase C：持久化、导入导出与迁移

- 确定用户模板存放位置：套组内嵌、独立模板库，或带依赖声明的模板包。
- 为模板定义增加 sanitize、版本迁移和 ID 冲突处理。
- 导出时保留模板定义及其引用关系；导入时验证 preset 能力、素材引用和 runtime 兼容性。
- 模板缺失或不可用时，动作组安全显示不可用状态，不静默替换成无关模板。
- 处理被动作组引用的模板删除、复制套组和旧版本回滚。

### Phase D：用户创作入口

- 在交互蓝图的动作编辑子流程中增加“创建 / 复制动作模板”入口。
- 首版只允许选择已有 effect preset、调整允许范围内的播放类型与运动周期、填写名称和描述。
- 复用动作模板展览页的预览 session；保存前后均通过同一 validator。
- 动作模板展览页保持只读，不增加“应用此模板”或独立创作一级入口。

### Phase E：模板包与后续能力评估

- 根据实际使用决定是否形成独立模板包格式、模板库和分享入口。
- 若需要更细的动作控制，再单独设计参数化 preset；参数必须有范围、默认值、迁移规则和 runtime 性能边界。
- 任意 CSS / JavaScript 动画、外部插件和新 runtime motion primitive 不在本任务内，另立架构与安全项目。

## 验收标准

- 内置模板和用户模板通过同一个 schema / registry 查询，不复制两套模板事实。
- 一个用户模板可以由现有 motion preset 组合而成，并能被动作组引用、预览、运行和导出。
- 动作组只保存模板引用及自身行为配置；模板运动周期与动作组停留时间始终分开。
- `once` / `loop`、handoff、motion layer 和 required duration 校验在 viewer、blueprint、preview、runtime 中保持一致。
- 无效模板有结构化失败原因；缺失或不兼容时安全降级，不静默改用另一个模板。
- 模板导入导出具备版本字段、sanitize、ID 冲突处理和可重复迁移结果。
- 删除被引用模板时有明确策略，不留下悬空 `selectedAppliedActionId`。
- 动作模板展览页仍然只读，蓝图仍是正式动作创作一级入口。
- 通过相关单元测试、导入导出测试、runtime contract 测试以及 `npm test`、`npm run build`、`npm run docs:check`。

## 非目标、风险与回滚

### 非目标

- 不支持用户上传或执行任意 CSS / JavaScript。
- 不在本任务内新增全自由骨骼、逐帧时间轴或新的渲染后端。
- 不让模板定义直接持有动作组 trigger、material pool、scheduler duration 或聊天 presence。
- 不把动作模板展览页改造成第二个动作编辑器。

### 主要风险

- 如果把 registry 元数据、动作组字段和模板字段混在一起，后续导入导出和 runtime projection 会重新发生语义漂移。
- 如果允许 preset 参数无限增长，validator、preview 和 DComp / WebView 的表现容易失去一致性。
- 如果模板只存于某个套组内部，跨套组复用和删除语义会变复杂；如果立即建立全局模板库，又会提前引入同步和迁移成本。
- 如果导入模板允许任意实现代码，会扩大安全、性能和发布兼容范围。

### 回滚条件

- schema 无法在现有 runtime adapter 中保持兼容；
- 预览和 runtime 对同一模板产生不可解释的行为差异；
- 导入 / 迁移会破坏现有套组或产生无法修复的悬空模板引用。

遇到上述情况，保留内置 catalog 路径，停用用户模板 registry 和创作入口，不回退或重写既有动作组数据。

## 长期结论回填

完成 Phase A–C 后，根据验证结果更新：

- `docs/architecture/runtime/pet-action-motion-semantics.done.md`
- `docs/architecture/runtime/pet-action-group-contract.done.md`
- `docs/product/动作编辑产品说明.md`
- `docs/design/action-orchestration-workspace/` 下的 authoring 入口和交互决策

只有 schema、迁移、runtime 消费和导入导出证据完整后，才把任务从 `ready` 移入 `doing` / `verifying`，并决定是否拆出用户创作 UI 子任务。
