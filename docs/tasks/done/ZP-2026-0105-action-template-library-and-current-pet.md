ID: ZP-2026-0105
Kind: feature
Priority: P1
Title: 动作模板库与当前桌宠动作分区
Owner: qzq
Created: 2026-10-05
Updated: 2026-10-05
Scope: action-template-library, current-pet-actions, preview-material-override, gallery-picker, console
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
- “模板库”使用各模板对应的默认桌宠 bundled 素材作为初始预览；2026-10-05 用户已确认将有限同槽位候选替换为当前图库选图弹窗，使用一张页面级临时图跨模板比较。
- “当前桌宠动作”按 active suite 中有可用素材的动作组展示当前生效模板、状态组、播放语义、停留摘要和真实素材状态；无可用素材的条目由当前页面投影过滤，模板库仍使用默认桌宠 bundled 素材探索模板效果。
- 两个分区共用隔离 preview session。模板库 idle 模板使用页面合成的非持久预览动作组执行效果；当前桌宠动作 idle fallback 仍按真实动作组语义标示不可试演。
- 图库选择器复用、整页临时选图与静息回落保图已完成并通过自动化与浏览器验证；2026-10-05 维护者确认验收并授权提交，任务已完成。
- 2026-10-05：页面与 ViewModel 已迁移到 V1 registry projection；builtin / user / imported 模板共用 registry 查询，legacy catalog 不再被生产 UI 导入。
- 既有自动化与浏览器验收覆盖的是同槽位候选版本，见下文历史记录；它们不能证明本次图库改造已通过验收。

## 本轮确认与验证（2026-10-05）

- 用户在本对话确认直接实施图库选图方案，替代第一阶段的同槽位默认候选限制。
- 复用当前套组图库选择器和共享二级窗口，支持名称搜索、当前选中标记、空图库、搜索无结果、失败反馈、Escape 关闭及焦点返回；上传仍由图片库管理页承接。
- 临时选择是一张整页图片，跨模板、视觉槽位、状态组筛选和分区切换保留；当前桌宠动作始终使用真实素材。显式停止及动作自然结束后的静息回落也保持临时图片。
- 恢复默认清空整页选择；离开页面、刷新或切换套组清空选择，不写 suite、gallery、action group、appearance refs 或 preferences。
- `npm test` 通过：308 files，3718 passed / 1 skipped；`npm run build`（含 TypeScript 检查）与 `npm run docs:check` 通过。
- 页面 focused tests 34 项通过；共享 picker 及其两个现有消费者 focused tests 共 62 项通过。覆盖跨槽位 / 筛选、自然回落 / 停止、当前桌宠隔离、src-only 图片、重播、取消 / Escape、销毁清空、坏图恢复、同 URL 不同条目的身份高亮与陈旧候选点击反馈。宿主 projection、appearance 和图库 catalog 深层快照保持不变。
- 2026-10-05 收尾：维护者查看实现后回复“好，可以提交了”；长期产品、控制台设计与隔离预览架构事实已同步，任务移动到 done。

### 浏览器验收

2026-10-05，使用 ego-browser 访问 `http://127.0.0.1:1420/?view=console&section=action-templates`，复用已有本地 Vite 服务。截图仅在本机临时保存，不作为长期原始证据。

| Viewport | DPR | 页面 client / scroll width | 主区 client / scroll width | 选图弹窗 client / scroll width |
| --- | --- | --- | --- | --- |
| 1100 × 760 | 2 | 1100 / 1100 | 880 / 880 | 758 / 758 |
| 820 × 620 | 1 | 820 / 820 | 820 / 820 | 758 / 758 |
| 560 × 420 | 1 | 560 / 560 | 560 / 560 | 510 / 510 |

- 三档页面和弹窗无横向溢出、主操作遮挡或缺图；弹窗 body 局部滚动，关闭与取消保持可见。
- 选择“工作状态”后，用该图预览待机与表情槽位模板；显式停止后 front / back 均保持该图且加载成功。切换当前桌宠动作恢复真实素材，切回模板库保留选择；恢复默认和重新进入页面恢复默认桌宠素材。
- 打开后焦点进入搜索框、背景 inert；搜索无结果展示空态；Escape 恢复入口焦点与背景；Tab 从取消循环到关闭、Shift+Tab 从关闭循环到取消。
- 共享消费者复核：蓝图 → 新增动作 → 替换图片素材，搜索“工作”显示 6 项可选择且图片加载正常，返回 / 取消后不创建动作组。

## 既有验证记录（图库改造前版本，2026-10-05）

- 71 个 focused tests、`npm test`（305 files / 3695 passed / 1 skipped）、`npm run build` 与 `npm run docs:check` 已通过。
- 浏览器验收使用 `http://127.0.0.1:1421/?view=console`，覆盖 `1100x760`、`820x620`、`560x420`；确认模板库同槽位候选替换、恢复默认、分区切换、当前动作组素材恢复，以及三档布局无横向溢出与分区重叠。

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
- 素材选择复用已有图库选择器，展示当前套组图库的全部可用图片，不按模板视觉槽位限制；上传和完整图库管理由图片库管理页承接。
- 替换后用一张页面级图片连续预览不同模板；跨视觉槽位、状态组筛选和分区切换保留选择，当前桌宠动作仍使用真实素材。离开页面、刷新、切换套组或重新进入时清空覆盖，恢复各模板默认素材。
- 点击“恢复默认”清空整页临时选择；停止和动作自然结束后的静息回落继续显示临时选择。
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

- `templateLibraryItems`：来自 runtime 已注册且通过运动契约检查的模板，携带默认桌宠预览素材和模板可用性。图库候选复用当前套组图库与系统补充素材的已有投影；页面不再使用模板条目的有限同槽位候选。
- `currentPetActionGroups`：来自 `currentSuiteGroups` 的动作组投影，携带 active suite 素材、当前生效模板和动作组上下文。

不复制模板 catalog 或 runtime contract。默认桌宠素材应从稳定的 bundled / default-suite 投影构造，不能通过当前页面的 active suite appearance 变量间接获得。

### 临时素材覆盖

页面 controller 保存一个整页临时素材选择，携带图库项身份、图片地址、名称与来源，不按视觉槽位建立多份覆盖。

preview resolver 在模板库分区使用覆盖素材；没有覆盖时使用各模板对应的默认桌宠素材，当前桌宠动作分区继续使用动作组的真实素材。隔离 session 的静息 appearance 随临时选择同步，保证停止及自然回落继续显示所选图片。覆盖状态只属于页面 controller / preview request，不进入 `ActionTemplatesViewModel` 的持久事实，也不复用 active suite 的素材引用写入路径。

图库 picker 区分预览与素材保存用途：预览只要求可显示的非空图片地址，保存继续要求可持久化的 `SuiteAssetRef`。弹窗复用共享二级窗口，关闭后恢复入口焦点；不新增 Tauri 权限。

### 页面状态与入口

- 将现有 `viewMode: "all" | "current-suite"` 收敛为语义更清楚的模式名，例如 `"template-library" | "current-pet"`；如为兼容深链保留旧值，必须在边界处转换，不让旧语义继续扩散。
- 页面状态增加整页素材选择与图库弹窗的搜索 / 开关状态；分区和状态组筛选保留选择，离开页面、销毁 session、路由切换与切换套组时统一清理。
- 保留 `stateFilter`，但在模板库中按模板基础槽位 / 状态组兼容范围筛选，在当前桌宠动作中按动作组状态组筛选；两者不能共用一个误导性的过滤解释。

## 分步交付

### Phase A：产品与数据契约

- 固定两个分区的名称、空态文案、素材来源和只读边界。
- 确认默认桌宠 bundled / default-suite 素材的稳定读取入口。
- 为模板库条目补齐按槽位的默认素材；图库候选直接复用当前图库投影。
- 为临时素材覆盖定义类型、清理时机和 resolver 优先级。
- 补 ViewModel 单元测试，覆盖 active suite 与默认桌宠素材完全隔离。

### Phase B：预览内核与素材选择

- 扩展现有 `ActionPreviewSession` / template preview resolver，让模板库素材覆盖只作用于隔离 projection。
- 实现模板库图库弹窗：复用已有搜索网格与共享二级窗口，展示当前图库全部可用图片，选择后关闭并立即刷新首播。
- 提供整页恢复默认操作；处理图片加载失败、空图库、搜索无结果和不可用模板。
- 测试切换模板、切换槽位、筛选、分区、重播、停止、自然结束、页面隐藏和销毁时的素材状态与持久化隔离。

### Phase C：页面分区与交互

- 将当前两个 tab 改为“模板库 / 当前桌宠动作”的语义分区。
- 模板库列表展示模板身份、播放语义、默认 / 已替换素材状态和试演入口。
- 当前桌宠动作列表展示动作组身份、当前模板、状态组、真实素材状态和异常回退。
- 保留共用舞台和播放控制；模板库左侧只保留当前缩略图、名称、选图与恢复默认，图库弹窗入口只在模板库显示。
- 处理两类分区的空态、缺失模板、缺失素材和不可播放状态。

### Phase D：入口与上下文

- 侧栏直接进入动作模板页时默认打开模板库。
- 蓝图 Inspector 的“查看动作模板”默认打开当前桌宠动作并带入动作组、模板和状态组上下文。
- 返回蓝图时保持现有动作组和 Inspector 上下文恢复行为，不携带模板库的临时素材覆盖。
- 检查旧 deep link / route state 与新模式命名的兼容转换。

### Phase E：验证、文档和收尾

- 补模板库 / 当前桌宠动作的页面测试、ViewModel 测试和 preview session 测试。
- 运行 `npm test`、`npm run build`、`npm run docs:check`。
- 使用本地 dev server 做 `1100x760`、`820x620`、`560x420` 三档浏览器复核，并检查图库搜索、选中态、焦点圈定与恢复、滚动、跨模板保图、停止回落、恢复默认和错误恢复。
- 更新动作模板产品说明、控制台设计说明和相关架构事实；实现完成后附验证证据，维护者验收通过后将本任务移动到 `done`。

## 验收标准

- 在任意非默认 active suite 下打开“模板库”，未主动选图时舞台仍使用各模板对应的默认桌宠 bundled 示例；当前套组图库只作为主动打开的选图候选。
- 从图库选图后，当前模板、不同槽位的其他模板及不同状态组筛选下的预览使用同一张图片，停止和自然结束后的静息回落继续使用所选图片。
- 切换到当前桌宠动作时使用真实素材，切回模板库后保留临时选择；恢复默认后整页清空覆盖，各模板回到自己的默认示例。
- 图库弹窗支持名称搜索、选中标记、空图库、搜索无结果及图片加载失败反馈；取消保持原选择和浏览位置，Escape 与关闭操作恢复入口焦点。仅有图片地址而没有稳定素材引用的图片可以用于预览，但不能通过素材保存路径写入动作组。
- 刷新、离开页面、切换套组或重新进入后，临时素材覆盖消失，suite / preferences 没有新增或修改记录。
- “当前桌宠动作”逐动作组展示 active suite 的实际模板和素材状态；同一模板被多个动作组使用时仍保留为多条动作组记录。
- 当前桌宠动作分区只呈现有可用素材的动作组；模板缺失或 fallback 的可见条目保留明确状态，不借用其他动作组素材。无可用素材的动作组过滤规则由后续运行时一致性修正统一。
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
- 跨槽位选图属于用户主动比较动作的临时预览，不代表图片已适配或保存到模板目标动作组；页面必须维持预览与素材保存的不同用途，不能借此放宽素材保存的稳定引用要求。
- 页面同时承载默认素材预览和 active suite 预览，若 resolver 复用不当，可能发生素材串用；测试必须验证两套 projection 的源地址。

### 回滚

- 保留现有动作模板页面和 `viewMode` 兼容转换；如果临时素材选择器出现问题，可以隐藏素材选择入口，模板库继续使用默认素材预览。
- 不涉及持久化 schema 迁移，回滚只需撤销页面、ViewModel 和 preview resolver 改动。

## 主要代码入口

- `src/console/action-templates-page.ts`
- `src/console/action-templates-view-model.ts`
- `src/console/action-editor-picker.ts`
- `src/runtime/action-preview-session.ts`
- `src/suite/pet-action-editor-model.ts`
- `src/suite/pet-suite-asset-resolver.ts`
- `src/console/app-section-interactions.ts`
- `src/console/action-editor-assets-state.ts`
- `src/styles/console-action-templates.css`
- `src/console/action-templates-page.test.ts`
- `src/console/action-templates-view-model.test.ts`
- `src/console/action-editor-picker.test.ts`
- `src/runtime/action-preview-session.test.ts`
