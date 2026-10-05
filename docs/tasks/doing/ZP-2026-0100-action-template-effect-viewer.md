ID: ZP-2026-0100
Kind: feature
Priority: P1
Title: 动作模板展览页与蓝图 Inspector 正式落实
Owner: qzq
Created: 2026-10-03
Updated: 2026-10-05
Scope: action-template-viewer, blueprint-inspector, action-preview, console
Source: user-confirmation-2026-10-03
Parent: ZP-2026-0010
Children: -
External-Issue: -
Severity: -
Depends-On: ZP-2026-0010
Related: docs/design/action-orchestration-workspace/INDEX.md, docs/architecture/runtime/pet-action-group-contract.done.md

# 动作模板展览页与蓝图 Inspector 正式落实

## 当前交接摘要（2026-10-04）

- 已完成：Phase A–C 共享预览内核、ViewModel / presentation、动作模板一级页、蓝图上下文跳转，以及本轮首屏视觉收敛和切换模板自动首播；D–E 的 BlueprintActionInspector 摘要、技术 disclosure、兼容性诊断和分类修复方向也已实现。
- 2026-10-04 展览页 UI 重构：页面由“工具行 + 左舞台右详情 + 底部模板轨（需滚动切换）”改为“左侧模板浏览列 + 右侧实时预览查看器”。宽窗口（>900px）下页面锁定主区可视高度、不产生页面滚动，模板列表独立滚动，切换模板不再要求滚动窗口；详情收敛为一行备注加浏览上下文（节奏、当前动作组、素材来源、不可用原因与修复方向），技术 disclosure（action id、motion token、required duration）从本页移除，由蓝图 Inspector 承接。设计文档 `control-console-ui-design.md` 已同步；`1100×760 / 960×600 / 820×620 / 560×420` 四档浏览器复核无页面级横向溢出，宽窗口无页面滚动，浅色 / 深色主题正常。
- 当前事实：动作模板页是只读理解 / 浏览入口，交互蓝图仍是唯一动作创作一级入口；预览不写入套组、触发关系或 preferences。
- 2026-10-05：模板页改为消费 V1 registry projection；builtin 定义来自 `pet-action-template-builtin.ts`，旧 review catalog 仅作为兼容诊断投影。
- 剩余工作：确认 motion metadata 的中文词汇；补验 reduced-motion、错误恢复和蓝图完整返回上下文；素材切换 / 素材 rail 与维护者三层对照面仍是后续范围。
- 2026-10-04 用户反馈「交互蓝图里循环动作不会自动回到静息」：蓝图试演改为有界 loop（`loopHold: "group-duration"`，不建立 presence lease），按动作组停留时长回落；`动作模板` 展览页与新增动作预览的租约持续观察语义不变。逐模板与真桌宠 runtime 的一一对应仍属后续范围。
- 下一步：在当前实现上完成仓库门禁和剩余浏览器证据，不重复抽取已落地的 session 或重建展览页；每次独立切片同步实现入口、验证范围和 `Updated` 日期。
- 2026-10-04 用户反馈后的预览一致性修复已完成：[ZP-2026-0102](../done/ZP-2026-0102-action-template-runtime-consistency.md)统一目标组、live playback、节奏和功耗条件，明确idle不可试演，并补旧卡片计时、同槽位多组选择和显式空素材池边界。新增正常runtime / preview直接对照及三尺寸浏览器证据，原调查基线及修复回执见[一致性调查](../../material/reports/action-template-runtime-consistency-investigation-2026-10-04.md)。本任务其他剩余范围继续按上方摘要推进。

## 2026-10-05 动作模板候选与触发语义收敛

- 蓝图 Inspector 与动作编辑器的模板候选继续保留合法的跨动作组选择，但按“当前动作组模板 / 共享代表模板 / 其他动作组模板”分组，避免把动作组与模板误认为一对一关系。
- 16 个触发 token 的名称、来源、状态组和提示语集中到 `src/state/pet-trigger-semantics.ts`，动作编辑器与交互蓝图共同消费；截图中的“摸头 / AI 动作 · 困倦”等名称不再由两个表面各自维护。
- `PetActionEditorActionGroupSummary` 输出分组候选，Blueprint workflow view model 同时保留扁平兼容字段；旧摘要 fixture 缺少分组时仍按原选项渲染。
- 本切片的验证范围：候选分组模型、蓝图 optgroup、动作编辑器下拉、触发语义交叉校验；完整仓库门禁与真实页面复核已完成。
- 收尾门禁：`npm test` 通过（306 个测试文件、3698 个用例通过、1 个跳过），`npm run build` 与 `npm run docs:check` 通过，`npx tsc --noEmit` 通过。
- 浏览器复核：在同一 WebView 任务中检查 `1100×760 / 820×620 / 560×420`，模板下拉实际生成“当前动作组模板 / 其他动作组模板” optgroup，16 个触发名称与动作编辑器一致；三档均无页面级横向溢出。截图仅作本机临时观察，未写入仓库。

## 结论先行

新增名为 **动作模板** 的只读一级页面（2026-10-02 已定名）。它与交互蓝图属于同一个控制台，但承担不同的认知任务：

- 交互蓝图继续负责状态组、触发线路、动作组和回落关系；
- 动作模板页负责回答“选中的动作模板具体怎么动、动多久、是循环还是单次”，并通过预览直接呈现动作观感；
- 预览使用一个完整的、与 runtime 对齐的隔离 runtime；切换动作模板会自动首播一次，仍提供显式的播放、重播和停止；
- 页面从控制台直接进入时，默认帮助用户浏览和理解全部可用动作；从交互蓝图进入时，则定位到当前动作组和当前模板；
- 首版只读，不在这里保存模板选择、触发关系或素材配置。

它应在控制台 sidebar 中有明确的“动作模板”入口，同时从蓝图选中动作的 inspector 中提供“查看动作模板”快捷入口。两个入口进入同一个查看器，只是初始上下文不同：直接进入强调探索和理解，从蓝图进入强调核对当前配置。返回蓝图时恢复状态组、动作选择、画布缩放、平移和 inspector 滚动位置。

产品上的理解顺序应是：**先看到动作效果，再理解动作如何被交互蓝图编排，最后才进入动作编辑或行为配置**。这层“看动作效果”不是蓝图的附属工具，而是帮助用户建立桌宠行为心智模型的第一层。

### 已确定的产品边界

本方案按目前已经统一的产品方向执行：

1. 控制台增加一个可见的一级入口“动作模板”，它是面向用户的动作展览页；
2. 展览页默认浏览全部可用动作模板，切换模板立即首播一次，仍允许手动重播 / 停止；不开放模板参数编辑，也不修改套组；
3. 交互蓝图增加动作 Inspector，在当前动作组上下文中提供紧凑的动作信息和预览；
4. 展览页与 Inspector 共享动作事实、预览 runtime、舞台和语义展示内核，但使用两套独立的页面组件；
5. 展览页承担发现与理解，蓝图承担行为编排，动作编辑承担配置修改；三者不合并成一个大组件或一个混合页面；
6. 从 Inspector 进入展览页时带入当前动作上下文，从 sidebar 直接进入时不依赖蓝图上下文。

## 当前实现状态（2026-10-04）

Phase A–C（共享 preview session、ViewModel + presentation、展览页 MVP）与蓝图 Inspector 的“查看动作模板”上下文入口已落地；本轮继续完成 D–E 的实现切片。本节记录已实现事实；后文标注“待补齐”的能力仍是交付目标，不代表已验收。

### 已落地模块

- `src/runtime/action-preview-session.ts`：共享 `ActionPreviewSession`，负责隔离 runtime 的创建、`play` / `replay` / `stop`、once 完成、loop 维持、页面隐藏停止与销毁清理。`src/playground/pet-action-workflow-preview.ts` 已改为消费该 session，playground / 蓝图试演与展览页共用同一预览内核。
- `src/console/action-templates-view-model.ts` + `src/console/action-effect-presentation.ts`：只读模板事实组合（catalog、runtime 注册、当前套组、素材解析）与 loop/once、时长及内部动效语义；页面默认详情只投影必要的播放信息和一条备注。
- `src/console/action-templates-page.ts`：一级展览页 shell（舞台、模板轨、筛选、详情、播放控制），样式在 `src/styles/console-action-templates.css`。
- `src/console/panels.ts` 注册可见一级 section `action-templates`（动作模板）；蓝图 inspector 的“查看动作模板”经 `src/console/app-section-interactions.ts` 携带动作组 / 状态组上下文进入，落地时默认“当前套组”视图并套用状态组筛选；从 sidebar 直接进入时默认“全部模板”，不伪造蓝图返回关系。
- 页面临时状态（来源、初始模板、视图与筛选）保存在 `src/console/action-editor-assets-state.ts` 的 action template state，不写入套组或 preferences。

### D–E 实现切片（2026-10-04）

- `src/playground/blueprint-action-inspector.ts` 提供独立的紧凑模板摘要：在动作组上下文中显示模板、播放类型、动效状态和停留时长，并以 disclosure 展示模板 id、基础姿态槽位、所需动作时长、回落目标、触发绑定和 motion token。
- 动作模板详情 disclosure 保留 base-slot id、runtime motion contract 兼容性诊断，以及模板或当前动作组素材不可用时的修复方向；面向普通用户的幅度、视觉效果和 handoff 文案已移除。
- 预览 HUD 已按模板未注册、运动契约不满足、素材加载失败、素材不可用和通用试演失败分类，并给出下一步修复建议；动作组缺少素材但存在 catalog 示例素材时仍保持可预览。
- Inspector 与模板页沿用同一份模板事实和预览内核；ViewModel 只投影展示 metadata，不修改套组、触发绑定或 preferences。

### Loop 播放的 presence lease 语义

loop 预览不再改写动作组 `editable.durationMs`（早期用 24h hold 覆盖的方案已移除），改为复用 runtime 的 presence lease 通道：

- `play-action-group` 携带 session 生成的 `presenceLeaseId` 与 `previewPlaybackMode: "loop"`；
- session 以 `PET_PRESENCE_HEARTBEAT_INTERVAL_MS`（15s）节奏派发 `renew-action-group-presence` 续租；
- 显式 `stop()` 通过 `stop-action-group` 释放租约；重播、页面隐藏与销毁同样终止心跳；
- 心跳停止时由 runtime 自身的 lease timeout（`PET_PRESENCE_LEASE_TIMEOUT_MS`，120s）把桌宠收回静息，不依赖 UI 侧计时兜底，也不伪造动作组停留时长。

2026-10-04 补充：蓝图试演不再沿用这条租约路径。用户反馈「交互蓝图里点循环动作不会在停留时长后回到静息」后，蓝图请求改为有界 loop（`loopHold: "group-duration"`）：保留动作组实际循环运动，但不携带 `presenceLeaseId`，由 runtime 临时态返还在 `editable.durationMs` 到期时结束试演。租约通道继续服务动作模板展览页与新增动作预览的持续观察。逐模板与真桌宠 runtime 的一一对应仍留给后续范围。

### 当前套组 / 全部模板行为

- “全部模板”列出 runtime 已注册模板；切换卡片会先停止旧预览并自动首播当前模板一次，播放控件仍可用于重播 / 停止。
- “当前套组”按动作组（而不是模板过滤结果）列出条目：卡片主标题是该动作组当前生效的模板，附动作组名、状态组与素材状态；没有可用素材的动作组明确标记“示例素材”，试演时经 resolver 回落到该模板的 catalog base asset。
- 当前套组从未选择的模板不再借用无关动作组的素材与回落故事，详情显示“未选择此模板”。
- 页面存续期只持有一个 preview session；切换模板只更新选择与详情，不重建舞台。模板基础槽位在当前套组没有对应动作组时（例如 `rest-looking`），在隔离投影副本中使用稳定的按槽位合成动作组（`action-template-preview:<slot>`），宿主 projection 不受污染。
- 重播始终作用于舞台当前展示的模板，避免切换选择后重放到过期目标；从蓝图进入时先锚定该动作组的生效模板再允许自由切换。

### 视觉与响应式修正（本轮 MVP 收敛）

- 单列断点从 760px 调整为 900px：`console-action-templates__workspace` 折为单列，详情列取消独立 max-height（回到主滚动域），舞台列最小高度 400px。
- stage sizing 修正：嵌入式 pet stage 不再被强制 `inset: 0` / 100% 宽高，尺寸交回 preview session 的 viewport fit 计算。
- 首屏详情收敛为动作名、一条备注、实际播放和节奏两项摘要；幅度、视觉效果、模板声明和 handoff 文案不再展示，素材、回落与 runtime 字段继续放在“查看动作信息” disclosure。
- 模板轨卡片只保留缩略图、名称、播放类型和当前套组 / 可预览状态，减少重复语义；选择模板自动首播一次。
- 舞台改为无外壳的轻量预览区，保留 hairline 边界与单行 HUD；移除装饰渐变和重复 eyebrow。

### 测试结果与验证基线（2026-10-04）

`npx vitest run` 定向运行四个相关文件全部通过（共 36 个用例）：`action-templates-view-model.test.ts` 7 个、`action-preview-session.test.ts` 13 个、`action-templates-page.test.ts` 8 个、`pet-action-workflow-preview.test.ts` 8 个。另由全量测试覆盖 `action-effect-presentation.test.ts` 9 个。session 测试覆盖 loop 跨 presence-lease 窗口续播、不受旧的 24h 上限约束、replay 从新起点开始、resolver 替换示例素材以及替换后仍无素材时明确失败；page 测试覆盖单一持久 session、显式停止、idle 基线播放、不可用模板门控、示例素材标记、“未选择此模板”空态与宿主投影不被合成组污染。

历史阶段回执保留：原记录的 `npm test` 为 299 个测试文件、3543 个用例通过、1 个跳过，`npm run build` 与 `npm run docs:check` 通过；该统计未绑定精确测试提交，不作为当前 HEAD 的最终门禁结论。原记录另核对仓库没有 `check:submodules` npm script，`git submodule status --recursive` 与 `git ls-files --stage` 均无子模块条目。

文档审阅复核（代码基线 `1af8ed2b`）：上述五个相关测试文件加 `src/console/app.test.ts` 共 88 个用例通过；全量 `npm test` 为 300 个测试文件全部通过、3547 个用例通过、1 个跳过。`npm run build` 与 `npm run docs:check` 也通过；本次运行包含已合入的端口冲突测试修复 `4c74b79a`，不再把本机 Vite 占用 `127.0.0.1:1420` 记录为当前门禁失败。

### 浏览器 QA 与截图证据

2026-10-03 使用 Codex In-app Browser 在 `http://127.0.0.1:1420/?view=console&section=action-templates` 复核真实 WebView 页面，四档均为 DPR 1。截图通过浏览器 tab 的临时输出查看，未保存或提交到仓库：

- `1100×760`：workspace columns `500px / 280px`，舞台 `500×322`，详情 `280×281`，模板轨 `800×182`；主页面无横向溢出。
- `960×600`：workspace columns `360px / 280px`，舞台 `360×322`，详情 `280×281`，模板轨 `660×182`；详情保持紧凑，主页面无横向溢出。
- `820×620`：单列 workspace `740px`，舞台 `740×322`，详情 `740×243`，模板轨 `740×182`；内容沿主滚动域顺序排列。
- `560×420`：单列 workspace `520px`，舞台 `520×322`，详情 `520×243`，模板轨 `520×182`；状态筛选换行，页面无横向溢出。

四档均无页面级横向溢出，舞台保持居中，窄窗口滚动归属清晰。交互复核覆盖：切换模板自动首播一次；loop 模板可重播并停止回到 idle；once 模板经过 trigger 进入 hold 后回落；当前套组视图按动作组展示并可按状态组筛选；蓝图 Inspector 的“查看动作模板”进入当前套组并带入所选动作 / 状态组，点击“返回交互蓝图”后恢复原动作组、模板选择和 Inspector。

### 本轮实现验证与浏览器复核

本轮定向测试覆盖模板详情、兼容性诊断、BlueprintActionInspector、ViewModel 投影和 focus / reduced-motion 样式契约；浏览器复核确认动作模板详情保留 base-slot id、required duration 和兼容性诊断，默认详情只展示一条备注与实际播放信息，蓝图动作组可展示紧凑摘要并展开完整技术信息。当前 1280px 宽窗口下模板页和蓝图页均无页面级横向溢出，蓝图 Inspector 宽度约 274px。

提交前完整门禁已通过：`npm test` 为 300 个测试文件、3552 个用例通过、1 个跳过；`npm run build` 与 `npm run docs:check` 均通过。reduced-motion 的真实浏览器媒体环境、错误恢复和非默认蓝图画布上下文仍需补证。

### 视觉验收范围与待补证据

上述普通动效模式下的四档布局与已列交互检查通过。页面符合当前控制台的灰白 surface、hairline 边界和青绿色选中态基线；主对象（动作舞台）、动作语义（详情）和可比较对象（模板轨）在桌面宽窗口与缩小窗口中都能被直接识别。截图仅作为本机临时观察，复现入口、viewport、DPR、尺寸指标和观察结论以上述记录为准。

这些记录不等于完整验收：尚未记录 `prefers-reduced-motion: reduce`、键盘 / focus-visible、错误恢复和空态的真实页面结果。蓝图返回记录只明确覆盖动作组、模板选择和 Inspector；`src/console/app.test.ts` 的往返用例仅断言路由和所选动作恢复，未覆盖非默认缩放、平移及 inspector 滚动值。上述场景继续作为 E 阶段待补证据，本次文档修订没有补做浏览器验收。

### 剩余待办（未完成，不视为已交付）

- BlueprintActionInspector 紧凑摘要、详情技术字段和分类失败修复方向已实现，后续只需根据真实页面反馈微调文案。
- motion preset presentation metadata 已有首版文案，`intensity / properties / summary` 的具体中文词汇仍待视觉细化阶段确认。
- 素材切换 / 素材 rail 仍是原 Phase 2 的待实现能力；当前只显示单张预览素材，不能记为已交付。
- 补齐上节列出的 reduced-motion、错误恢复和蓝图完整返回上下文验证，再按当前代码基线运行仓库门禁；键盘 focus-visible 已加入样式契约测试。
- 维护者三层对照面（Phase 3）未开始，且不作为本任务首版收尾门禁。

## 调查得到的当前事实

### 产品与信息架构

当前产品已经明确把交互蓝图作为唯一的动作创作一级入口。动作素材、动作编辑和新增动作是蓝图上下文中的内部子流程，不应重新变成并列的编辑模块。相关事实见 [动作编辑产品说明](../../product/动作编辑产品说明.md)、[动作创作收敛纲领](../../design/action-orchestration-workspace/authoring-convergence-principles.md) 和 [动作编排交互模型](../../design/action-orchestration-workspace/interaction-model.md)。

这条原则不应被扩大解释为“所有动作相关页面都必须从蓝图进入”。动作模板查看器解决的是用户理解和探索问题，应该成为控制台的独立一级页面；它不提供动作编排编辑能力，因此不会破坏蓝图作为唯一动作创作入口的定位。

蓝图当前的视觉锚点是线路和节点，预览卡服务于线路试演；节点点击只选择对象，线路点击或 inspector 的“试演动作”才触发一次隔离预览。它能证明动作被怎样执行，却不适合承载完整的动作模板浏览、比较和细节说明。

仓库还保留一份面向维护者的 [桌宠动作开发控制台](../../product/桌宠动作开发控制台.md) 定义。它要求同一个 action id 对照 canonical、authoring preview 和 runtime 三层，但当前旧的 `pet-action-review` playground 已退出正式实现。这份文档适合作为后续开发者对照面的依据，不能直接当成普通用户查看器的页面结构。

### 两个区域的组件边界

两个区域应共享底层能力，但不共享一个承担所有职责的页面组件。建议按下面的边界实现：

| 层级 | 共享或独立 | 职责 |
| --- | --- | --- |
| `ActionTemplatesViewModel` | 共享 | 将 catalog、runtime catalog、当前套组、素材和展示语义组合成只读动作事实 |
| `ActionPreviewSession` | 共享 | 创建隔离 runtime，执行 play / replay / stop，处理 once 完成、loop 停止、隐藏和销毁 |
| `PetStage` / motion layer renderer | 共享 | 以 runtime 投影渲染真实桌宠舞台和动效层 |
| `ActionEffectPresentation` | 共享 | 提供 loop/once、时长及动效内部语义；默认页面只展示必要播放信息 |
| `ActionTemplateExhibitPage` | 独立 | 一级展览页的模板浏览、筛选、舞台、详情和素材轨 |
| `BlueprintActionInspector` | 独立 | 当前动作组的紧凑摘要、上下文预览、行为关系和进入展览页的入口 |
| `ActionTemplateExhibitRouteState` | 独立 | 保存展览页临时选择、过滤器和来源上下文，不写入套组或 preferences |
| `BlueprintInspectorState` | 独立 | 保存蓝图选择、画布和 inspector 上下文，返回时恢复原工作位置 |

Inspector 可以复用 `ActionEffectPresentation` 的字段和预览按钮，但不应直接嵌入 `ActionTemplateExhibitPage`。展览页拥有自己的选择、滚动和播放生命周期；Inspector 拥有自己的动作组、触发线路和编辑上下文。

### 动作模板与动作组不是同一个对象

当前模型至少有两层对象：

| 层 | 回答的问题 | 主要事实来源 |
| --- | --- | --- |
| 动作组 | 在什么行为槽位里、使用哪些素材、停留多久、由什么触发、结束后回到哪里 | `PetSuiteActionGroupV2`、`PetActionEditorModel`、trigger bindings、runtime projection |
| 动作模板 | 这条表演采用什么运动方式、是 loop 还是 once、需要哪些 motion preset | `src/runtime/pet-action-template-catalog.ts`、`src/runtime/pet-motion-contract.ts`、`src/runtime/pet-applied-actions.ts` |

如果查看器只展示动作组，会继续把“手机动作组”和“强力回弹歪头”混成一个名称；如果只展示模板，又会失去当前套组实际使用的素材和回落上下文。页面需要明确显示两者的关系：**动作模板是主标题，动作组和当前素材是上下文**。

### 当前动作模板事实

`PetActionReviewDefinition` 当前持有 `id`、中英文名、描述、基础姿态、基础素材、`effectPresets`、`durationMs`、`playbackType`、是否需要新素材和备注。当前 catalog 有 15 个动作定义，其中 7 个是 loop、8 个是 once，另有 `idle-baseline` 这个系统基线项；runtime 通过白名单注册 11 个模板。具体事实见 [pet-action-template-catalog.ts](../../../src/runtime/pet-action-template-catalog.ts)。

动作模板的播放类型不是 UI 自由切换的字段。动作编辑器只保存模板选择，播放类型由模板决定；用户看到的应是“循环播放”或“单次播放”的解释，而不是一个可独立修改的开关。

### 当前 motion contract 能表达什么

现在有 8 个共享 motion preset：上下轻晃、轻微缩放、细小歪头、回弹过冲、停顿后释放、探头显隐、呼吸明暗、警觉弹起。每个 preset 有中文/英文语义、承载层和 once 时长元数据，其中 7 个声明了 handoff contract；`soft-opacity-breath` 的 handoff 为 `undefined`，被列为 runtime once 不安全效果，只可用于 runtime loop。once 时长元数据本身不代表可安全用于 once，仍需运动契约检查。事实来源是 [pet-motion-contract.ts](../../../src/runtime/pet-motion-contract.ts)。

`PET_ACTION_EFFECT_PRESET_PRESENTATIONS` 已为这 8 个 preset 提供 `summary`、`properties` 和定性 `intensity`，由 `action-effect-presentation.ts` 组合成 UI 文案；待确认的是具体中文词汇。精确幅度仍由 [pet-stage.css](../../../src/styles/pet-stage.css) 和 [motion-keyframes.css](../../../src/styles/motion-keyframes.css) 的 keyframe 数值决定；查看器不从 CSS 选择器反推展示语义，也不把 `px`、`deg` 等实现数值直接暴露给普通用户。

### 当前预览能力

当前存在三种不同重量的预览：

1. `src/console/panels.ts` 和 `action-editor-card.css` 中的动作卡片预览，主要是 markup、dataset 和 CSS；
2. 动作编辑器 once perceptibility lifecycle，会按原始 once duration 播放、回到 idle、hold 后重新展示，专门解决用户滚动到卡片时错过一次性动作的问题；
3. `src/runtime/action-preview-session.ts` 中的共享隔离 runtime，使用双面舞台、真实翻牌、动作生命周期、阶段回落、`play` / `stop` / `replay`，并在页面隐藏或卸载时停止和清理；`src/playground/pet-action-workflow-preview.ts` 和动作模板页均已消费它。

第三种是动作模板查看器已复用的基础，后续 Inspector 沿用同一内核。查看器不能把动作改成 CSS infinite cadence，也不能再建立一套与 runtime 平行的固定计时器。一次性动作的完成应由 runtime motion lifecycle 决定；loop 动作应保留 loop 语义并由用户显式停止。

## 为什么推荐独立一级页面

### 用户理解路径

桌宠的产品心智不是先有一张行为线路图，再从线路图推导动作，而是先看到“它会怎么动”，再理解“什么情况下会触发这个动作”。因此建议把控制台的理解路径组织成三层：

```text
动作模板          我能看到桌宠会怎么动
    ↓
交互蓝图          我能理解这些动作何时触发、如何衔接和回落
    ↓
动作编辑          我能修改素材、模板、时长和具体配置
```

这三层对应发现、理解和创作。动作模板页面是面向所有用户的入口，交互蓝图仍是行为编排的专业工作区，动作编辑继续作为蓝图上下文内的编辑子流程。

### 方案比较

| 方案 | 优点 | 问题 | 判断 |
| --- | --- | --- | --- |
| 在蓝图预览卡里继续加信息 | 实现成本低，入口近 | 预览卡已经承担线路试演；动作模板、素材、阶段、说明会挤压画布和 inspector，仍然难以浏览全部动作 | 不作为主方案 |
| 控制台一级“动作模板”页面，并支持从蓝图快捷进入 | 直接支持用户先理解动作；可以给舞台、模板列表和详情稳定空间；从蓝图进入时仍能保留上下文 | 需要新增一级入口、route、局部状态和 runtime preview adapter | **推荐** |
| 直接复活维护者动作开发控制台 | 可一次看到 canonical / preview / runtime 三层 | 面向开发者的技术对照面信息密度高，不能直接解决普通用户理解动作效果的问题 | 作为后续维护者表面 |
| 新开独立 Tauri 窗口 | 展示空间大，可做长期参考 | 增加窗口、同步、焦点和生命周期成本；当前需求还没有证明需要第二窗口 | 暂不采用 |

独立一级页面不是新的编辑器。它把“看动作效果”从蓝图的关系工作区中抽出来，使动作预览拥有稳定的舞台、播放控制和解释层，同时让新用户可以从动作本身开始认识产品。

## 推荐的信息架构

### 入口和往返

- 控制台 sidebar 增加一级入口 `动作模板`，直接进入时默认浏览 `全部模板`；
- 蓝图选中动作组后，inspector 的“动作模板”区增加 `查看动作模板`；
- 如果动作组有多个可用模板，增加 `查看全部模板`，进入后定位到当前模板；
- 从蓝图进入时，动作模板页面顶部显示 `返回交互蓝图`；直接从 sidebar 进入时显示普通控制台导航，不强制制造蓝图返回关系；
- 返回时恢复蓝图的状态组、所选动作组、缩放、平移和 inspector 滚动；
- 离开蓝图或页面隐藏时停止预览，返回蓝图后保持静息，不把历史播放误认为当前运行；
- 不在蓝图标题菜单中增加全局查看命令；全局入口由 sidebar 承担，以保持标题菜单的收敛范围。

### 页面结构

桌面宽窗口使用“左舞台、右详情、底部模板轨”的工具型布局：

```text
┌ 动作模板 · 全部模板                    返回交互蓝图* ┐
│ [全部模板] [当前套组]       [状态组筛选]             │
├───────────────────────────────┬─────────────────────┤
│                               │ 动作模板             │
│        大型桌宠舞台            │ 轻呼吸               │
│                               │ 描述                 │
│   阶段 HUD：动作执行 / 回落     │ 循环播放 · 2.4s      │
│                               │ 动效组成             │
│      播放  重播  停止           │ 上下轻晃 · 细小歪头   │
│                               │ 当前动作组 / 素材    │
├───────────────────────────────┴─────────────────────┤
│ 动作模板： [静息] [强力回弹歪头] [表情弹出] [⋯]          │
└──────────────────────────────────────────────────────┘
```

`*` 仅在从交互蓝图进入时显示；直接从控制台进入时不需要伪造蓝图返回关系。

页面的视觉顺序固定为：舞台 > 动作身份与播放类型 > 主播放操作 > 紧凑摘要；效果组成、素材、回落和技术细节进入按需 disclosure。不要用多个大 summary card 或 hero 填充首屏。

### 模板浏览

首版提供两个相互清楚的视图：

- **当前套组**：按状态组列出当前套组存在的动作组；卡片主标题是当前选中的动作模板，显示动作组名称、当前封面和素材短状态，完整回落目标进入详情 disclosure。
- **全部模板**：列出 runtime 已注册、且对当前基础姿态兼容的模板；未被当前动作组选中的模板也可以预览，但显示“示例素材 / 当前套组未选择”。

模板卡负责选择并立即首播一次，让用户不会在切换后面对静止舞台。卡片保留静态封面、loop/once badge 和极短状态，不做多个卡片同时轮播。

### 详情字段

详情按三层组织，避免把技术排障字段塞进首屏：

| 层级 | 展示内容 |
| --- | --- |
| 首屏默认 | 动作模板中文名、一条备注、所属动作组、基础姿态标签；实际 `循环播放` / `单次播放` 和节奏 |
| “查看动作信息” disclosure | 当前素材 / 示例素材、动作组停留与回落、action id、base-slot id、motion token、required duration、兼容性诊断 |
| 运行时内部 | `effectPresets`、播放类型、周期和 handoff contract 继续由 runtime 使用，不作为普通用户说明 |

素材切换 / 素材 rail 不属于当前只读 MVP；无套组素材但存在 catalog 示例素材时，详情必须标明“示例素材”并继续允许预览。

## 播放与阶段规则

### Loop

- 选择 loop 模板自动开始一次按 canonical loop 的预览；点击 `播放` / `重播` 可再次从起点播放；
- 舞台 HUD 显示 `循环播放` 和当前动作名；
- `停止` 让 runtime 回到基础状态；`重播` 从新的 loop 起点开始；
- 不显示一个会不断从 0 到 100 的假进度条。可以显示“循环中”状态或当前周期的非承诺性指示。

### Once

- 点击 `播放` 后进入真实动作 phase，使用模板要求的原始 duration；
- 动作结束后由 runtime 清掉 applied action，回到基础动效或动作组回落目标；
- HUD 依次表达 `进入`、`动作执行`、`姿态保持`、`回到静息`，阶段来自 runtime projection 和翻牌完成通知；
- `重播` 只重播最近一次有效动作；不通过 CSS infinite animation 让 once 变成 loop；
- 当前动作组停留时间比模板运动周期更长时，详情必须明确区分“运动周期”和“动作组停留”。

### 失败和不可用

- 当前素材缺失、模板不兼容、once contract 不满足或资源加载失败时，舞台显示原因和修复方向；
- 不静默替换成另一个模板或动作组；
- `prefers-reduced-motion` 下保留阶段和离散状态，不依赖连续动画传达结果。

当前实现差距是 HUD 仍主要显示“无法播放”和通用错误摘要，尚未按未注册模板、运动契约不满足、素材加载失败分别给出修复方向；这项工作归入 Phase E。只有 catalog 示例素材也不可用，或 runtime / 图片加载确实失败时，才将该项标记为不可预览。

## 数据与技术落点

### 数据组合

已落地的只读 `ActionTemplatesViewModel` 由下列事实组合而成：

1. `PET_ACTION_REVIEW_CANONICAL_ITEMS`：模板名称、描述、基础姿态、播放类型、备注和 role；
2. `getRuntimeActionTemplateCatalogEntries()`：当前 runtime 注册、兼容性、effect preset 和 required duration；
3. `createDesktopPetActionEditorModel()`：当前套组动作组、素材池、选中模板、动作组停留时长、回落和 authoring policy；
4. suite asset resolver / installed asset registry：解析当前素材和 canonical base asset；
5. runtime projection：供真实预览消费，不由查看器重新解释动作。

查看器只保存临时的 selected template、view mode、filter 和 preview phase，不写 preferences、不修改 action group、不创建 trigger binding；素材当前由选中模板的解析结果决定，切换素材 rail 仍属后续工作。

### Runtime preview adapter

“创建隔离 runtime、播放、停止、重播、页面隐藏停止、ResizeObserver fit、销毁清理”已经落在 `src/runtime/action-preview-session.ts`；`src/playground/pet-action-workflow-preview.ts` 与动作模板页共同消费该 session，蓝图上下文复用同一预览边界。

当前 session 需要保持这些边界：

- 使用 `renderPetSubjectStage` 的完整双面舞台和 `renderPetMotionLayerStack`；
- 使用 `createPetRuntime` 与 `play-action-group` command；
- 宿主只管理选择、按钮、HUD 和待播目标，once completion 由 runtime motion lifecycle 决定；
- 预览关闭自动自由活动、点击反馈、聊天 presence 和主窗口副作用；
- runtime detach 必须清理翻牌 timer、once timer、idle driver 和 DOM 回调。

对于未在当前动作组中选中的模板，preview session 会在内存中覆盖 selected applied action，并在相同 slot / 上下文可用时复用当前动作组；如果当前套组没有可用素材，则回退到 catalog 的 `baseAssetSrc`，并在详情中标成“示例素材”。这个覆盖只存在于 preview session，不写入 suite。

### 幅度和视觉效果的表达状态

共享 motion semantic 已有展示元数据，且不从 CSS 反推：

```ts
type PetActionEffectPresetPresentation = {
  summary: string;       // 例如「上下轻晃」
  properties: string[];  // 例如「垂直位移」
  intensity: 'subtle' | 'noticeable' | 'strong';
};
```

`PET_ACTION_EFFECT_PRESET_PRESENTATIONS` 仍作为同源 presentation map 提供这些只读字段，供共享投影与维护者语义使用；动作模板页默认不再把这些字段投影为普通用户说明。它不是让用户编辑幅度，也不替代 CSS keyframe 数值；精确的 px / deg、性能 profile 的降级和 handoff 仍属于 runtime / motion contract。

页面不展示定性幅度或“12px”“4°”等实现数值；精确数值继续只属于 runtime / motion contract 的维护者上下文。

## 完整开发方案

### 实现原则

- **单一动作事实源**：展览页和 Inspector 都从现有 catalog、motion contract、suite action group 和 runtime projection 组合数据，不复制一份模板定义。
- **共享预览内核**：预览 session 负责 runtime 生命周期，页面组件只负责选择、按钮、HUD 和详情，不自行重算动作时长或结束时机。
- **展示与编辑分离**：展览页的所有选择都是临时状态；Inspector 的编辑入口仍进入既有动作编辑流程，展览页不直接写入 suite。
- **模板与动作组分离**：详情中同时呈现模板运动周期和动作组停留时间，避免把两个 duration 合成一个含义不清的数字。
- **同一事实、不同密度**：展览页显示完整的人类可读说明，Inspector 显示当前动作所需的紧凑摘要；技术 token 只在高级 disclosure 中出现。
- **可停止、可清理**：切换模板、路由离开、页面隐藏和组件卸载都必须停止 preview session 并释放 timer、observer 和 DOM 回调。

### 推荐模块拆分

当前实现沿用现有 `src/console`、`src/runtime` 和 `src/playground` 结构，没有新增第二套状态管理或第二个窗口。已落地模块与剩余组件职责如下：

```text
src/runtime/action-preview-session.ts
  创建和销毁隔离 runtime
  play / replay / stop
  once completion / loop stop
  visibilitychange / ResizeObserver / detach 清理

src/console/action-templates-view-model.ts
  catalog + runtime catalog + suite + asset resolver
  当前套组 / 全部模板的只读列表
  compatibility / unavailable reason / example asset 标记

src/console/action-effect-presentation.ts
  loop/once 文案
  duration 分组
  effect preset summary / properties / intensity
  普通展示与高级 disclosure 字段

src/console/action-templates-page.ts
  一级页面 shell
  模板轨、筛选、舞台、详情、播放控制
  页面本地状态和 route context

BlueprintActionInspector（待实现的紧凑 Inspector 组件，具体文件落点待定）
  当前动作组摘要
  紧凑预览和“查看动作模板”入口
  现有编辑入口与 blueprint selection 连接
```

`src/playground/pet-action-workflow-preview.ts` 已消费 `ActionPreviewSession`；展览页复用同一 session，Inspector 当前先复用上下文入口，紧凑摘要组件仍待补齐。后续修改需保持 playground 的行为和测试，避免改变预览语义。

### 数据与状态流

页面状态建议分成三类：

| 状态 | 例子 | 保存位置 | 是否持久化 |
| --- | --- | --- | --- |
| 模板事实 | id、名称、播放类型、effect presets、required duration、兼容性 | catalog / runtime contract | 是，作为代码事实 |
| 页面临时选择 | selected template、view mode、filter、preview phase | 页面 controller / route state | 否 |
| 编辑上下文 | selected action group、suite、trigger、return target、素材配置 | suite / blueprint state | 由既有编辑流程决定 |

直接从 sidebar 进入时，`ActionTemplateExhibitPage` 读取全部 runtime 注册模板，默认选择第一个可用模板或上次页面内临时选择；从 Inspector 进入时，route context 携带 `actionGroupId`、`templateId` 和 `source=blueprint`，页面优先定位当前动作，但仍允许切换到全部模板。

建议的单向数据流如下：

```text
catalog + runtime contract + suite projection + asset resolver
                           ↓
                   ActionTemplatesViewModel
                     ↙                 ↘
        ActionTemplateExhibitPage    BlueprintActionInspector
                     ↓                 ↓
             ActionPreviewSession  ActionPreviewSession
                           ↓
                   shared PetStage renderer
```

页面组件不应直接修改 catalog、suite 或 runtime projection。`play` 命令只创建临时 applied action；`stop`、once completion 和卸载都回到预览 session 的生命周期边界。

### 路由与上下文

- 新增可见的 `action-templates` console section，沿用现有 console section routing，不单独开 Tauri 窗口。
- 允许使用 `templateId`、`actionGroupId`、`source` 等可序列化上下文进入页面；不要把完整 suite 或运行时对象放进 URL。
- 从 Blueprint Inspector 进入时记录最小返回上下文：状态组、动作组、画布缩放、画布平移和 inspector 滚动位置。
- 返回蓝图时恢复上下文并让桌宠保持静息；历史的展览预览不得继续影响主窗口 runtime。
- 从 sidebar 直接进入时，页面显示普通控制台导航；返回不会伪造一次蓝图回退。
- 页面切换模板只更新局部临时状态；浏览器刷新或离开页面后，不保证保留临时选择。

### 剩余实施顺序

1. **已完成共享 session**：playground 的 runtime 创建、播放、停止、once 完成、可见性暂停和销毁逻辑已抽成可测试的基础模块。
2. **已完成 ViewModel 与 presentation**：catalog、runtime 注册情况、当前套组素材和展示 metadata 已组合成只读数据结构，并覆盖空素材、兼容性失败和示例素材状态；中文词汇仍待确认。
3. **已完成展览页 MVP**：舞台、模板轨、摘要、筛选和显式播放控制已接入；选择模板只自动首播当前一项。
4. **已完成一级导航**：`action-templates` section、页面标题、返回 / 导航语义和直达入口已落地。
5. **部分完成 Blueprint Inspector**：上下文跳转已落地；紧凑摘要、技术详情和更明确的失败修复方向仍待补齐。
6. **待完成表达收尾**：确认 8 个 motion preset 的中文 summary / properties / intensity，并按失败类别提供修复方向。
7. **待完成 E 阶段回归**：补验 reduced-motion、键盘 / focus-visible、空态 / 错误恢复、完整返回上下文和最终仓库门禁。

### 测试与验证方案

实现过程中每个阶段都应保留可验证的检查，而不是最后一次性依赖人工观察：

- **ViewModel 单元测试**：验证全部模板、当前套组、示例素材、兼容性失败、loop/once 字段和 duration 分离；
- **Preview session 单元测试**：验证 loop 只有显式 stop 才结束，once 按 runtime duration 完成并回落，重复 play 会取消旧目标，detach 会清理 timer 和 observer；
- **Presentation 单元测试**：验证每个 effect preset 都有可读 summary、properties 和 intensity，未声明 metadata 时出现明确的 fallback，而不是空白标签；
- **Blueprint integration 测试**：验证 Inspector 只读摘要、当前动作组定位、进入展览页携带上下文、返回恢复选中动作、画布缩放 / 平移和 inspector 滚动状态；
- **展览页 UI 测试**：验证切换模板自动首播当前一项，play/replay/stop 生效，页面不会写入 suite 或 trigger binding；
- **浏览器视觉验收**：至少覆盖 1100×760、960×600、820×620、560×420；检查舞台、详情和模板轨的滚动归属、无横向溢出、空态、错误修复文案、reduced-motion、键盘顺序 / focus-visible，以及返回后的缩放、平移和 inspector 滚动位置；
- **仓库门禁**：完成实现后运行 `npm test`、`npm run build` 和 `npm run docs:check`，UI 改动按 z-pet UI workflow 进行浏览器验收。

### 分阶段交付物

| 阶段 | 当前状态 | 交付物 / 剩余工作 |
| --- | --- | --- |
| A 基础抽取 | 已完成 | `ActionPreviewSession`、生命周期测试，playground 与展览页共享预览内核 |
| B 数据与语义 | 已完成，文案待确认 | `ActionTemplatesViewModel`、presentation metadata、兼容性和空态模型 |
| C 展览页 MVP | 已完成 | 一级入口、模板浏览、舞台、详情、play/replay/stop，不修改配置 |
| D Inspector 接入 | 部分完成 | 上下文跳转和返回基础已落地；紧凑摘要、技术详情待补 |
| E 视觉与回归 | 待完成 | reduced-motion、键盘 / focus、错误恢复、完整返回状态、文档与全量检查 |

## 产品决策与阶段摘要

### Phase 0：已确定的产品方向

2026-10-02 维护者裁决确认：

- 一级页面名称定为“动作模板”；
- 直接从控制台进入时默认浏览全部 runtime 模板，不做“最近使用”首屏；
- 首版严格只读，不提供“应用模板”或参数编辑；
- 当前套组缺少素材时，允许使用 catalog base asset 作为“示例素材”继续预览，详情中明确标记；
- 展览页与 Blueprint Inspector 共享预览内核和 presentation，但使用两套页面组件；
- 维护者三层对照面不进入首版交付。

仍需在视觉细化阶段确认 `intensity / properties / summary` 的具体中文词汇。

### Phase 1：只读查看器 MVP（已交付切片）

- `action-templates` 一级 console section、蓝图 inspector 上下文入口和直达导航已落地；
- 已复用 active suite 的动作组、素材池和 runtime 注册模板；
- 通用 isolated runtime preview session 已从 playground 抽出并由页面消费；
- stage、play/replay/stop、loop/once badge、阶段 HUD、模板轨和基础详情已交付；
- 查看器保持只读，不保存配置，不接主窗口；
- 普通动效模式下已用 1100×760、960×600、820×620、560×420 做页面复核，完整 E 阶段证据仍待补齐。

### Phase 2：表达力补齐（部分交付）

- motion preset presentation metadata 已落地，具体中文词汇仍待确认；
- “当前套组 / 全部模板”筛选和状态组筛选已交付，素材 rail 仍未实现；
- 模板运动周期、动作组停留和回落目标已分开表达；
- 不可用、示例素材和基础空态已接入，分类错误原因、修复方向和 reduced-motion 真实页面证据仍待补齐；
- 从查看器回到蓝图的基础上下文反馈已落地，缩放、平移和 inspector 滚动位置的完整恢复仍待验证。

### Phase 3：维护者对照面（可选）

- 在高级或开发者入口提供 canonical / authoring preview / runtime 三栏对照；
- 显示 action id、motion token、base slot、兼容性和差异原因；
- 继续只读，不成为新的模板事实源；
- 与 [桌宠动作开发控制台](../../product/桌宠动作开发控制台.md) 的长期定义对齐。

## 验收标准

产品与 UI 验收至少应能回答：

- 用户不用打开交互蓝图，也能从一个明确的一级入口浏览动作并理解其效果；
- `loop` 与 `once` 的视觉与文案区别清晰；
- once 动作按原速播放一次后回到基础状态，不被伪装成 loop；
- 动作方式、节奏、备注和素材来源可读；
- 切换模板会自动首播当前一项，且不会自动轮播全部动作；
- 查看器不修改套组、模板选择、素材池或触发关系；
- 预览与 runtime 的动作、翻牌、duration、handoff 和回落一致；
- 页面隐藏、切换动作、停止和卸载不会留下 timer、过期 DOM 写入或主窗口动作；
- 宽窗口、窄窗口和 reduced-motion 下没有横向溢出、卡片遮挡或无法理解的空态；
- 从蓝图进入并返回后，原有工作上下文完整恢复。

## 非目标、风险与开放问题

### 非目标

- 不在查看器中编辑触发线路、状态组或动作组关系；
- 不把查看器变成第二个动作编辑器；
- 不在普通用户表面暴露技术 token、CSS 数值或 provider / runtime 调试信息；
- 不自动轮播全部动作，不让多个 runtime 同时播放；
- 不通过新建一套 preview-only action schema 绕开现有 catalog 和 runtime contract。

### 风险

- 如果直接复用现有动作卡片 preview，会继续累积 CSS 特判并与 runtime 漂移；
- 如果把“模板周期”和“动作组停留”合成一个 duration，用户会误解 once/loop 的行为；
- 如果把当前套组素材和 catalog 示例素材混在一起，用户会误以为预览就是其已保存配置；
- 如果把“动作模板”页做成编辑器或加入模板应用能力，可能模糊“交互蓝图是唯一动作创作一级入口”的收敛原则；
- 如果没有 shared presentation metadata，幅度文案容易和 CSS 实际表现失配。

### 裁决记录与遗留问题

2026-10-02 维护者裁决：

1. 页面正式名称采用 **动作模板**；
2. 直接从控制台进入时，首屏默认看全部 runtime 模板，不使用最近使用集合；
3. 首版严格只读，不提供“应用此模板”快捷动作；
4. 当前套组没有素材时，允许使用 catalog base asset 作为“示例素材”继续预览。

仍待裁决（不阻塞首版）：

5. 维护者三层对照面是否与普通查看器共用 route，还是以后单独放在高级 / 开发者入口？（Phase 3 可选项）
