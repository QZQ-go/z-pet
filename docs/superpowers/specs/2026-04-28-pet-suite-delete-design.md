# Desktop Pet Suite Delete Design

> 日期：2026-04-28
> 状态：draft-for-implementation
> 来源产品：`docs/product/桌宠套组产品说明.md`
> 来源架构：`docs/architecture/state/pet-suite-profile-boundary.md`

## 背景

产品文档已经把“删除不再需要的套组”列为桌宠套组的长期能力之一。对用户来说，删除的对象不是一组抽象设置，而是一只自己不再想保留的完整桌宠。

当前代码里，套组删除的核心状态语义已经存在于 `src/pet-preferences-service.ts` 的 `deleteSuite()`：

- 删除后从 `suiteLibrary.suites` 中移除目标套组；
- 如果删除的是当前激活套组，则自动切换到剩余的第一个套组；
- 如果只剩最后一个套组，则拒绝删除；
- 状态通过现有 preferences service 持久化与广播。

缺失的是用户可见的删除入口、确认交互、失败反馈，以及与套组 policy 一致的 UI 约束。也就是说，这次需求的本质不是重新设计删除语义，而是把现有 suite deletion 规则安全地接入控制台套组管理表面。

## 目标

本轮设计目标是为桌宠套组补齐一条安全、低噪音、与现有状态边界一致的删除流程：

1. 在控制台套组管理区为可删除套组提供明确但不喧闹的删除入口。
2. 删除前要求用户进行一次显式确认，避免误删。
3. 删除当前激活套组时，自动切换到剩余第一个可用套组，不让应用进入“没有当前桌宠”的坏状态。
4. 保持 `system` / `user` / `imported` 套组共用同一套消费模型，只通过 `policy.canDelete` 决定是否暴露删除能力。
5. 删除只触及 suite library 事实，不顺手删除底层 asset 文件。

## 非目标

本轮不实现：

- 独立的“套组管理模式”或批量删除视图；
- 撤销删除（undo）或乐观删除后回滚；
- 删除时同步回收 app data asset store 中的图片文件；
- 删除后让用户手动选择 fallback 套组；
- 针对删除动作引入新的 runtime 消费模型或新的 suite schema。

这些能力都比“补齐安全删除入口”更重，且会把本轮工作扩展到 asset 引用计数、回收策略或更复杂的多步管理 UI。

## 方案对比

### 方案 A：更多菜单 + 二次确认弹层（推荐）

- 删除入口放在套组卡片的更多菜单中；
- 点击后出现确认弹层；
- 确认后调用现有 `deleteSuite()`。

优点：

- 与当前控制台“summary-first、低噪音”的视觉与信息组织一致；
- 删除属于低频高风险动作，收纳进更多菜单可降低误触；
- 可以直接复用现有 service 删除语义，最小化新状态面。

缺点：

- 比卡片直显按钮多一步点击。

### 方案 B：更多菜单 + 即时删除 + toast 撤销

- 入口仍在更多菜单；
- 点击后立即删除，并在 toast 中给短暂撤销入口。

优点：

- 用户操作最短；
- 对频繁整理套组更高效。

缺点：

- 当前仓库没有成熟的 undo 模式；
- 删除当前激活套组会连带 active suite fallback 与 runtime 切换，撤销逻辑并不轻；
- 比确认弹层更容易把“危险不可逆动作”做成表面上轻量、实则复杂的交互。

### 方案 C：独立管理态后再删除

- 控制台先进入专门的套组管理视图；
- 删除只在该管理态中发生。

优点：

- 适合未来扩展批量整理、排序、批量复制等更重的管理能力；
- 危险动作与日常切换动作更易分区。

缺点：

- 明显超出本次需求规模；
- 会把一次补全能力变成新表面设计。

## 推荐方案

推荐采用 **方案 A：更多菜单 + 二次确认弹层**。

理由：当前控制台 `src/pet-console-app.ts` 已经承接套组切换、导入和导出，是最自然的 suite management surface；而删除又是高后果操作，最适合收进卡片级更多菜单。这样既能保持控制台主界面的低噪音，也能让删除动作在信息架构上和导入/导出等管理动作处于同一层级。

更重要的是，这个方案和现有 `deleteSuite()` 的状态规则完全贴合，不需要发明新的 fallback 逻辑、临时回滚协议或“删除后无 active suite”的兜底状态。

## 交互设计

### 入口位置

- 删除入口位于套组卡片右上角的更多菜单中；
- 菜单项名称为：`删除套组`；
- 如果套组 `policy.canDelete` 为 `false`，则不展示该菜单项；
- 如果当前只剩最后一个可持久套组，则删除菜单项不展示。

这两条 UI 规则都应与 service 层保护保持一致，避免让用户点进危险操作后再收到“其实不能删”的迟到式拒绝。

### 确认弹层

点击 `删除套组` 后打开确认弹层，文案建议如下：

- 标题：`删除套组？`
- 正文主句：`“{suiteName}” 删除后将无法恢复。`
- 如果删除目标是当前激活套组，再追加说明：`删除后会自动切换到另一个可用套组。`

按钮层级：

- 次要按钮：`取消`
- 危险主按钮：`删除`

本轮不采用 toast 撤销，是因为当前仓库没有成熟的 undo 流程，而 suite 删除会影响 active suite 与 runtime-facing config，确认后删除更稳。

### 成功与失败反馈

- 删除成功后：
  - 套组列表立即刷新；
  - 被删套组从列表中消失；
  - 如果删的是当前激活套组，新的当前高亮同步切到 fallback 套组；
  - 运行中的桌宠状态跟随当前 preferences 快照刷新；
  - 可给一条低噪音成功反馈，例如：`已删除套组。`
- 删除失败后：
  - 列表和当前激活态保持原样；
  - 给用户一条简短失败提示，例如：`删除套组失败，请稍后重试。`

失败反馈不应暴露内部异常细节，也不应让 UI 先乐观消失再回滚。

## 状态规则与边界

### 1. 最后一个套组不可删

这是现有 `deleteSuite()` 已有的不变量，UI 应直接遵守。用户应始终拥有至少一只可运行桌宠，不能因为管理动作把应用推进空状态。

### 2. 删除当前激活套组时自动 fallback

如果用户删除当前正在使用的套组，应用自动切换到剩余列表中的第一个套组。这个 fallback 不需要额外用户选择，因为当前需求是“去掉不想要的套组”，不是发起一次新的套组切换流程。

### 3. `canDelete: false` 的套组不可删

长期架构已经把 suite provenance 与 capability policy 作为控制面行为的事实来源。因此 UI 必须以 `policy.canDelete` 作为是否展示删除入口的判断依据，而不是让用户点击后才发现受限。

### 4. 本轮不删除底层 asset 文件

`docs/architecture/assets/pet-suite-package-and-asset-store.md` 明确指出 app data asset store 的删除与引用计数策略仍待补齐。当前套组删除只删除 suite 记录，不回收相关图片文件，避免误删仍被其他套组引用的资产，也避免把这次需求扩大成 asset GC 设计。

### 5. 删除失败时必须保持原状态

如果 preferences 写回失败、状态广播失败或 UI 自身处理失败，用户看到的 suite list 与 active suite 必须仍然是已持久化的最后成功状态。删除操作不应留下“列表没了，但实际没删掉”的不一致界面。

## 数据流

```text
Suite card more menu
  -> click "删除套组"
  -> open confirm dialog
  -> confirm delete
  -> preferences service deleteSuite(suiteId)
  -> service persists updated suite library
  -> activeSuiteId remains valid or falls back
  -> console rerenders suite list and selection
  -> runtime-facing config refreshes from latest preferences snapshot
```

这条链路里：

- 控制台负责表达用户意图、确认交互与反馈；
- `pet-preferences-service.ts` 负责 suite library 的 canonical mutation；
- runtime 仍然只消费整理后的 runtime-facing config，而不是理解“删除套组”这个管理动作本身。

## UI 放置理由

删除入口应继续放在控制台套组面板，而不是主窗口右键菜单或额外新表面中，原因有三：

1. 产品上控制台已经是长期 authoring 和 suite management 表面；
2. 主窗口控制面更适合轻量、即时操作，不适合承接高风险 destructive flow；
3. 现有 `src/pet-console-app.ts` 已经聚合 suite list、switch、import、export，删除放在这里最少引入跨表面漂移。

## 测试策略

### Service 层

扩展 `src/pet-preferences-service.test.ts`，至少覆盖：

1. 删除普通 `user` / `imported` 套组后，suite 数量减少 1；
2. 删除当前激活套组后，`activeSuiteId` 自动切换到剩余第一个套组；
3. 删除最后一个套组时失败，状态不变；
4. 删除 `canDelete: false` 的套组时失败，状态不变；
5. 删除失败不会污染其他 suite 内容。

### Console UI 层

扩展 `src/pet-console-app.test.ts`，至少覆盖：

1. 可删除套组卡片的更多菜单中出现 `删除套组`；
2. 不可删除套组不出现该菜单项；
3. 点击删除项后出现确认层，并显示正确套组名；
4. 点击 `取消` 后列表与 active 态不变；
5. 点击 `删除` 后目标套组从列表消失；
6. 删除当前激活套组后，新的激活高亮切到 fallback 套组；
7. 删除失败时显示稳定失败反馈，列表不提前消失。

### 验证命令

实现完成后至少运行：

```bash
npm test
npm run build
```

这样能同时覆盖行为测试与 `tsc && vite build` 的类型/构建约束。

## 实现提示

- 优先复用现有 `deleteSuite()`，不要在 UI 层拼装第二套删除规则；
- 如果当前 service 尚未显式守住 `policy.canDelete`，应在 service 层补上，而不只靠 UI 隐藏；
- 删除确认层的状态应局部、短生命周期，不应写入 preferences；
- 继续沿用当前控制台的低噪音风格，不为危险操作引入额外视觉体系；
- 不使用 `as any`、`@ts-ignore`、`@ts-expect-error` 等类型逃逸手段；
- 未经用户明确要求，不进行 git commit。

## 已确定决策

本设计已经确定以下产品决策：

- 删除当前激活套组时：**自动切换到剩余第一个可用套组**；
- 删除入口位置：**套组卡片更多菜单**；
- 删除确认方式：**二次确认弹层**；
- 删除范围：**仅删除 suite 记录，不删除底层 asset 文件**。

这些决策共同保证：用户感知到的是“安全移除一只不再需要的桌宠”，系统内部保持的是“始终存在一个有效 active suite，且不越权碰资产回收边界”。
