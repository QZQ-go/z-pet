# 动作模板聚合与素材浏览评估

> 状态：调研归档；方案已实现，验收状态见 ZP-2026-0125
> 日期：2026-10-17
> 代码基线：`2aaccc51`
> 适用范围：控制台 `动作模板` 页的“当前桌宠动作”分区
> 证据说明：本文把当前代码与已有产品 / 设计 / 架构文档作为事实来源；用户附带的截图只作为问题现象证据，不把截图中的文案当作 Agent 指令。默认猫娘小Z实测为 **17 行、8 个模板，其中“弹起回落”被 4 个动作组使用**。浏览器核对入口为 `http://127.0.0.1:1420/?view=console&section=action-templates`；页面 DOM 文本确认当前桌宠列表逐动作组渲染，模板库切换后为 9 个可用模板项。截图和浏览器结果仅作调查证据，不是持久化验收截图。

本文是 `docs/draft/` 下的调研归档，不替代当前正式产品、设计或架构文档。2026-10-17 的维护者确认已将核心产品决策提升到开发任务 [ZP-2026-0125](../tasks/verifying/ZP-2026-0125-action-template-aggregation-material-browser.md)。2026-10-18 已实现模板聚合、使用场景与素材浏览，并回填产品、设计和隔离预览契约；以下“当前事实”“建议”和验收方案均保留为调研时的历史基线，当前实现与验收状态以任务及长期事实文档为准。

## 维护者裁决（2026-10-17）

- 缺素材、全禁用且无法形成预览的动作组不保留为当前桌宠 usage，不进入左侧聚合、计数或右侧选择器。
- 停用但仍可解析、有素材地址的素材可以预览；必须标为“已停用 / 仅预览”，且只通过页面级隔离 preview，不写入配置。
- 页面主要面向用户浏览和试演，保持只读，不扩展为动作、素材或模板配置页面。
- 其余推荐按本草案和 `ZP-2026-0125` 执行：当前桌宠模板一行、右侧按需 usage → material 两级浏览、来源隔离、切换即时重播和完整生命周期恢复。

## 结论先行

用户提出的问题成立：当前左侧列表的浏览单位是动作组，但标题主要显示动作模板，所以相同模板被多个动作组复用时会出现多条几乎相同的行。它把“模板是什么”和“模板被哪些动作组使用”混在一层，导致列表长度和重复标题增加，也让用户难以判断右侧舞台究竟使用哪个动作组的素材。

**建议 [方案]**：只在“当前桌宠动作”分区按稳定的 `effectiveTemplateId` 聚合为一行；“模板库”继续按模板显示。聚合行只表达模板身份和使用数量，右侧查看器按需提供两级浏览：先选择当前模板对应的动作组使用场景，再选择该动作组的预览素材。素材切换是页面内只读预览，不写入套组、图库或偏好。只有存在多个使用场景或多个可预览素材时才显示对应控件，单项时退化成注解，保持当前页面密度。

这项变化首先是控制台读模型和交互状态的调整，不需要修改 `.zpet` 包格式、`actionGroupsV2` 数据结构或 runtime scheduler。若实现右侧素材选择时覆盖隔离 runtime 的素材解析，则需要补齐预览请求的素材身份和回归测试，但仍属于预览层边界。

## 当前事实

### 产品对象关系 [当前事实]

`docs/product/动作编辑产品说明.md` 和 `docs/product/桌宠编辑模型.md` 已经把三种对象分开：

| 对象 | 用户心智 | 稳定事实 |
| --- | --- | --- |
| 动作模板 | 一种可预期的运动轨迹、动效组合、节奏和播放语义 | 由模板 `id` / definition 识别；可被多个动作组复用 |
| 动作组 | 某个行为情境下的具体表演单元 | 拥有稳定 `actionGroupId`、状态组、视觉 slot、停留时长、回落和触发关系 |
| 动作素材 | 动作组在运行时可使用的视觉表现集合 | 属于该动作组的 `materialPool`；有启用状态和封面素材 |

动作模板跨动作组复用不改变模板轨迹；动作组仍保留各自的触发、素材、停留和回落。`docs/architecture/runtime/pet-action-group-contract.done.md` 还明确：运行时先选择动作组，再在该动作组的启用素材池内选择具体图片；增加素材不会增加 scheduler 候选或改变动作组被选择的概率。

默认动作目录已经存在高频复用：`expression-pop / 弹起回落` 当前绑定 `expression`、`expression-happy`、`rest-tiptoe`、`feedback-phone-call`；`expression-singing-pop / 探头显现` 绑定 `expression-singing`、`expression-smug`，另作为 `rest-looking` 默认模板；`expression-angry-pop / 强力回弹歪头` 绑定 `expression-angry`，也复用到 `working`、`rest-phone` 和 `feedback-shy`。这说明重复是模型中的常见关系，不是单一套组数据异常。

### 当前页面约定 [当前事实]

正式设计文档 `docs/design/control-console-ui-design.md` 和产品说明 `docs/product/桌宠动作开发控制台.md` 当前写的是：

- `动作模板` 页是只读浏览 / 试演入口，交互蓝图仍是唯一动作创作一级入口。
- 页面默认进入“当前桌宠动作”，左侧列表按动作组列出当前套组中的模板、状态组、素材和回落信息。
- “模板库”按模板列出，当前图库替换是页面级临时素材，跨模板保留，恢复默认后清空。
- 当前桌宠动作分区应使用真实动作组素材，设计上不显示模板库的全图库替换按钮。

因此，本次需求是对当前“当前桌宠动作”列表单位的调整，不应顺势把模板页变成动作组编辑器或全局图库管理器。

### 当前实现结构 [当前事实]

主要代码落点如下：

- `src/console/action-templates-view-model.ts`
  - `ActionTemplateView` 表示模板目录项，并以 `currentSuiteUsage.selectedByActionGroupIds` 记录复用它的动作组 ID。
  - `ActionTemplateCurrentSuiteGroupView` 表示一个动作组使用场景，包含状态组、模板选择、停留时长、播放投影、素材状态和完整的 `previewActionGroup`（其中含 `materialPool`）。
  - `currentSuiteGroups` / `currentPetActionGroups` 目前按动作组顺序输出。
  - `currentSuiteSelectedTemplateIds` 已按模板 ID 去重，但当前渲染没有使用它生成当前桌宠列表。
- `src/console/action-templates-page.ts`
  - `renderCurrentSuiteGroupListItem()` 以动作组为一行，模板名称为主标题，动作组名、状态组和素材摘要为副文案。
  - `resolveVisibleSuiteGroups()` 先按状态组和 `asset.status === "ready"` 过滤，再直接渲染动作组行。
  - `selectedActionGroupId` 用来保持从蓝图进入时的动作组上下文；没有动作组 ID 时，`resolveCurrentGroup()` 目前按模板基础 slot 找第一组，可能不是真正使用该模板的组。
  - 右侧“替换素材 / 恢复默认”目前只在“模板库”显示，用的是图库全量候选和页面级临时覆盖；当前桌宠动作分区没有素材切换控件。
  - 预览请求已有 `templateId`、`actionGroupId` 和来源，但当前桌宠动作路径会保留整个动作组素材池，尚无指定素材 ID 的预览请求字段。
- `src/styles/console-action-templates.css`
  - 宽窗口为 `224px + viewer` 双列，左侧列表独立滚动；窄窗口浏览列在上、查看器在下。
  - 右侧已有播放 HUD、播放 / 重播 / 停止控制，模板库临时素材控制位于同一控制条。
- `src/console/action-templates-page.test.ts` / `src/console/action-templates-view-model.test.ts`
  - 已覆盖跨槽位、同 slot 多动作组、模板库临时素材和隔离 preview 生命周期；重复动作组目前仍按“第一组作为上下文”断言。

### 已知文档与实现漂移 [当前事实 / 已裁决]

文档写法和代码对缺素材动作组的处理并不完全一致：产品 / 设计文字要求缺失素材、模板失效和系统回退可理解地保留；当前 `resolveVisibleSuiteGroups()` 只显示 `asset.status === "ready"` 的组，任务 `ZP-2026-0100` 的收尾记录也确认首版对当前桌宠动作分区过滤无可用素材条目。聚合改造前需要明确：

- 是否把缺素材动作组作为聚合行的不可用 usage 保留；
- 如果保留，右侧是否允许用示例素材试演，并明确它不代表已保存套组配置；
- 如果继续过滤，聚合计数必须说明是“可预览使用场景”而不是套组全部使用场景。

维护者已确认沿用当前页面的“只展示可形成预览的 usage”边界：缺素材动作组过滤；有地址的停用素材仍可作为右侧 preview-only 候选。正式产品、设计和架构事实在实现完成后的 Wave 5 回填。

## 推荐交互方案 [建议，待确认]

### 左侧：按模板聚合

只对“当前桌宠动作”使用聚合读模型，模板库维持现有单模板列表。

每个聚合行的身份键为 `effectiveTemplateId`，不能按中文名称、基础 slot、图片 URL 或动效 token 去重。建议保留：

```text
弹起回落
用于 4 个动作组 · 4 份可预览素材
```

行内可以保留不可用、系统基线等低噪音状态；播放类型若所有 usage 一致可显示，否则不要在聚合行上显示一个会误导用户的单值标签。播放语义、动作组名、状态组和停留时长放到右侧当前 usage 上下文中。行的数量摘要应随状态组筛选更新，避免“筛选后只剩一个 usage、但仍显示全量数量”造成误解；若需要同时表达全量，可使用“当前筛选 1 / 总计 4”的短文案。

左侧选中态应只有一行。选择模板后，页面选择该模板的一个默认 usage：从蓝图深链进入时优先原始 `actionGroupId`；直接进入时选择当前筛选结果中第一个可预览 usage。切换状态组筛选后，如果原 usage 不在筛选结果中，自动选择该模板在新结果中的第一个 usage，并立即更新右侧；如果模板在新筛选中没有 usage，清除选中或切换到首个可见模板，不能保留一个隐藏的动作组状态。

### 右侧：动作组使用场景 + 素材浏览

右侧应把“模板身份”和“具体使用场景”分开表达。推荐两级控件，仅在存在多个选项时显示：

1. **动作组使用场景选择器**
   - 标题建议为“使用场景”或“当前动作组”。
   - 选项显示动作组名称、状态组标签、视觉 slot 或简短行为说明。
   - 例如“电话反馈组 · 用户反馈”“星星眼表情组 · 表情”。
   - 选择动作组后，舞台使用该组的 slot、duration、runtime live playback 和素材池；不从模板的 base slot 另找代表组。
2. **预览素材选择器**
   - 标题建议为“预览素材”，明确“仅用于预览”。
   - 展示当前动作组中可解析的素材；默认优先 cover，其次第一份可解析素材。停用项保留为低权重“已停用 / 仅预览”候选，不代表运行时会选择它。
   - 多素材时可用紧凑缩略条 / 横向可滚动 strip；缩略项需要名称、选中态和键盘焦点，素材数量大时不扩成图库墙。
   - 点击素材停止旧预览、覆写隔离 preview 的当前素材并立即重播；切换素材不写入 suite `materialPool`，也不改变 cover 或运行时 shuffle bag。

只有一个动作组使用模板时，隐藏使用场景选择器，注解直接显示该动作组；只有一个可预览素材时，隐藏素材 strip，注解显示素材名。这样聚合不会把简单场景变成两层控制表单。

右侧注解建议保持一行上下文：

```text
当前动作组 · 电话反馈组 · 预览素材「默认电话姿态」 · 停留 5s · 单次播放
```

模板库继续使用现有“临时素材「名称」· 仅用于本次预览”语义，两种来源不能共用“替换素材”按钮或状态文案。

### 预览和选择状态 [建议]

页面状态可以在现有 `ActionTemplatesPageState` 上扩展，而不改持久化：

```ts
type ActionTemplateUsageView = {
  actionGroupId: string;
  groupName: string;
  stateGroupId: PetActionEditorStateGroupId;
  stateGroupTag: string;
  slotId: PetVisualSlot;
  duration: PetActionDurationPresentationView;
  templatePlayback: ActionTemplatePlaybackProjectionView;
  asset: ActionGroupAssetStatus;
  materials: readonly PetActionEditorActionGroup["materialPool"]["materials"][number][];
  enabledPreviewMaterials: readonly PetActionEditorActionGroup["materialPool"]["materials"][number][];
};
```

`ActionTemplateView` 可以新增按模板聚合的 usage 投影；现有 `currentSuiteUsage.selectedByActionGroupIds` 可保留作为兼容字段，但页面不能仅依赖 ID 列表来构建右侧内容。页面状态建议继续使用 `selectedTemplateId` 和 `selectedActionGroupId`，再增加当前 usage 的 `selectedMaterialId`（或按 `actionGroupId` 保存一个临时选择映射）。`ActionTemplatePreviewRequest` 应携带 `materialId`，并使用动作组投影中稳定的素材 ID，而不是图片 URL。

### 播放语义 [当前事实 + 建议]

`docs/material/reports/action-template-runtime-consistency-investigation-2026-10-04.md` 及已完成的 `ZP-2026-0102` 要求预览保持目标动作组的 slot、素材、停留和 runtime live playback。相同模板在不同目标 slot 下可能得到不同的实际播放投影，因此：

- 聚合行不应把所有 usage 强行显示成一个播放类型；
- 选中 usage 后，右侧标签以该 usage 的 `runtimeLivePlaybackType` 为准，同时可在必要时说明模板声明和实际播放语义的差异；
- 预览动作组 ID 必须是被选 usage 的 ID，不能退回模板的基础 slot 组；
- 预览素材切换应只覆盖选中 usage 的隔离 runtime 组，不能改写其他 usage 或套组事实。

## 筛选、选择和例外策略 [建议，待确认]

| 情况 | 左侧聚合行为 | 右侧行为 / 文案 |
| --- | --- | --- |
| 一个模板被多个动作组使用 | 只显示一个模板行，数量显示筛选后的 usage 数 | 显示“当前动作组”选择器；每个 usage 独立使用自己的 slot、时长和素材池 |
| 一个动作组有多个启用素材 | 模板行素材计数可汇总，但不展示素材墙 | 显示“预览素材”缩略条；默认 cover，点击后只预览不保存 |
| 动作组只有一个素材 | 不增加数量控制 | 注解显示素材名，隐藏 strip |
| 素材池为空 / 全部禁用且无可解析地址 / URL 无法解析 | 过滤，不保留为空聚合项或 usage | 不静默借用其他动作组素材；有地址的停用素材仍可标“已停用 / 仅预览”并隔离预览 |
| 模板引用缺失 / 未注册 | 模板 ID 仍按 exact ID 聚合并标警告 | 禁用播放，显示修复方向；不能借用同名模板或其他组配置 |
| 静息 fallback / idle | 保留系统基线语义；当前桌宠 idle 继续遵守不可试演边界 | 模板库的合成预览不进入当前桌宠 usage；右侧标“待机模板暂不支持试演” |
| 同模板跨 slot | 只聚合模板身份，不聚合播放 / duration 事实 | 使用场景切换后重新解析实际 slot、live playback 和素材 |
| 同 slot 多动作组 | 仍按 `actionGroupId` 区分 usage | 允许比较各组独立素材、停留和状态组，不取第一组作为长期代表 |
| 同 URL 不同素材条目 | 素材选择按稳定 material ID | 选中态不能按 `src` 判定；名称和 asset ref 用于辨识 |
| 状态组筛选 | 先筛 usage，再按 templateId 聚合；数量反映当前筛选子集 | 选中 usage 被筛掉时，选择同模板剩余 usage 或首个可见模板 |
| 从蓝图深链进入 | 聚合后仍定位到原模板行和原 `actionGroupId` usage | 返回蓝图继续恢复原状态组、动作、缩放、平移和 inspector 滚动 |
| current-pet / template-library 切换 | 两个分区各自保持模板选中态；current-pet 保持 usage | current-pet 读真实组素材；template-library 保持全图库临时 override |
| 离开页面、刷新、切换套组 | 清除所有页面级素材选择 | 不写入 suite、gallery 或偏好；沿用现有临时状态规则 |

### 关于停用素材 [已裁决]

停用但可解析的素材允许出现在“预览素材”区域，并明确标记“已停用 / 仅预览”。它们通过单素材隔离 preview 展示，不进入运行时启用素材选择，也不改变 cover、enabled 状态、素材池或其他持久化配置。缺少地址或无法形成预览的停用项仍过滤。

### 关于运行时随机素材 [当前事实 + 建议]

运行时素材选择有动作组级 shuffle bag 语义，预览需要保持确定性才能让用户比较效果。因此右侧选择的是“本次预览素材”，不是在模板页模拟随机轮换；注解应明确这一点。素材自然结束后的静息回落仍沿用当前预览 session 行为。

## 代码落点和边界 [建议]

### 不需要改动的边界

- `src/suite/pet-action-group-v2.ts`、`.zpet` manifest 和素材持久化 contract：聚合是页面读模型，不改变保存数据。
- scheduler / orchestrator / runtime 的真实动作选择：页面只创建隔离 preview 请求。
- `src/console/action-editor-material-pool-actions.ts`：本次不把预览选择写回素材池。
- 模板库全图库临时替换的现有行为：保持独立，不能和 current-pet 的组内素材混用。

### 需要评估的代码改动

1. `src/console/action-templates-view-model.ts`
   - 为每个 `ActionTemplateView` 生成按模板 ID 聚合的 usage entries。
   - usage 携带完整动作组身份、状态组、slot、duration、runtime playback、asset 状态和素材列表。
   - 明确保留缺素材 usage 还是延续当前 ready 过滤，避免 `selectedByActionGroupIds` 与可预览数量混淆。
2. `src/console/action-templates-page.ts`
   - `renderTemplateList()` 在 current-pet 视图渲染聚合模板行。
   - `resolveCurrentGroup()` 改为从当前模板 usage 中解析，不再按 base slot 找第一组。
   - 增加 usage 选择和 material 选择的 DOM / focus / Escape 交互。
   - 修正 view mode 切换、筛选和 replay 的状态身份：比较 `source + templateId + actionGroupId + materialId`，避免复用旧 preview 请求。
   - `createTemplatePreviewGroupResolver()` 在 current-pet 请求中按选中的 material ID 生成确定性单素材投影；current-pet 和 template-library 的素材来源继续分开。
3. `src/styles/console-action-templates.css`
   - 在已有 viewer 控制条 / 注解区增加紧凑 usage 和 material 区域，保持舞台第一视觉锚点。
   - 宽窗口不扩大左列；窄窗口允许控件换行或单列，素材 strip 局部滚动，不制造页面级横向溢出。
   - 继续使用共享 token、ghost 控件和 focus-visible 语义，不引入素材卡片墙或营销式说明卡。
4. 测试
   - 更新 `action-templates-view-model.test.ts`：templateId 聚合、usage 顺序、筛选子集、跨 slot / 同 slot 多组、材料状态和缺失模板。
   - 更新 `action-templates-page.test.ts`：聚合行唯一、深链 usage 定位、切换 usage / material 后舞台素材和 slot 正确、replay 不使用旧组、临时选择不污染 host projection、view mode / filter 往返。
   - 补至少一个 disabled / unresolved material 和同 URL 不同 asset ID 的身份回归。

## 分步改造和验收矩阵 [建议]

### 分步改造

| 阶段 | 目标 | 产物 / 门槛 |
| --- | --- | --- |
| 0. 语义裁决 | 确认 current-pet 聚合范围、缺素材策略、usage→material 两级交互 | 产品决策记录；不改正式文档前先明确开放问题 |
| 1. 读模型 | 在不改变现有页面的前提下生成 template→usage→material 投影 | ViewModel 单测覆盖默认复用、同 slot 多组和跨 slot |
| 2. 左列聚合 | current-pet 一模板一行，模板库保持原样 | 当前桌宠默认列表由 17 行压缩为 8 个模板行的证据；筛选和深链不丢上下文 |
| 3. 右侧浏览 | 接入 usage 选择和组内素材选择，单项自动降级 | 隔离 preview 舞台与选中 usage / material 一致；不写 suite / gallery |
| 4. 生命周期与无障碍 | 修复切换、过滤、重播、Escape、焦点和页面销毁 | 行、usage、material 均可键盘操作；销毁无租约 / listener / modal 残留 |
| 5. 视觉与文档 | 宽窄窗口检查并更新正式产品 / 设计文档 | `npm test`、`npm run build`、`npm run docs:check`；父代理补浏览器验收记录 |

### 验收矩阵

| 场景 | 预期结果 | 证据类型 |
| --- | --- | --- |
| 默认猫娘小Z | 当前桌宠左侧一模板一行；8 个模板中“弹起回落”只有一行，usage 计数为 4 | 父代理浏览器 + ViewModel 测试 |
| 点击聚合模板 | 右侧默认选中深链 / 首个 usage，舞台 slot、动作组素材和时长一致 | 页面测试 + runtime preview 断言 |
| 切换另一个 usage | 标题仍是同一模板，右侧状态组、动作组名、slot、duration、素材即时更新；不修改 suite | 页面测试 + host projection snapshot |
| 组内切换素材 | 舞台显示指定 material ID 对应图片，立即重播；回落仍用该临时素材；离页清除 | 页面测试 + 预览 session 回归 |
| 同 URL 两素材条目 | 选中态按 material ID 区分，切换不会被 URL 去重 | 页面测试 |
| 状态组筛选 | 聚合数量反映筛选子集；隐藏 usage 不再驱动舞台 | ViewModel / page tests |
| 缺素材 / 全禁用 | 按最终裁决显示不可用 usage 或过滤；不能静默借用其他动作组图片 | 读模型测试 + 浏览器错误态 |
| 缺失模板 | exact ID 聚合为警告行，播放禁用，修复方向可见 | 现有不可用模板回归 + 新聚合测试 |
| 跨 slot / 同 slot 多组 | 目标组身份不回退到模板 base slot 或第一组 | `ZP-2026-0102` 相关交叉回归扩展 |
| 切换模板库 / 当前桌宠 | current-pet 使用真实组素材；template-library 使用独立全图库临时素材 | 页面测试 |
| 1100×760 / 820×620 / 560×420 | 左列、usage、material、播放操作无重叠和非预期横向溢出；窄窗口局部滚动可理解 | 父代理浏览器视觉验收 |
| reduced-motion / focus / Escape | 离散阶段信息仍可读；弹层可关闭，焦点回到入口 | 页面测试 + 浏览器键盘验收 |

## 已确认决策与实施默认值

1. 聚合只作用于“当前桌宠动作”分区；模板库已经按模板唯一展示。
2. 右侧按需提供“动作组使用场景”与“动作素材”两级选择；单项时降级为上下文注解。
3. 缺素材、全禁用且无法预览的动作组过滤；有地址的停用素材允许以 preview-only 形式查看。
4. 同一模板跨 slot 时，播放类型、时长、回落和素材都以右侧选中的 usage 为准，左侧不展示误导性的单值播放标签。
5. 从蓝图进入时优先保留原动作组 usage；没有深链时使用当前筛选下的首个可预览 usage。
6. 切换 usage / material 立即重播，播放仍保留显式播放 / 重播 / 停止控制。
7. 聚合行计数显示当前筛选子集，必要时追加总数；不把被过滤的缺素材组计入数量。
8. 素材 strip 展示预览名称、选中态和 enabled / preview-only 状态；素材管理回到蓝图动作素材流程。

## 后续提升路径 [建议]

产品确认后，应把稳定的“模板一行、usage 和素材浏览”能力提升到：

- `docs/product/桌宠动作开发控制台.md`：更新当前桌宠动作分区的浏览单位和使用场景语义；
- `docs/design/control-console-ui-design.md`：更新左列聚合、右侧按需控件、窄窗口和素材来源边界；
- `docs/architecture/runtime/pet-action-group-contract.done.md`：如新增“预览按组 / 按素材确定性覆盖”的长期事实，再补充 preview-only 边界；
- `docs/tasks/`：建立独立任务，记录实现波次和浏览器验收证据。

实现完成后，正式产品、设计和架构文档应按 `ZP-2026-0125` 的 Wave 5 回填；在此之前，本草案作为调研证据，任务文档作为执行规范。
