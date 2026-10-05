ID: ZP-2026-0105
Kind: feature
Priority: P1
Title: 动作模板库与当前桌宠动作分区
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-05
Scope: action-template-library, current-pet-actions, preview-material-override, console
Source: user-confirmation-2026-10-05
Parent: ZP-2026-0100
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0100, ZP-2026-0101, ZP-2026-0102
Related: docs/product/动作编辑产品说明.md, docs/product/桌宠素材编辑流程.md, docs/design/control-console-ui-design.md, docs/architecture/runtime/pet-action-group-contract.done.md

# 动作模板库与当前桌宠动作分区

## 当前交接摘要（2026-10-05）

- 产品方向已实现：动作模板页面分成“模板库”和“当前桌宠动作”两个浏览分区。
- “模板库”使用默认桌宠的 bundled 素材作为初始预览，展示同槽位默认候选并允许页面级临时替换；替换、恢复默认和清理均不写入套组、素材库、appearance refs 或 preferences。
- “当前桌宠动作”按 active suite 动作组展示当前生效模板、状态组、播放语义、停留摘要和真实素材状态；缺失素材、模板失效与系统回退保留并明确标记。
- 两个分区共用隔离 preview session。模板库 idle 模板使用页面合成的非持久预览动作组执行效果；当前桌宠动作 idle fallback 仍按真实动作组语义标示不可试演。
- 页面、ViewModel、预览 appearance 切换、同槽位候选选择和恢复默认已完成；当前处于验证阶段。
- 2026-10-05：页面与 ViewModel 已迁移到 V1 registry projection；builtin / user / imported 模板共用 registry 查询，legacy catalog 不再被生产 UI 导入。
- 已通过 71 个 focused tests、`npm test`（305 files / 3695 passed / 1 skipped）、`npm run build` 与 `npm run docs:check`。
- 浏览器验收使用 `http://127.0.0.1:1421/?view=console`，覆盖 `1100x760`、`820x620`、`560x420`；确认模板库候选替换、恢复默认、分区切换、当前动作组素材恢复，以及三档布局无横向溢出与分区重叠。

## 目标

让用户在进入动作模板页面后能明确区分两个任务：

1. 在与当前桌宠配置无关的模板库中认识和试演动作效果；
2. 核对当前桌宠实际拥有的动作组、模板、素材和可用性状态。

模板页面仍然是只读理解与试演入口。模板选择、素材池、时长和触发关系的保存继续由交互蓝图及其素材子流程承接。

## 产品决策

### 模板库

- 页面标签建议使用“模板库”，一条列表项对应一个可预览动作模板。
- 初始预览统一使用默认桌宠的内置 / bundled 素材，不读取 active suite 的素材，避免用户切换桌宠后模板库的基准发生漂移。
- 素材更换是本页预览操作：只覆盖隔离 preview session 当前使用的素材，不写入 suite gallery、action group、appearance refs 或 preferences。
- 第一阶段素材选择限定为默认桌宠对应视觉槽位的可用素材；跨槽位素材适配、上传和完整图库管理不进入本任务。
- 替换后的素材可在当前页面会话内继续预览同一槽位的其他模板；离开页面、刷新或重新进入时清空覆盖，恢复默认素材。
- 模板不可用、默认素材缺失或替换素材加载失败时，保留明确原因和恢复默认入口，不静默换成另一个模板或动作组。

### 当前桌宠动作

- 页面标签建议使用“当前桌宠动作”，一条列表项对应 active suite 中的一个动作组，而不是去重后的模板。
- 列表保留动作组顺序、状态组、动作组名称、当前生效模板、播放语义、停留时长摘要和素材状态。
- 该分区使用 active suite 的真实素材和目标槽位上下文；素材缺失、模板失效或发生系统回退的动作组仍需展示，并标注可理解的状态。
- 当前分区不提供临时换图，避免用户把“查看当前配置”和“探索模板效果”混成一条编辑路径。
- 从交互蓝图进入动作模板页时默认落在“当前桌宠动作”，并定位到来源动作组；从控制台侧栏直接进入时默认落在“模板库”。

### 共同边界

- 两个分区共用同一个右侧预览舞台、播放 / 重播 / 停止控制和隔离 runtime session。
- 选择条目后自动首播一次；切换分区或条目不能污染宿主 runtime projection。
- 页面不会保存模板选择、素材替换、触发绑定或动作组时长。

## 数据与技术方案

### 统一 ViewModel 投影

在现有 `ActionTemplatesViewModel` 基础上明确两类数据：

- `templateLibraryItems`：来自 runtime 已注册且通过运动契约检查的模板，携带默认桌宠预览素材、按视觉槽位的候选素材和模板可用性。
- `currentPetActionGroups`：来自 `currentSuiteGroups` 的动作组投影，携带 active suite 素材、当前生效模板和动作组上下文。

不复制模板 catalog 或 runtime contract。默认桌宠素材应从稳定的 bundled / default-suite 投影构造，不能通过当前页面的 active suite appearance 变量间接获得。

### 临时素材覆盖

新增页面级临时状态，建议按视觉槽位保存：

```ts
type ActionTemplatePreviewMaterialOverride = {
  slot: PetVisualSlot;
  src: string;
  label: string | null;
  source: "default-pet-material";
};
```

preview resolver 在模板库分区使用覆盖素材；没有覆盖时使用默认桌宠素材，当前桌宠动作分区继续使用动作组的真实素材。覆盖状态只属于页面 controller / preview request，不进入 `ActionTemplatesViewModel` 的持久事实，也不复用 active suite 的素材引用写入路径。

### 页面状态与入口

- 将现有 `viewMode: "all" | "current-suite"` 收敛为语义更清楚的模式名，例如 `"template-library" | "current-pet"`；如为兼容深链保留旧值，必须在边界处转换，不让旧语义继续扩散。
- 页面状态增加当前模板库槽位素材覆盖和素材选择器开关；离开页面、销毁 session 和路由切换时统一清理。
- 保留 `stateFilter`，但在模板库中按模板基础槽位 / 状态组兼容范围筛选，在当前桌宠动作中按动作组状态组筛选；两者不能共用一个误导性的过滤解释。

## 分步交付

### Phase A：产品与数据契约

- 固定两个分区的名称、空态文案、素材来源和只读边界。
- 确认默认桌宠 bundled / default-suite 素材的稳定读取入口。
- 为模板库条目补齐按槽位的默认素材和候选素材投影。
- 为临时素材覆盖定义类型、清理时机和 resolver 优先级。
- 补 ViewModel 单元测试，覆盖 active suite 与默认桌宠素材完全隔离。

### Phase B：预览内核与素材选择

- 扩展现有 `ActionPreviewSession` / template preview resolver，让模板库素材覆盖只作用于隔离 projection。
- 实现模板库素材选择器：展示默认桌宠对应槽位的候选素材，选择后立即刷新并首播。
- 提供恢复默认素材操作；处理图片加载失败、空候选和不可用模板。
- 测试切换模板、切换槽位、重播、停止、页面隐藏和销毁时覆盖状态不会写入 suite 或 preferences。

### Phase C：页面分区与交互

- 将当前两个 tab 改为“模板库 / 当前桌宠动作”的语义分区。
- 模板库列表展示模板身份、播放语义、默认 / 已替换素材状态和试演入口。
- 当前桌宠动作列表展示动作组身份、当前模板、状态组、真实素材状态和异常回退。
- 保留共用舞台和播放控制；素材选择器只在模板库显示。
- 处理两类分区的空态、缺失模板、缺失素材和不可播放状态。

### Phase D：入口与上下文

- 侧栏直接进入动作模板页时默认打开模板库。
- 蓝图 Inspector 的“查看动作模板”默认打开当前桌宠动作并带入动作组、模板和状态组上下文。
- 返回蓝图时保持现有动作组和 Inspector 上下文恢复行为，不携带模板库的临时素材覆盖。
- 检查旧 deep link / route state 与新模式命名的兼容转换。

### Phase E：验证、文档和收尾

- 补模板库 / 当前桌宠动作的页面测试、ViewModel 测试和 preview session 测试。
- 运行 `npm test`、`npm run build`、`npm run docs:check`。
- 使用本地 dev server 做 `1100x760`、`820x620`、`560x420` 三档浏览器复核，并检查焦点、滚动、素材替换、恢复默认和错误恢复。
- 更新动作模板产品说明、控制台设计说明和相关架构事实；验收完成后将本任务移动到 `verifying`，附验证证据。

## 验收标准

- 在任意非默认 active suite 下打开“模板库”，初始舞台仍使用默认桌宠素材；页面不显示 active suite 的图片。
- 在模板库更换某个视觉槽位素材后，当前模板和同槽位模板的预览使用新素材；恢复默认后回到默认桌宠素材。
- 刷新、离开页面、切换套组或重新进入后，临时素材覆盖消失，suite / preferences 没有新增或修改记录。
- “当前桌宠动作”逐动作组展示 active suite 的实际模板和素材状态；同一模板被多个动作组使用时仍保留为多条动作组记录。
- 当前桌宠存在缺失素材、缺失模板或 fallback 时，页面保留动作组并给出明确状态，不静默隐藏或借用其他动作组素材。
- 两个分区共用同一预览 runtime，播放 / 重播 / 停止、页面隐藏和销毁行为与现有预览契约一致。
- 从侧栏和从蓝图进入时的默认分区、动作组定位和返回上下文均符合入口语义。

## 非目标、风险与回滚

### 非目标

- 不在动作模板页保存模板选择、素材池、时长或触发关系。
- 不在本任务中新增模板编辑器、模板参数编辑、素材上传或完整图库管理。
- 不允许模板库的默认素材读取 active suite，也不把模板库临时替换反向写入当前桌宠。
- 不改变 runtime 动作 contract、播放语义或主桌宠实际调度行为。

### 风险

- 默认桌宠素材入口如果不稳定，可能导致模板库在不同套组之间展示不一致；Phase A 必须先固定来源并加测试。
- 模板基础槽位与素材槽位不一致时可能出现“动作能播但素材语义错误”；第一阶段限制为同槽位候选并明确显示槽位。
- 页面同时承载默认素材预览和 active suite 预览，若 resolver 复用不当，可能发生素材串用；测试必须验证两套 projection 的源地址。

### 回滚

- 保留现有动作模板页面和 `viewMode` 兼容转换；如果临时素材选择器出现问题，可以隐藏素材选择入口，模板库继续使用默认素材预览。
- 不涉及持久化 schema 迁移，回滚只需撤销页面、ViewModel 和 preview resolver 改动。

## 主要代码入口

- `src/console/action-templates-page.ts`
- `src/console/action-templates-view-model.ts`
- `src/runtime/action-preview-session.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/suite/pet-suite-asset-resolver.ts`
- `src/console/app-section-interactions.ts`
- `src/console/action-editor-assets-state.ts`
- `src/styles/console-action-templates.css`
- `src/console/action-templates-page.test.ts`
- `src/console/action-templates-view-model.test.ts`
- `src/runtime/action-preview-session.test.ts`
