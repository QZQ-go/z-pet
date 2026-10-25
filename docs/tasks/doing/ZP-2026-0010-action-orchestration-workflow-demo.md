ID: ZP-2026-0010
Kind: feature
Priority: P1
Title: 桌宠交互蓝图工作区开发路线
Owner: qzq
Created: 2026-09-04
Updated: 2026-10-25
Scope: action-orchestration
Source: docs/navigation/2026-09-04-action-orchestration-workflow-ui-research.md
Parent: -
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/design/action-orchestration-workspace/README.md

# 桌宠交互蓝图工作区开发路线

## 当前交接摘要（2026-09-16）

- 已完成：蓝图已成为正式动作创作入口；独立动作节点与单动作素材流程见 [ZP-2026-0014](../done/ZP-2026-0014-blueprint-independent-action-nodes.md)，折叠导航与进入创作规则见 [ZP-2026-0034](../done/ZP-2026-0034-console-collapsible-navigation.md)。画布平移、缩放已实现；2026-09-16 起采用统一输入规则并移除设备选择（见下方记录）；不再按早期 standalone demo 的能力上限推断现状。
- 当前事实：[动作编辑产品说明](../../product/动作编辑产品说明.md)、[工作区交互模型](../../design/action-orchestration-workspace/interaction-model.md)。任务不绑定早期开发分支，工作位置以实际 checkout 为准。
- 顶部命令收敛：新增动作已进入“交互蓝图 ▾”菜单，状态组下拉与其统一样式和键盘行为；不恢复设备选择。设计依据见 [0011](../../design/action-orchestration-workspace/decisions/0011-blueprint-title-menu.md)，验收见下方记录。
- 已完成独立切片：[ZP-2026-0037](../done/ZP-2026-0037-blueprint-canvas-workspace.md) 已交付全幅画布、窗口控件行工具、固定预览与按需属性卡，并完成自动检查和三档浏览器验收；下方早期常驻侧区及窄窗口顺序布局记录保留为历史，当前设计依据为 [0009](../../design/action-orchestration-workspace/decisions/0009-canvas-first-workspace.md)。
- 本次输入适配已验收：2026-09-16，维护者实际操作后确认“手感没问题”，统一输入完成自动检查与人工体验验收。后续继续推进前，先对照当前产品与设计确认剩余范围，再以可独立验收的切片推进。保留 doing 不代表下方早期 Wave 清单全部仍待实现。
- 节点卡信息层级收敛：2026-10-04 起动作节点只保留封面、名字、素材计数与异常状态标记，素材明细、模板、时长、回落目标与常态状态 chip 统一由 inspector 承接；画布几何收紧后常见控制台宽度下自适应缩放回到 95-100%。设计依据见 [0012](../../design/action-orchestration-workspace/decisions/0012-node-card-visual-first.md)，验收见下方记录。
- inspector 信息层级收敛：2026-10-25 起选中动作的卡片按身份与触发 chips → 异常修复提示 → 动作素材 → 行为参数 → 折叠的「动作信息」→ 试演命令排序，取消「触发摘要」「动作模板摘要」两个只读章节。设计依据见 [0028](../../design/action-orchestration-workspace/decisions/0028-inspector-action-first-hierarchy.md)，验收见下方记录。
- inspector 素材网格：2026-10-25 起动作素材改为三列等宽图卡，正常项只显示图像，封面与禁用保留角标，超过三张自然换行；点击预览与管理素材语义不变。设计依据见 [0029](../../design/action-orchestration-workspace/decisions/0029-inspector-material-thumbnail-grid.md)，验收见下方记录。
- 素材管理页套组式大图卡片：2026-10-25 起素材池复用桌宠套组卡，媒体区在上、信息与操作在下，默认三列并排（960px 两列、760px 单列），约 3:4 的素材显示约 179×240；点击媒体区打开大图预览，Escape 先关预览并恢复焦点。管理页保留常驻编辑操作，不照搬 inspector 的纯图卡。设计依据见 [0030](../../design/action-orchestration-workspace/decisions/0030-material-pool-suite-style-grid.md)，验收见下方记录。
- 下方按日期保留探索、实现和验收历史；早期“当前”“待决策”和旧归档路径只描述当时上下文，不作为新的开工指令。

## 素材管理页套组式大图卡片（2026-10-25）

维护者看到 inspector 素材摘要改为一排多张后，指出「管理素材」页同样适合横向铺开。核对确认该页卡片本身已是图左、文案中、按钮右的横条，但每张独占一行：弹窗内容宽约 884px，名称短时中部大片空白，三张素材仍占约 264px 首屏高度。

两列落地后维护者先后指出：72×72 方形媒体框不适合约 3:4 的竖长素材，`contain` 后实际只画出约 37×56；改成 96×120 竖框后仍然无法一眼分辨同一组的三张害羞素材。最终按桌宠套组页的办法改为「上下布局、横向排列」：卡片复用套组卡结构，媒体区通栏高 260px，图片按比例 `contain` 后实测 179×240；名称与状态在图下，停用 / 设为封面 / 移除在卡片底部常驻。列表默认三列，`max-width: 960px` 两列，`max-width: 760px` 单列并限制 340px 居中，与 `.pet-console-suite-list` 的回退一致。

媒体区是按钮，点击打开大图预览（图片区 343×460、带名称脚注、背景模糊、`×` 与背景点击关闭），Escape 先关预览并把焦点还给缩略图。管理页的主要任务是启停、设封面与移除，因此不照搬 inspector 的三列纯图卡（inspector 是只读摘要，管理页操作必须常驻）。素材数据、保存链路、添加与移除流程均未改动；渲染改动在 `src/console/action-editor-material-pool.ts`，预览事件与焦点恢复在 `src/console/action-editor-panel.ts`，样式在 `src/styles/action-editor-material-pool.css`。

浏览器 QA（2026-10-25，ego-browser，DPR 2，真实入口 `http://127.0.0.1:1420/?view=console&section=blueprint`，选中「害羞反馈组」打开「管理素材」）：`1100x760` 弹窗主体 918×601，列表 882、三列各 287、媒体区 285×260、图片 179×240、卡片高 368，操作行单行；`820x620` 两列各 370，图片同为 179×240，列表高 745 需要滚动；`560x420` 单列 340 居中，图片 179×240。三档页面与弹窗 `scrollWidth` 均等于 `clientWidth`，无横向溢出、按钮越界或名称截断。点击「交互反馈 · 害羞」媒体区后预览显示，图片区 343×460、脚注为素材名、焦点进入关闭按钮；Escape 关闭后焦点回到该缩略图，弹窗保持打开；「完成」按钮正常关闭弹窗。Tab 序列覆盖三张素材的操作，封面卡的 disabled「设为封面」被正确跳过。

验证：`npm test`、`npm run build`、`npm run docs:check` 通过；`src/styles-action-editor.test.ts` 锁定三列、960px / 760px 回退、260px 媒体区与预览层规则，`src/console/action-editor-panel.test.ts` 覆盖预览打开、关闭与焦点恢复。截图仅保留本机会话，不提交 Git。

首次验收发现进场时图片会按固有尺寸撑开卡片、hover 后才收缩：flex 容器里的百分比 `max-height` 在图片参与布局前形成循环依赖并被忽略。改为绝对定位 + `calc(100% - 20px)` 固定可用区域后，初始渲染与 hover 后媒体区均为 285×260、图片框 265×240、卡片 368，量测一致。

## Inspector 动作素材三列网格（2026-10-25）

维护者确认 3 / 3 素材纵向列表浪费横向空间，并批准按图片库的媒体优先方式改为三列图卡。实现保留现有 `renderMaterialThumb` 和大图预览，正常素材不再重复可见的「素材 N / 已启用」；素材名进入悬停提示、无障碍名称与预览标题，封面、禁用、无图和空态仍有明确表达。网格完整渲染全部素材，第四张起自然换行，不引入横滚或 `+N` 截断；管理素材及保存链路不变。长期规则见 [0029](../../design/action-orchestration-workspace/decisions/0029-inspector-material-thumbnail-grid.md)。

浏览器 QA（2026-10-25，Kimi Code 内置浏览器，DPR 2，真实入口 `http://127.0.0.1:1420/?view=console&section=blueprint`）：设置 `1100x760` 时实际 CSS viewport 为 `1034x714`，另验证 `820x620`、`560x420`；三档截图未见页面级横向溢出、卡片重叠或图片裁切，三张图卡保持一排，行为参数前移，单素材靠左。大图点击、素材名标题、Escape 关闭与焦点轮廓正常。第四张、封面加禁用、无图组合由 jsdom 覆盖，不冒充本机套组状态。

验证：蓝图 demo 84 项通过；`npm test`（370 文件 / 4963 项通过、1 项跳过）与 `npm run build` 通过。截图仅保留本机会话，不提交 Git。

## inspector 信息层级收敛（2026-10-25）

维护者审阅选中「害羞反馈组」的属性卡后指出，顶部「触发摘要」与「动作模板摘要」并不重要，应是二级信息。核对确认这两段是同一批事实的第三遍陈述：触发入口在画布上就是 inbound 线路与边标签，行为参数还有可逐条修改的「触发方式」选择器；回落目标在 view model 里是状态组常量（`STATE_GROUP_FALLBACK_LABEL[stateGroupId]`），画布 hub 已写明；模板 / 播放类型 / 动作组停留正是行为参数控件的只读副本。与此同时「模板回退 / 无可用素材」的修复指引被埋在这两段中段。

实现：`src/playground/blueprint-action-inspector.ts` 拆为修复提示、模板回退 chip 与折叠的「动作信息」三个导出；`renderInspector()` 重排为身份（标题 + 触发 chips + 异常 chip）→ 修复提示 → 动作素材 → 行为参数 → 折叠的动作信息 → 试演命令。触发入口以标题下一行只读 chips 表达（未连接动作显示「未连接」），回落目标、播放类型、动效组成、模板与姿态槽位、动效与绑定 token 合并进默认收起的 disclosure；可编辑态播放类型已由行为参数展示，折叠区不再重复。样式复用 `.pet-ui-disclosure` / `.pet-ui-list-row` / `.pet-ui-tag`，仅新增 chips 容器与折叠区密度、发丝线规则。决策与边界见 [0028](../../design/action-orchestration-workspace/decisions/0028-inspector-action-first-hierarchy.md)。

浏览器 QA（2026-10-25，ego-browser，DPR 2，选中「害羞反馈组」）：`1100x760` 卡片内容 940px（旧顺序约 1330px，移除的两段实测 153 + 239px），滚动宿主 610px，首屏可见身份、3 条素材与行为参数前两项；折叠区 40px。`820x620` 卡片宽 270px，两枚触发 chip 单行 176px；`560x420` chip 折两行、缩放 65%，三档 `scrollWidth` 均无横向溢出。standalone 审阅帧保持只读，播放类型仍由折叠区承接且无修复提示误报。验证：`npm test`（370 文件 / 4960 项）、`npm run build`、`npm run docs:check` 通过；demo 测试新增旧摘要章节不存在、chips 与折叠区内容、章节顺序、可编辑态不重复播放类型、修复提示前置与未绑定触发只保留来源 chip 六项断言。截图仅本机保存，不提交 Git。

## 蓝图 playground 默认框架纵向溢出修复（2026-10-12）

2026-10-12 阴影收敛验收时发现 `?view=playground` 默认框架 1100×760 下 stage 有 36px 竖向滚动、底部锚定的缩放工具条与创建动作低于首屏约 16px，当时按“inspector 内容撑高 workspace”记入遗留。本次复查实测纠正该判断：inspector 为绝对定位浮层且内部滚动正常，真实原因是 demo 窗口高度 `min(820px, calc(100vh - 28px))` 未扣除默认框架 ≤1120px 时折成顶部横条的导航区（64.4px），36px ≈ 64.4px - 28px。修复：stage 对蓝图 demo 提供 `minmax(0, 1fr)` 行，demo `align-self: stretch` 且 `min-height: 0`，窗口收缩进 stage 实际高度；画布与 inspector 的内部滚动责任不变，standalone 入口与控制台蓝图页不受影响。

浏览器 QA（2026-10-12，headless Chrome，DPR 2）：`?view=playground` 1100×760 / 820×620 / 560×420 / 1454×820 四档 stage scrollHeight = clientHeight、document 无溢出；缩放工具条与创建动作底部距视口底 20px（560 档 16px），修复前分别低首屏约 16 / 20px；选中节点后 inspector 保持内部滚动（1100 档 801px 内容收于 655px 宿主）。standalone 三档度量与修复前逐项一致（窗口 720 / 580 / 380，工具条底部 740 / 600 / 404）；控制台蓝图页 1100×760 document 无溢出。新增 styles-playground 契约锁定 stage 行与 demo 对齐规则。验证：`npm test`（337 文件 / 4268 项）、`npm run build`、`npm run docs:check`、`git diff --check` 通过。截图仅本机保存，不提交 Git。

## 节点卡视觉优先收敛（2026-10-04）

维护者反馈节点卡内容过多、字图过小（实际生效封面 48px、标题 12px、素材缩略图 22px、触发标签 10px，常见窗口缩放约 74%），要求节点优先展现素材、触发方式与名字，其余折叠进二级界面。调查确认节点上的计数、模板、时长、回落目标和状态 chip 在 inspector 均有完整副本，折叠零信息损失。第一版保留了 32px 素材缩略图条，维护者验收后确认多张小图仍无辨认价值，最终只留封面与标题。

实现：动作节点只保留封面（96px）、名字（14px）、素材计数行（素材 N 张）与异常 chip（仅 warning / danger）；hub 瘦身为一行标题加一行角色说明；触发标签 10px → 12px；节点 260×118px，行高 148px，图宽 770px（x 480，portY 57）。交互语义（线路触发、节点选择、选中 / 执行分离、绿色已到达节点）不变，落点集中在 `renderActionNode` / `renderHubNode` 与 `playground-action-orchestration-workflow.css`。

验证：`npm run build` 通过；蓝图相关测试（demo、view-model、console app、action-editor、console-smoke）通过；`npm run docs:check` 通过。工作区同时存在的模板 / 动效收敛 WIP 使 `npm test` 全量有 18 项失败（runtime、orchestrator、templates 等 6 个文件），已在干净 HEAD worktree 验证 251 项全部通过，确认失败与本次改动无关、属 WIP 中间态。

浏览器 QA（2026-10-04，Ego Chromium，DPR 2）：正式入口 `http://localhost:1420/?view=console&section=blueprint`，`1100x760` / `820x620` 缩放 100%、`560x420` 缩放 65%，三档 scrollWidth 均等于视口宽度，无横向溢出；节点封面、名字、计数与触发标签清晰可读。选中节点后 inspector 完整呈现触发摘要（含回落目标）、模板摘要、素材与行为参数；1100 档预览按既有 900px 规则默认折叠。standalone 入口 95% 缩放正常；异常态 chip 渲染条件经 jsdom 验证（无素材节点渲染 chip、常态节点不渲染，临时测试验证后删除）。截图仅本地保存，不提交 Git。

## 标题菜单与状态组下拉统一（2026-09-16）

维护者确认将右上角新增动作收进“交互蓝图 ▾”标题菜单，随后要求旁边状态组选择器统一样式。顶部继续占一行，两个入口共用透明底、箭头、圆角、边界和菜单行样式；状态组使用 listbox / option 与勾选标记，命令使用 menu / menuitem，输入设备切换不再出现。标题菜单第一项在非静息组提供“新增动作…”及当前状态组摘要，下方提供重置画布和预览折叠。

两个下拉复用 `src/playground/pet-action-workflow-dropdown.ts` 的焦点、方向键、Home / End、Escape、Tab、外部关闭及互斥行为；标题、状态组和画布共用原有状态与创建路径。收起预览不重建 runtime，重复选择当前状态组不清除节点或停止试演。shell 移除重复静态标题，领域 renderer 负责标题命令。

验证：`npm test`（217 文件 / 2192 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。新增回归覆盖键盘与焦点、Escape 保留所选节点、静息组隐藏新建、状态与菜单摘要同步、重复选择不重置、预览与重置命令复用和卸载清理；控制台与 standalone 的新建入口测试覆盖标题栏挂载及单次导航。

浏览器 QA（2026-09-16，Ego Chromium）：正式入口 `http://localhost:1420/?view=console&section=blueprint`，`1100x760` / `820x620` / `560x420`、DPR 1 的 document、main、canvas 均为对应视口宽度，scrollWidth 等于 clientWidth。两个触发器保持 30px 高；命令弹层 234x109px，状态弹层 190x160px，各档均在视口内。截图已本地查看，菜单文字、当前项、预览与角落工具正常；弹层临时覆盖画布符合预期。窄窗口预览默认折叠，标题菜单文案同步为“展开实时预览”。正式浏览器的已安装套组缺少本机素材解析，节点沿用原有“无素材”占位；默认 standalone 素材用于试演检查。

实际操作验证“表情 → 新增动作”预填表情状态组，取消返回保留状态组；Tab 从命令菜单移到状态组入口，方向键 / Home / Enter 可选中静息，静息菜单首项为重置；Escape 恢复入口焦点。补充 `#app[data-os="mac"]` 的浏览器布局模拟：`560x420`、DPR 2 时标题菜单左边界 120px，菜单完整位于视口并避让系统按钮安全区；覆盖侧栏打开后菜单关闭。此项为布局模拟，未替代原生 WebView 窗口拖动验收。截图仅本地保存，不提交。

standalone 入口 `http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone` 在 `560x420`、DPR 2 下 document clientWidth / scrollWidth 均为 560px，状态弹层右边界约 475px；默认素材无可见破图。选中摸头反馈组并播放后，通过标题菜单展开预览，节点仍被选中、runtime 处于 action、菜单关闭，试演连续。

## 统一画布输入（2026-09-16）

维护者选择统一规则：鼠标和触控板滚动均平移，Ctrl/⌘＋滚动或捏合缩放；补充 Shift＋滚轮横向平移。移除设备选择与空的视图菜单，删除平台推断及本机输入偏好的读写；既有缩放按钮、锚点、拖动和 WebKit 手势去重继续保留。设计依据见 [0010](../../design/action-orchestration-workspace/decisions/0010-unified-canvas-input.md)。

验证：`npm test`（217 文件 / 2188 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。回归覆盖旧本机偏好不影响新规则、跨平台一致、存储不可用、像素 / 行 / 页滚动、Shift 横向滚动、Ctrl / Meta 缩放、指针锚点、Chromium 捏合比例、WebKit 手势去重、页面往返保留平移，以及选择和试演连续性。

浏览器 QA（2026-09-16，Ego Chromium，DPR 1）：正式入口 `http://localhost:1420/?view=console&section=blueprint` 在 `1100x760`、`820x620`、`560x420` 的 document / main / canvas 宽度均为各自 viewport 宽度，scrollWidth 等于 clientWidth，无页面横向溢出。角落工具保持 180x40px，均可完整操作；缩放比例、按钮与固定预览没有重叠。较窄两档的预览按既有规则折叠。截图已本地查看，不提交 Git。

正式页面注入单次浏览器 wheel：25x60px 滚动对应 -25/-60px 平移，缩放不变；Meta＋滚动按 1.12 倍缩放，指针锚点误差小于 0.001px；Ctrl-wheel 编码按 1.5 倍还原，浏览器 visualViewport.scale 仍为 1；Enter 可激活缩放按钮且焦点可见。standalone `http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone` 在 1100x760 验证双轴和 Shift 平移，无设备选择或页面溢出。以上是 Agent 的浏览器注入与模拟事件证据，本轮未另做原生 WebKit 自动验收。

人工验收（2026-09-16）：维护者完成实际操作后确认“我已经测过了，手感没问题”，并要求在当前分支提交推送。统一输入的实际手感验收通过。

## 触控板输入适配（2026-09-10，设备模式已由 2026-09-16 统一规则替代）

```text
Surface lane: desktop authoring workspace
Current object: 当前状态组的动作节点与触发线路
Primary user task: 触控板双指平移、捏合缩放；鼠标滚轮缩放
Main layout: 沿用画布、预览和 inspector 分区
Information hierarchy: 动作与线路优先，输入方式在工具栏就地选择
State expression: 明确的触控板 / 鼠标模式，缩放比例连续反馈
Action area: 画布直接操作，工具栏提供输入方式、缩放与重置
Density budget: 输入选择器 78x24px，沿用紧凑工具栏
Scroll owner: 画布消费双指滚动，外部与 inspector 保持原滚动责任
Anti-pattern to avoid: 按滚动量猜设备、捏合重复缩放、应用层额外惯性
Standalone QA URL: http://localhost:1422/?view=playground&demo=action-orchestration-workflow&frame=standalone
```

Mac 默认触控板，其余平台默认鼠标；用户选择持久化到本机 localStorage，存储不可用时仍保留当前工作区选择。触控板滚动按屏幕像素沿两轴平移，捏合按手势比例缩放；鼠标以 100px / 3 行 / 1 页为一个归一化步长，每步缩放倍率 1.12，单次事件最多 3 步。此步长是产品初始调校值，非跨设备硬件标准。缩放仍锚定指针，左键与中键拖动、缩放边界、重置及试演语义保持既有契约。

Chromium 的 ctrl-wheel 捏合按 `exp(-deltaY / 100)` 还原手势倍率，依据其 [触控板事件编码实现](https://github.com/chromium/chromium/blob/3b54b6aa8be4525318436d271397fc7d90c21da4/content/browser/renderer_host/input/touchpad_pinch_event_queue.cc)。WebKit 接入 `gesturestart/change/end`，用相邻累计 scale 的比值更新缩放，并取消默认事件及屏蔽会话中的 wheel，避免同一次手势重复缩放；依据 [WebKit 回归测试](https://github.com/WebKit/WebKit/blob/main/LayoutTests/fast/events/gesture/wheel-from-gesture.html)。会话跨试演重绘继续，结束、失焦、切换模式和卸载时清理。

验证：`npm test`（201 文件 / 1962 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 通过。新增用例覆盖平台默认与本机选择、存储不可用、双轴平移、Chromium 捏合比例与锚点、WebKit 累计 scale 与重复事件、试演重绘及手势清理。

浏览器 QA（2026-09-10，DPR 1）：Chrome 与 WebKit 26.0 均通过 standalone 的 `1100x760` / `820x620` / `560x420` 检查，无页面横向 overflow、无可见破图，输入选择器保持 78x24px、工具栏高度 26px。Chrome 补充 `390x844`，两种引擎均检查正式控制台 `1100x760`；截图人工检查确认工具栏无重叠、桌面分栏与窄窗口顺序布局正常。Playwright wheel 输入验证双轴平移 32x64px、鼠标滚轮倍率 1.12 和刷新后模式记忆；模拟 Chromium ctrl-wheel 与 WebKit gesture 事件验证 1.5 / 1.3 倍率、指针锚点误差小于 0.1px、同一次捏合不重复缩放。WebKit 初次因驱动版本不匹配启动失败，改用本机已有的匹配驱动后通过。截图位于本机 `/tmp/zpet-trackpad-*.png`，不提交；尚未用实体 MacBook Air 触控板验收手感。

## 画布平移与滚轮缩放（2026-09-10）

```text
Surface lane: desktop authoring workspace
Current object: 当前状态组的动作节点与触发线路
Primary user task: 拖动浏览画布、围绕指针缩放、选择与试演动作
Main layout: 既有工具栏 + 画布 + 预览 + inspector
Information hierarchy: 动作与线路优先，缩放比例保留在工具栏
State expression: grab / grabbing，点击与拖动按移动阈值区分
Action area: 画布直接操作；工具栏保留缩放与重置
Density budget: 沿用现有字号、间距、工具栏尺寸
Scroll owner: 画布自由平移，inspector 与窄窗口外层各自滚动
Anti-pattern to avoid: 拖动结束误触试演、缩放重建预览、相机位置丢失
Standalone QA URL: http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone
```

实现滚轮围绕指针缩放（25%-200%）、左键或中键拖动平移；拖动超过 4px 后才捕获指针，松开后屏蔽误点击。网格随画布移动和缩放，按钮缩放以视口中心为锚点，重置恢复自适应缩放与初始位置。视口状态改为有符号平移量，并跨选择、试演阶段更新和内部编辑往返保留。

同步补足动作节点行距，避免现有素材与状态内容超出行高后压住下一节点。画布视口显式设置最小宽度为 0，避免图形缩放改变 grid 视口宽度与缩放锚点。

验证：`npm test`（201 文件 / 1955 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 通过。新增测试覆盖滚轮锚点、line/page delta、缩放边界、拖动误触屏蔽、试演重绘中的拖动、取消与清理，并更新控制台素材管理往返的平移恢复用例。

浏览器 QA（2026-09-10，DPR 1）：本次独立 dev server 使用 `http://localhost:1422`，standalone 路径同上；`1100x760` / `820x620` / `560x420` 的画布视口分别为 `760x659` / `510x519` / `538x445`，自适应缩放分别为 80% / 50% / 55%。补充 `390x844` fallback 与正式 `?view=console&section=blueprint`（1100x760）检查。各尺寸页面无横向 overflow、无可见破图、节点无重叠；最大字号 18px，standalone card-like / shadow 节点计数为 36 / 7。桌面保持画布与详情分栏，窄窗口沿用预览、画布、详情的外层滚动布局；工具栏与预览按钮无重叠。Playwright 真实鼠标验证滚轮锚点偏移小于 0.1px、拖动 70x40px 与画布位移一致、拖动不误选或播放，线路轻点仍进入 action，页面无 JS 错误。ego-browser 截图超时后使用本机 Chrome 的独立 Playwright 实例完成截图与人工检查；截图仅保留于本机 `/tmp`。

## 选中节点线路播放修复（2026-09-09）

实时预览标题栏的主播放 / 重播按钮在节点刚选中时，从当前状态组中解析所选动作的第一条可执行绑定线路，并复用线路点击的 preview session，因此动作、触发线、动作时长和回落保持同步；完成节点线路播放或直接点击线路后，同一个按钮恢复为“重播上次试演”，标题栏继续保持两个控制。没有绑定线路的动作保持主按钮禁用，仍可通过 inspector 的“试演动作”只查看动作本身。交互依据见 [0008](../../design/action-orchestration-workspace/decisions/0008-selected-node-route-preview.md)。

验证：`npm test`（201 文件 / 1950 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 全部通过。standalone 页面在 `1100x760` 与 `560x420`、DPR 1 下均无页面级横向溢出或破图，预览标题栏保留 2 个控制按钮；选中“摸头反馈组”后点击播放按钮，实际进入 `chain-pet-click.head-feedback-head-pat`，触发线进入 active，翻牌完成后节点进入 action 状态。

## 独立动作节点与素材总览退场（2026-09-08）

已完成 [ZP-2026-0014](../done/ZP-2026-0014-blueprint-independent-action-nodes.md)：节点从全部动作投影，触发关系独立生成连线；解除连接保留动作，多个入口共享节点。未连接动作可编辑、管理素材与显式试演，新建后直接回蓝图选中。素材总览退出正式路径，删除与恢复默认分别迁入蓝图动作菜单和单动作素材池。依据 [0006](../../design/action-orchestration-workspace/decisions/0006-independent-action-nodes.md) 更新长期产品和设计文档；测试及三档浏览器验收记录见子任务。

## 预览状态 HUD 紧凑化（2026-09-08）

上一提交引入的舞台左上角状态 HUD 从两行 grid 卡片收敛为单行 chip：阶段文本前增加状态圆点（`currentColor`，error 态随 danger 变色），动作组名与运行细节改为省略号截断（细节收缩优先级高于动作名），去掉投影，圆角 / 字号 / 内边距收紧到 6px / 11px / 4px 8px；窄窗口断点只保留边距收紧。设计边界仍遵守 [interaction-model.md](../../design/action-orchestration-workspace/interaction-model.md) 的“舞台内叠放、不拆独立状态卡”约束，无需变更设计文档。

验证：standalone 帧（`?view=playground&demo=action-orchestration-workflow&frame=standalone`，DPR 2）三档视口 `1100x760` / `820x620` / `560x420` DOM 度量——HUD 保持 24px 单行高、无内部溢出、始终在舞台矩形内、页面无横向 overflow；触发线路后阶段文本（静息 → 翻牌入场 → 动作执行 → 静息）与宽度自适应正常。视觉验证按用户指示豁免。`npm test`（196 文件 / 1893 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 全部通过。

## 产品决策：动作创作收敛为一个入口（2026-09-07）

用户确认继续把 `动作素材` 和 `动作编辑` 收回交互蓝图。控制台 sidebar 与 immersive compact nav 现在只保留 `交互蓝图` 一个动作创作一级入口，分组名称同步收敛为“动作创作”；`assets`、`action-editor`、`action-create` 仍是合法内部 route，用于复用已经稳定的素材、行为和创建状态机。

第一阶段已落地：

- 蓝图 inspector 继续提供“管理素材 / 编辑行为”，非静息状态组继续提供“新增动作”；画布工具栏增加“素材总览”，承接跨动作组素材扫描。（“编辑行为”入口在随后的「行为与触发就地编辑波次」中演进为 inspector 就地编辑，见下文。）
- 内部子页不进入全局导航，停留期间仍高亮 `交互蓝图`，页头统一提供“返回交互蓝图”。旧 URL 直接进入内部 route 时也有返回出口。
- 蓝图工作区状态提升到控制台会话：进入子页前保存状态组、所选动作、缩放、画布与 inspector 滚动位置；返回时读取最新 active suite 投影并恢复编辑上下文。隔离 runtime 仍在离开时清理，返回后保持静息。
- 套组导入与切换完成后的动作创作焦点改到交互蓝图。
- 长期边界写入 [交互蓝图动作创作收敛纲领](../../design/action-orchestration-workspace/authoring-convergence-principles.md)，accepted decision 见 [0004](../../design/action-orchestration-workspace/decisions/0004-single-action-authoring-entry.md)。

本轮结论是 **Go + Iterate**：唯一顶层入口正式生效，成熟编辑能力先以内部分页保留；后续逐项评估哪些轻量素材 / 行为字段适合就地进入 inspector，再在能力和写入路径均迁移后清理兼容 route。

## 行为与触发就地编辑波次（2026-09-07）

收敛决策的同日第一轮迭代落地：停留时长、动作模板与触发绑定从内部 `动作编辑` 子页迁入蓝图 inspector，未绑定线路改为就地修复，不再跨页。决策记录见 [0005：行为参数与触发绑定就地进入蓝图 inspector](../../design/action-orchestration-workspace/decisions/0005-inline-behavior-and-trigger-editing.md)。

已落地：

- 控制台蓝图以 `behaviorEditable` 模式挂载：inspector 提供停留时长滑杆（2000-20000ms、500ms 步进，与 `clampRestDurationMs` 边界一致）、动作模板 select（含系统默认项与回退原因提示）和触发方式 select（按用户互动 / 调度器 / AI 聊天 optgroup 分组，自由活动组额外暴露随机活动池 token）。standalone 审阅帧保持默认只读，不挂载写入监听。
- 时长滑杆 input 派发 preview 事件实时更新投影，change 派发 commit 事件并 toast「停留时长已保存 / 已修正」；模板切换 commit 后 toast「动作模板已保存」。写入复用既有路径：套组动作组走 `setActionEditorActionGroupSetting`，用户创建动作组走 `createdActionGroups` 持久化。
- 触发方式 select 与既有 `persistTriggerRule` 语义一致：清旧绑新、单一绑定；改为「无触发」时同步解绑。未绑定线路点击后不再跳转 `action-editor`，而是选中该链路并在 inspector 提供目标动作组选择 +「绑定触发」，或对随机自由活动池提供一键「绑定随机活动池」。绑定保存后 toast「触发映射已保存」。
- inspector 移除「编辑行为」按钮，「管理素材」保留为素材子流程唯一入口；`action-editor` route 保留为兼容 route 与聚焦深链。
- view model 新增可编辑投影字段（`durationMs`、`templateOptions`、`canEdit*`、`primaryTriggerToken`、`playbackLabel`、`templateHint`）与 `bindableActionGroups` / 触发选项语义表；不可绑定或不可编辑的动作组按 `authoringPolicy` 保持只读态。

测试与验收（2026-09-07）：

- `npm test` 196 文件 / 1892 项（含本轮新增：蓝图内联行为编辑端到端、未绑定线路就地绑定、demo 行为 / 触发事件派发、随机活动池一键绑定、standalone 只读断言）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全部通过。
- 浏览器功能冒烟（Vite `?view=console&section=blueprint`，重置偏好后的干净状态）：时长 8000ms / 模板切换均写入根级与 active suite 镜像；触发解绑后线路转不可用、就地绑定后恢复「已绑定」；「管理素材」往返恢复害羞组选中态与 inspector 上下文；「新增动作」「素材总览」（17 个动作组全量）可达；standalone 帧控件只读。视觉 QA 由用户豁免，本轮仅做链路验证。
- 前置历史：浏览器 localStorage 中 `pet-click.body` / `ai.expression.shy` 为 null 属于更早会话的验收残留（与下方 2026-09-07 第三条核心线路验收记录一致），根级与套组镜像一致，非本轮引入。

## 产品决策：交互蓝图成为控制台一级工作区（2026-09-06）

产品评审确认直接移除“动作总览”这一层入口。控制台动作编辑分组现在直接进入 `交互蓝图`，复用完整蓝图工作区的线路画布、状态组切换、隔离 runtime 试演与 inspector；旧控制台总览渲染器、专属样式和 `workflow` section 一并删除，不保留兼容路由。控制台蓝图读取当前激活套组，standalone 帧继续作为默认示例套组的验证入口。

本决策当时保留 `动作素材`、`动作编辑` 与 `新增动作` 三个分组入口；该入口结构已由 2026-09-07 的收敛决策替代。三个页面现在只作为交互蓝图内部子 route 保留，继续承接具体编辑和保存。

## 一级蓝图的沉浸式工作台布局（2026-09-06）

由于一级控制台默认壳层同时保留左侧导航、页头和内容内边距，会压缩线路画布的可用宽高，交互蓝图单独采用编辑器式布局：

- 隐藏宽侧栏，复用现有紧凑导航作为顶部全局导航；进入其他一级页面后恢复普通控制台壳层。
- 隐藏占据布局高度的说明型页头，只保留语义标题；顶部导航承担当前页面身份，状态组标签直接成为蓝图工作台的工具栏。
- 将蓝图内部状态组侧栏改为横向标签，并把套组身份放在同一行；画布与 inspector 共享剩余高度。
- 桌面端保持画布与 inspector 并列，窄窗口按预览、画布、inspector 顺序堆叠并允许局部滚动。
- macOS overlay 标题栏按现有 traffic light 配置为顶部导航预留 `84px` 左侧安全区，避免 `Z-PET / 交互蓝图` 与红绿灯重叠；该偏移仅作用于 `data-os="mac"`，不占用其他平台空间。

该布局只改变 `blueprint` 路由的呈现方式，不复制导航或编辑数据，也不为已删除的 `workflow` 路由保留兼容逻辑。控制台交互蓝图在本机 Vite 页面完成窄窗口视觉复验，确认紧凑导航、横向状态标签、预览、画布和 inspector 均有内容且无明显重叠；`npm test`、`npm run build`、`npm run docs:check`、`npm run check:submodules` 和 `git diff --check` 均通过。

## standalone 额头 / 画布头 / 右栏紧凑化迭代（2026-09-06）

用户反馈 standalone 蓝图三处密度问题：标题栏中「返回控制台」与状态组 tab 混排、右端套组提示文字抢眼；画布头部信息两行、偏高；右侧 inspector 的参数控件（48px 高的 select / text input、118px 高的 field）过大。按「现代简约、空间利用」方向完成迭代，全部为 CSS 层改动，markup 与交互契约不变：

- 标题栏：slot 在「返回控制台」与 tab 条之间新增 1px 分隔线（`src/styles/playground.css`，仅 slot 有内容时渲染）；状态组 tab 收敛为分段控件（浅灰底 + hairline 容器、22px 行高、选中项白色浮起 + 强调色文字）；右端套组 chip 从 tag 形态降级为 11px 静音纯文本。
- 画布头部：标题与「1 个出发点 · N 条触发边」合并为单行 baseline 排布，工具条边框盒高度 49px → 33px，缩放按钮 26px → 24px。
- 右栏：inspector 通过 shared token 变量压缩 list row（30px 行高、11-12px 字号）与控件（`--pet-ui-control-radius: 7px`、`--pet-ui-control-font-size: 12px`）；field 71px、select / text input 30px；实时预览 header 36px → 32px、状态区 min-height 62px → 52px。参数仍保留表单控件语义，为后续可编辑波次留位。
- 修复 slot 内 `var(--pet-action-workflow-hairline)` 因 tab 条移出 `.pet-action-workflow` 作用域而失效的问题（分段控件边框改用 `--pet-ui-border` 派生色）。
- 测试：`npm test`（197 文件 / 1878 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 全部通过。

2026-09-06 验证记录（headless Chrome 152，DPR 1，standalone URL `http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone`）：

- `1100x760`：页面横向 overflow 无；标题栏 41px（分隔线 1x18、tab 分段控件 480px 宽、套组文本右对齐静音）；画布工具条 33px；field 71px / 控件 30px；破图 0。
- `820x620`：页面横向 overflow 无；tab 条 480px 无需滚动；画布工具条 33px；inspector 270px 宽布局正常。
- `560x420`：页面横向 overflow 无；tab 分段控件 354px 视口内横向滚动（scrollWidth 480）、不换行溢出标题栏；套组文本按规则隐藏；预览 → 画布 → inspector 顺序堆叠。
- 截图为本机 `/tmp/zpet-qa/final-*.png`，不提交 Git。

## standalone chrome 紧凑化迭代（2026-09-05）

用户反馈 standalone 蓝图首屏存在冗余：对象栏（kicker「动作编排工作流」+ 状态组 h2 + 套组 chip）与上方状态组 tab 条、shell 标题栏一共占去三行，且状态组名与当前 tab 重复。按「简约紧凑、单行 chrome」方向完成迭代：

- 删除 demo 主区对象栏（`data-action-workflow-object-bar` anchor 同步移除）；当前状态组由选中 tab 表达，不再重复渲染 h2。
- playground shell 标题栏新增通用挂载点 `data-playground-titlebar-slot`（`data-tauri-drag-region="false"`，位于「返回控制台」右侧）；demo setup 检测到 standalone slot 时把状态组 tab 条（`data-action-workflow-tab-bar`）移入标题栏，事件委托同步挂到 slot，切 demo 时 shell 清空 slot。默认帧（带 demo 导航）tab 条仍留在工作区顶部。
- 套组身份 chip（`猫娘小Z · 示例套组`）移到 tab 条右端，宽度 ≤720px 时隐藏，优先保证 tab 可达。
- 标题栏在 slot 有内容时显示底部 hairline；slot 内 tab 紧凑化（26px 行高、禁止换行、横向滚动），主区 grid 行收敛为单行工作区，画布获得更多纵向空间。
- 测试：demo 测试移除 object-bar 断言、新增 slot 迁移与 slot 内 tab 切换断言；app 测试新增 standalone 下 tab 进入 titlebar slot 的断言。`npm test`（197 文件 / 1878 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全部通过。

2026-09-05 验证记录（headless Chrome，DPR 1，standalone URL `http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone`）：

- `1100x760`：页面横向 overflow 无；tab 条 480x26 位于标题栏内（x=181）；套组 chip 可见；画布 762x694、auto-fit 80%；console error 0。
- `820x620`：页面横向 overflow 无；tab 条 480x26；画布 512x554、auto-fit 70%；console error 0。
- `560x420`：页面横向 overflow 无；tab 条单行 367x26 横向滚动、不换行溢出标题栏；套组 chip 按规则隐藏；预览 → 画布 → inspector 顺序堆叠；console error 0。
- 浏览器交互：点击标题栏内「表情」tab 后状态组切到 expression（9 条链路），tab `aria-pressed` 与 inspector（星星眼表情组）同步。
- 截图为本机 `/tmp/zpet-workflow-titlebar-*.png`，不提交 Git。

## 单一运行时预览第一版（2026-09-05）

用户确认以编辑器内常驻预览舞台承接线路试演。第一版已接入真实 runtime，并完成 standalone demo 验收；当时正式控制台迁移和可编辑保存仍未完成。

## 正式控制台迁移第一波（2026-09-05）

用户确认进入正式开发。第一波在独立控制台新增动作线路 authoring 入口：页面读取当前 active suite 的动作组、素材摘要与 trigger binding，先提供跨状态组的线路总览；原有 `动作素材`、`动作编辑`、`新增动作` 页面继续作为编辑与保存入口。该波次不复制 standalone DOM，不写入新的持久化结构，也不改变 runtime contract。

已落地：

- 控制台此前通过独立总览投影复用 `PetActionEditorModel` 与 workflow view model，相关实现已在 2026-09-06 产品决策中收敛到完整交互蓝图工作区。
- `src/console/panels.ts` 此前新增 `workflow` section；现已改为 `blueprint` section，并移除旧总览入口。
- `src/console/app-rendering.ts` 此前接入独立总览渲染链路；现改为复用 `src/playground/pet-playground-action-orchestration-workflow-demo.ts` 的完整工作区，旧总览专属样式已删除。
- 控制台交互蓝图已加入受控画布：每个状态组显示静息出发点、动作组节点、SVG 触发连线、触发标签和回落语义；画布数据仍来自 active suite 投影，窄窗口由局部横向滚动承接。

控制台蓝图已接入单一隔离 runtime 预览和 inspector 检查控件；保存仍必须复用现有 preferences / action editor 写入路径。

## 控制台动作总览 UI 返工（2026-09-05）

用户反馈迁移第一版入口难以发现、说明文字过多、画布展示空间不足。评审确认「减字 + 大画布 + 入口改名提位」方向后完成返工：

- 入口：旧 `workflow` section 曾更名为「动作总览」并提到动作编辑分组第一位；2026-09-06 已按产品决策改为 `blueprint` section 的「交互蓝图」，旧总览入口删除；当时仍并列保留的「动作素材 / 动作编辑 / 新增动作」已于 2026-09-07 降为蓝图内部子流程。
- 减字：删除 intro 卡片、「迁移第一波」status strip、不可点击的装饰状态条、每组重复的 summary 列表和 chain 卡片；页面收敛为「可点击状态组 tab 工具条 + 线路画布 + 节点 inspector」，工具条右侧保留「交互蓝图」深链与「进入动作编辑」。
- 画布：旧总览曾使用独立画布样式；现由完整蓝图工作区统一承载。hub 出发点展示当前套组静息图；动作节点展示封面、素材计数、模板时长、回落目标与状态 chip；画布保留 auto-fit 缩放、inspector 局部滚动和窄窗口顺序堆叠。
- 交互：tab 切换状态组、节点点击选择并同步 inspector（触发摘要 / 动作素材 / 行为参数 / 「在动作编辑中调整」入口）、缩放控件与 auto-fit 重置；完整蓝图现在直接在控制台运行，standalone 帧与控制台共用同一套线路试演能力。
- 测试：旧总览测试已随实现删除；完整蓝图测试覆盖结构投影、tab 切换、节点选择、线路试演、手动缩放与自适应重置；`src/console/app.test.ts` 覆盖控制台直接进入 `blueprint`。

2026-09-05 验证记录（headless Chrome，DPR 1，`http://localhost:1420/?view=console&section=workflow`）：

- `npm test`（197 文件 / 1876 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全部通过。
- `1280x860`：双栏，画布 676x636、inspector 292x636，auto-fit 82%；`1180x720`：顺序堆叠，画布 880x499、auto-fit 100%；`960x600`：画布 660x499、auto-fit 80%；`560x420`：compact nav，画布 520x499、auto-fit 61%。四档均无页面级横向 overflow、破图或控制台错误。
- 浏览器交互：切到「表情」后为 9 节点、9 个边标签、inspector 同步第一链路；选中「大哭表情组」后仅 1 个节点保持选中态，inspector 标题 / 触发摘要 / 素材行同步；手动缩放 82% → 90%，重置恢复 auto-fit 82%。
- 截图为本机 `/tmp/zpet-console-workflow-*.png`、`/tmp/zpet-console-workflow-expression.png`，不提交 Git。

```text
Surface lane: desktop authoring workspace
Current object: 示例套组的动作线路与当前试演
Primary user task: 点击线路，观察翻牌、动作、姿态保持与回落
Main layout: 左侧画布 + 右侧常驻预览 + 所选节点 inspector
Information hierarchy: 当前试演 > 触发线路 > 所选动作参数
State expression: 静息 / 入场 / 动作 / 姿态保持 / 回落 / 不可用
Action area: 线路触发；预览顶部停止与重播
Density budget: 标题 16-18px，字段 12-14px，间距 8-12px
Scroll owner: 画布与 inspector 局部滚动，预览固定挂载
Narrow fallback: 预览、画布、inspector 顺序排列
Anti-pattern to avoid: 每节点 runtime、自动轮播、重绘销毁预览、假定时阶段
```

本轮交付：

- 右侧只挂载一个 runtime 和双面舞台，中心节点改为静态静息锚点，动作节点保留封面。
- 点击线路执行投影中的动作组与选中模板，按真实翻牌、once 完成、动作组时长更新阶段。摸头按 5 秒时长回落；工作态持续至停止。
- 节点选择与缩放保持预览实例；重触发取消旧试演，回落后执行最新目标。支持停止、重播、隐藏暂停与错误状态。
- 示例素材通过既有 suite asset resolver 解析；inspector 参数仍为只读摘要，编辑入口通过现有 action editor 页面承接 preferences 保存。
- 长期决策提升到 [0002：常驻单一运行时预览](../../design/action-orchestration-workspace/decisions/0002-single-runtime-preview.md)。
- 2026-09-05 反馈迭代：绿色底色与实心端口表示已到达状态。静息时点亮出发节点，入场完成后转到目标节点，回落完成后恢复出发节点；过渡期间保留原节点，选中描边继续独立。入场中途停止不会提前点亮目标节点。
- 该迭代通过 demo 的 16 个测试与三档 Playwright 复验（同下方 URL / DPR / 尺寸）：静息时绿色节点数为 1，运行目标与选中目标可独立，选中 outline 为 solid，页面横向 overflow / 破图 / 控制台错误均为 0。静息与执行截图为本机 `/tmp/zpet-workflow-idle-highlight.png`、`/tmp/zpet-workflow-action.png`。

2026-09-05 验证记录：

- `npm test`：196 个测试文件、1871 个测试通过，覆盖真实时长、once 后保持、最新请求优先、卸载定时器清理、隐藏与图片错误恢复。
- `npm run build`、`npm run docs:check`、`npm run check:submodules` 与 `git diff --check` 均通过；素材显示名称收敛后另行通过 view model 的 6 个测试。
- Playwright / Chrome，DPR 1，standalone URL 使用本轮开发端口 `http://localhost:1421/?view=playground&demo=action-orchestration-workflow&frame=standalone`。
- `1100x760`：workspace 与 canvas 高度均为 627.81px；右侧预览 `299x355`，舞台 `145.45x200`；画布和 inspector 独立滚动。
- `820x620`：workspace 与 canvas 高度均为 487.81px；预览 `269x305`，舞台 `109.08x150`；窄桌面仍保留双栏。
- `560x420`：预览 `540x195`，舞台 `88.72x122`；画布在 y=312 起始，高 480px，窄窗口由工作区滚动，预览、画布、inspector 顺序排列。
- 三档均无页面级横向 overflow、空白舞台、破图或控制台错误；最大字号 18px，预览与画布无重叠。动态截图像素变化且节点 / 缩放操作后舞台 DOM 保持同一实例，runtime 数量始终为 1。
- 截图保留于本机 `/tmp/zpet-workflow-1100.png`、`/tmp/zpet-workflow-820.png`、`/tmp/zpet-workflow-560.png`，不提交 Git。尚未进行多实例 CPU / GPU 对照测量，不据此宣称具体性能提升比例。

> 关联调查：[桌宠动作编排工作流 UI 形态调查](../../navigation/2026-09-04-action-orchestration-workflow-ui-research.md)
> 长期设计空间：[动作编排工作区设计空间](../../design/action-orchestration-workspace/README.md)
> 目标：验证“运行态桌宠、生命周期线路总览与动作局部编排在同一工作流表面中呈现并可局部编辑”是否能成为下一代动作编辑入口

## 最新设计决策：由线路显式触发

2026-09-04 评审确认，下一轮交互基线改为“默认静止、点击线路触发一次链路”。线路代表一次明确的触发事件，不应由界面自动轮播激活；点击动作组节点只选择 / 检查对象并同步 inspector，不执行动作。一次线路试演完成回落后恢复静止，不自动进入下一条线路。

完整交互契约与决策依据已经提升到：

- [动作编排工作区交互模型](../../design/action-orchestration-workspace/interaction-model.md)
- [0001：线路点击触发单次链路](../../design/action-orchestration-workspace/decisions/0001-edge-triggered-execution.md)

当前 demo 的自动播放是已完成的探索实现，但已被上述设计决策取代；代码已迁移为线路点击触发的单次播放。本路线后文保留旧实现与视觉 QA 记录作为历史证据，不再把自动轮播视为目标行为。

## 本轮复盘：从节点列表转向运行态工作流

Wave 0 / Wave 1 的第一版虽然有画布、节点和箭头，但视觉上仍然是“把列表搬进节点”：桌宠本体不在画面里，所有链路等权排列，连线只表达静态顺序，用户无法判断此刻正在执行哪条线路，也无法快速总览不同状态组之间的去向。

因此后续不再把 ComfyUI 理解成“更多节点”或“无限画布”，而是借鉴它的两种核心感受：

1. **运行态可见**：画布中有一个持续移动的执行指针，桌宠预览、当前阶段和当前线路同步变化。
2. **线路可总览**：先看跨状态组的线路骨架，再进入当前状态组的局部节点画布；节点只承载语义关系，详细字段继续交给 inspector。

当前 standalone demo 已加入这两层：顶部为真实素材驱动的运行态舞台（触发 → 动作 → 回落三阶段单次播放），其下为五个状态组的 minimap 节点图，底部为带网格、端口、SVG 贝塞尔连线和缩放工具的受控流程图画布及 inspector。链路不再通过列表布局呈现。画布、节点和 inspector 结构仍是后续 Wave 2-4 的布局基线；线路必须由用户显式触发，回落后恢复静止。

## 背景

当前动作编辑把动作素材、动作行为参数和触发方式拆在不同页面或不同编辑区。单项任务仍可完成，但用户很难形成完整心智：某个入口在什么条件下触发哪个动作、动作使用哪些素材、持续多久、结束后回到哪里。

前置调查认为，ComfyUI 的节点工作流适合作为交互启发，但不应直接引入无限画布、任意连线或通用状态机。第一阶段应验证一种受控的、语义化的动作编排工作台，并继续使用现有动作组和套组 contract。

## 目标

本任务的目标是交付一个可在浏览器 standalone playground 中审阅的 demo，验证以下核心假设：

1. 用户第一眼能看到桌宠当前处于哪个状态、哪条线路和哪个动作阶段。
2. 用户能在线路总览中快速理解“状态组 → 动作簇 → 回落目标”，再进入局部节点关系。
3. 动作组节点可以同时展示动作素材和行为摘要，不再让素材与条件完全割裂。
4. 选中动作组后，右侧 inspector 能承接预览、素材池、时长、动作模板、触发摘要和异常状态。
5. 这种工作流视图可以复用现有 `PetActionEditorModel` / `actionGroupsV2` 的事实，而不需要先重写运行时。
6. 画布在桌面控制台窗口尺寸下可读，窄窗口有顺序式 fallback，不把移动端作为产品目标。

## 非目标

本任务不包括：

- 直接替换正式控制台的 `动作素材`、`动作编辑` 或 `新增动作` 页面；
- 改写 scheduler、orchestrator、runtime 或 trigger binding contract；
- 允许用户任意创建节点、拖拽建立任意连接、循环或条件分支；
- 将节点坐标、画布连线或技术 token 写入 `actionGroupsV2` 或 `.zpet` portable manifest；
- 新增第三方图编辑器或 UI 框架；
- 以静态介绍页、营销式 hero 或多张概念卡片代替真实工作区验证。

## UI Shape Brief

```text
Surface lane: authoring workspace / standalone playground blueprint
Current object: 当前桌宠套组的动作组生命周期
Primary user task: 看懂触发到回落，并在选中动作组时调整素材与关键行为参数
Main layout: 运行态桌宠舞台 + 跨状态线路总览 + 当前状态组受控画布 + 节点 inspector
Information hierarchy: 当前运行态 > 跨状态线路 > 局部生命周期关系 > 动作组表现 > 可编辑参数 > 兼容与诊断状态
State expression: 当前触发 / 动作执行 / 回落阶段、执行指针、已绑定、未绑定、随机自由活动池、模板回退、无素材、已保存 / 未保存
Action area: 顶部预览 / 保存状态；节点内预览入口；inspector 内素材和行为控件
Density budget: 工具标题 17-21px，正文 / field 12-14px，主 gap 8-12px
Card / surface budget: 仅使用真实节点、inspector block 和空态 / 错误区域；禁止 card-in-card
Typography budget: 普通用户显示中文语义；技术 id / motion token 只进高级详情
Scroll owner: standalone 窗口主工作区；线路总览随页面阅读，局部画布和 inspector 承担局部滚动
Compact nav behavior: 低于正式桌面宽度时收起导航并切换为顺序列表 / inspector
Narrow fallback: 运行态、总览和局部链路顺序堆叠；画布关系转为纵向链路列表
Anti-pattern to avoid: 无限画布、任意连线、字段节点化、没有桌宠本体的静态节点列表、长说明、装饰渐变和大卡片墙
Standalone QA URL: `http://localhost:1420/?view=playground&demo=action-orchestration-workflow&frame=standalone`
```

## Demo 信息架构

### 节点类型

第一版只实现四类语义节点；2026-09-04 中心辐射迭代后，图上节点收敛为 hub 状态锚点与动作组两类，触发入口迁移为触发边与边标签，回落目标迁移为动作节点内 `↩` meta 行与激活链路回边：

| 节点 | 作用 | Demo 展示 |
| --- | --- | --- |
| 触发入口 | 表示用户、scheduler 或 AI 入口 | 入口名称、来源、当前目标、未绑定状态 |
| 状态组 | 表示生命周期中的行为分区 | 状态组名称、规则摘要、展开 / 折叠入口 |
| 动作组 | 表示实际可执行、可编辑的表演单元 | 封面图、素材数量、启用数量、动作模板、时长、当前状态 |
| 回落目标 | 表示动作结束后的去向 | `回到静息`、`回到之前状态` 或受控说明 |

状态组是视觉上的分区，动作组是实际的 authoring 对象。素材不是独立生命周期节点，而是动作组节点内部的表现集合。

### 推荐首个场景

Wave 1 只选一个真实而有代表性的状态族，优先顺序为：

1. `用户反馈`：触发入口清楚、动作数量有限、容易审阅单入口到回落的完整链路；
2. `自由活动`：可以验证 scheduler 随机自由活动池的聚合语义；
3. `AI 表情`：用于验证多个 AI 入口和动作组摘要的聚合显示。

首个 demo 不需要一次展示所有动作组。应保留切换状态组的导航，让用户可以在同一个窗口对比少量真实链路。

## 实施波次

### Wave 0：蓝图边界与静态数据

- [x] 新增 playground demo 注册项：`action-orchestration-workflow`。
- [x] 建立 standalone 窗口骨架、顶部对象栏、状态组导航、画布区和 inspector 区。
- [x] 使用本地静态 fixture 表达至少一条完整生命周期链路。
- [x] 预留稳定 DOM anchor：demo root、canvas、node、inspector、state navigation、status strip。
- [x] 不引入业务保存、副作用或新的领域模型。

Wave 0 落地说明（2026-09-04）：

- 新增 `src/playground/pet-playground-action-orchestration-workflow-demo.ts`、对应 test、`src/styles/playground-action-orchestration-workflow.css`，并在 registry 与 `src/styles.css` 注册。
- 按待决策默认建议，首个状态族选 `用户反馈`（摸头 → 害羞 → 回到静息；点击反馈 → 惊讶（无素材）→ 回到静息），同时提供 `自由活动`（随机池 + 模板回退）与 `AI 表情`（未绑定触发）静态 fixture 供对比切换。
- 交互只包含状态组切换与动作组节点选择 + inspector 同步，无业务保存或 preferences 写入。
- anchor 前缀统一为 `data-action-workflow-*`（demo-root / object-bar / state-navigation / canvas / node / node-kind / node-status / inspector / status-strip）。
- 窄窗口（≤720px）fallback：状态组导航转为横条、链路转为纵向链路列表，边箭头转向，inspector 单列限高局部滚动。

### Wave 1：真实模型投影

- [x] 从 `PetActionEditorModel` / 当前 suite projection 生成工作流 view model。
- [x] 投影 trigger binding、state group、material pool、duration、selected applied action 和 return target。
- [x] 为随机自由活动池、未绑定触发、静息 fallback 和模板回退提供明确语义节点 / 状态。
- [x] 确保普通层不显示技术 id、motion token 或原始 runtime payload。

Wave 1 落地说明（2026-09-04）：

- 新增独立 adapter `src/playground/pet-action-orchestration-workflow-view-model.ts`（含单元测试）：输入 `PetActionEditorModel` + `PetTriggerBindings`，输出按状态组分组的链路 view model；demo 不读取控制台 DOM、不复制 runtime 逻辑。
- demo 数据源由静态 fixture 切换为 `DEFAULT_SYSTEM_SUITE_TEMPLATE.createWorkingSuite()` 经 `createDesktopPetActionEditorModel` 投影的真实套组事实；静态 fixture 已删除。
- trigger token 到中文语义（摸头 / 点击身体 / 菜单反馈 / 随机自由活动池 / AI 动作与情绪 / 等待回复思考）由 adapter 内的语义表承接，技术 token 不进入普通层（有测试门禁）。
- 语义状态映射：`scheduler.free-activity` 池绑定展开为共享「随机自由活动池」触发节点；绑定为 null 的 trigger 投影为「未绑定」链路；idle 锚点组为「静息回落」；`enabledMaterials` 为空为「无素材」；`selectedTemplateCompatibility === 'fallback'` 为「模板回退」；`usesSystemDefault` 为「系统默认」。
- 回落目标按状态组规则投影：用户反馈 → 回到之前状态；静息 → 停留静息；自由活动 / 表情 → 回到静息；工作 → 跟随工作信号。（`actionGroupsV2` 的逐组 `returnTarget` 精确投影留给 Wave 2/3 评审时决定是否引入。）
- 工作信号与静息锚点没有真实 trigger token，作为「系统信号」来源节点表达，不虚构绑定。
- 视觉修正：动作组节点 chip 改为文档流内（不再绝对定位遮挡标题），空素材 preview 高度收敛。

### Wave 2：运行态指针与 inspector 交互

- [x] 支持节点选择、当前节点高亮和 inspector 内容同步。
- [x] 增加触发 / 动作 / 回落三阶段的自动播放执行指针，并同步当前线路高亮（探索实现，已由 decision 0001 取代）。
- [x] 增加真实桌宠素材驱动的运行态预览，让桌宠本体成为工作流的第一视觉对象。
- [x] 增加跨状态组线路总览，点击总览线路切换局部画布。
- [x] 将局部链路从列表布局改为真实流程图画布：节点绝对定位、端口、SVG 连线、执行路径高亮与 `70%-125%` 缩放。
- [x] 动作节点内提供封面预览与素材摘要；inspector 提供动作素材预览入口。
- [x] 移除自动轮播：工作区默认静止，点击已绑定线路只触发该目标链路一次，回落后恢复静止。
- [x] 将线路和边标签实现为同一个可聚焦触发控件，补齐 hover、focus、不可用状态和稳定命中区。
- [x] 锁定节点点击语义为选择 / 检查，并用测试确认它不会启动 preview 或线路执行。
- [x] 分离节点选中态和线路执行态，确保 inspector 上下文不会伪装成当前运行态。
- [x] 在线路单次触发中接入现有 runtime lifecycle，验证 authoring preview 与线路阶段不会漂移；节点选择本身不启动 preview（2026-09-05，单一常驻 runtime）。
- [ ] 先支持局部控件交互和未保存状态展示，是否写入真实 preferences 需在 Wave 2 评审后决定。

### Wave 3：受控编辑验证

- [x] inspector 提供进入当前动作组素材 / 行为编辑页的上下文入口，并复用现有 action editor 状态机。
- [x] 不可用线路标签提供进入触发绑定编辑的修复入口，不在画布内创建任意连线。
- [x] 当前非静息状态组工具栏提供“新增动作”，进入既有创建表单并预填状态组；保存后动作编辑页保留该状态组与新动作选中态。
- [x] 素材操作通过 inspector 的上下文入口接入现有素材管理器，复用 picker、启用 / 禁用、设封面和恢复默认流程，不在蓝图内复制控件。
- [x] 行为入口接入时长、动作模板和单一触发绑定的现有保存路径。
- [x] 保存成功 / 失败沿用现有 toast、状态 strip 和失败回滚语义。
- [x] 验证工作流页面编辑后返回现有动作素材页 / 动作编辑页时状态一致（素材与行为入口均复用现有页面状态机）。

三条核心线路验收（2026-09-07）：

- [x] 蓝图 → 管理素材 → 修改 → 返回。
- [x] 蓝图 → 编辑行为 → 修改时长 / 模板 → 返回。
- [x] 不可用线路 → 触发绑定 → 自动定位触发控件：将「摸头反馈组」设为「无触发」后，蓝图显示「未绑定动作组：摸头」；点击线路进入动作编辑，自动选中「摸头反馈组」并聚焦其触发方式控件，返回蓝图后状态保持一致。（该跨页形态已于同日被「行为与触发就地编辑波次」替代：不可用线路现在点击后就地选中并在 inspector 内完成绑定，不再跳转动作编辑页。）

本轮修复了两处状态问题：触发保存后同步 active suite 的内存投影；未绑定线路按触发语义选择恢复动作组，避免落到同状态组的其他动作。对应端到端回归测试位于 `src/console/app.test.ts`。

Wave 3 的受控编辑与三条核心线路至此完成；蓝图继续只提供上下文入口，具体写入由现有素材与行为编辑页承接。

Wave 3 首批落地（2026-09-06）：

- 已绑定动作组的 inspector 显示“管理素材 / 编辑行为”按钮，通过 `pet-action-workflow:navigate-editor` 携带动作组 id。
- 控制台接到事件后打开 `assets` material manager 或 `action-editor` advanced editor，继续沿用现有 preferences 保存路径。
- 蓝图渲染和隔离 runtime 预览均传入 `InstalledAssetRegistry`，导入套组的本地素材可以正确解析。
- 蓝图画布工具栏按当前状态组显示“新增动作”（静息状态组不提供该入口），点击通过导航事件进入既有 `action-create` 路由。
- 创建表单读取蓝图携带的状态组并预填对应槽位；提交后沿用 preferences 保存，并将列表筛选与预览焦点保留在新动作。
- 触发绑定入口继续携带 `triggerToken`；高级编辑器会在匹配动作卡内定位并聚焦触发控件，避免进入页面后重新查找。

素材入口暂不在蓝图 inspector 复制启用、封面和恢复默认控件；“管理素材”直接进入既有素材管理器，由该页面继续承接 picker、保存、toast 和返回状态，避免形成第二套素材写入路径。

### Wave 4：评审与迁移决策

- [x] 完成 `1100x760`、`820x620`、`560x420` 三档控制台蓝图视觉 QA（含窄窗口 fallback）。
- [x] 记录 DPR、主滚动域、页面级横向 overflow、导航与工作区 rect 是否重叠。
- [x] 收集用户对“看懂链路”和“直接改素材”的反馈：用户确认蓝图方向成立，并要求把动作编辑与动作素材逐步回收至同一入口。
- [x] 形成 Go / Iterate 结论：交互蓝图作为唯一动作创作入口继续推进，编辑能力分阶段迁入，成熟内部 route 暂时保留。

三档控制台蓝图视觉 QA（2026-09-07，DPR 1，Vite `http://localhost:1422/?view=console&section=blueprint`）：

- `1100x760`：canvas `766×685`、预览 `299×337`、inspector `299×348` 横向并列；页面 `scrollWidth/scrollHeight = 1100/760`；三块无相交，inspector 内部滚动高度 `498px`。
- `820x620`：canvas `486×545`、预览 `299×287`、inspector `299×258` 双栏可读；页面 `scrollWidth/scrollHeight = 820/620`；画布内部 `666×548` 滚动承接关系图，三块无相交。
- `560x420`：切换紧凑导航并按预览 `540×191` → 画布 `540×480` → inspector `540×320` 顺序堆叠；页面级 `scrollWidth/scrollHeight = 560/420`，主工作区 `scrollHeight = 1039px` 负责纵向滚动，未见控件互相覆盖。不可用线路与 inspector 位于首屏下方，滚动主工作区后可达，符合窄窗口顺序式 fallback。

三档均确认蓝图节点、画布工具条、实时预览与 inspector 有内容且无破图；第三条核心线路在三个尺寸均完成实际点击、自动聚焦与返回验收。

## 实现边界

### 推荐代码落点

- `src/playground/pet-playground-action-orchestration-workflow-demo.ts`：demo markup、fixture / view model 投影和交互装配。
- `src/playground/pet-playground-action-orchestration-workflow-demo.test.ts`：注册、anchor、状态切换、节点选择和窄窗口结构测试。
- `src/styles/playground-action-orchestration-workflow.css`：仅承接画布、节点、inspector 和 standalone 响应式布局。
- `src/playground/pet-playground-registry.ts`：注册 demo。
- `src/styles.css`：按现有 playground 样式导入顺序接入 demo 样式。

Wave 1 以后如需真实业务投影，优先增加独立的 workflow view model adapter，而不是让 playground 组件直接读取控制台 DOM 或复制 runtime 逻辑。

### 数据原则

- `actionGroupsV2`、trigger bindings、素材资产引用和现有 action editor model 继续是事实来源。
- 工作流 view model 只负责把领域事实投影为节点和边。
- 节点位置、缩放、折叠和选中状态属于 playground / workspace metadata，不进入运行时 contract。
- 画布连接只表达已经存在的关系；第一阶段不允许通过移动节点或修改连线制造新关系。

## 验收标准

### 功能与语义

- [x] 工作区进入、切换状态组和单次链路回落完成后保持静止，没有线路自动激活。
- [x] 用户点击一条可执行线路时，只触发该目标链路一次，并能辨识触发、动作和回落阶段。
- [x] 点击动作组节点只选择 / 检查对象并同步 inspector，不触发线路。
- [x] 节点选中态与线路执行态在视觉和 DOM 状态上相互独立。
- [x] 线路总览能在不展开所有节点的情况下展示各状态组的动作去向和回落目标。
- [ ] 至少一条链路清楚展示“触发入口 → 动作组 → 回落目标”。
- [ ] 动作组节点同时展示封面、素材数量、启用数量、模板和时长摘要。
- [ ] 选中动作组后，inspector 展示对应预览、素材池摘要、行为参数和触发摘要。
- [ ] 未绑定、无素材、模板回退、静息 fallback 和随机池均有独立状态表达。
- [ ] 页面显示的中文动作语义与 `PetActionEditorModel` / runtime summary 一致。

### UI 治理

- [ ] 使用 standalone playground blueprint，而不是介绍性页面或营销式 hero。
- [ ] 不产生页面级横向滚动；画布和 inspector 的局部滚动责任清晰。
- [ ] `1100x760`、`820x620`、`560x420` 下文本、控件、节点和导航无重叠或裁切。
- [ ] 常规面板圆角保持 6-8px，preview / canvas 圆角不超过 10px，无装饰性渐变、大阴影或 card-in-card。
- [ ] 低于正式桌面宽度时使用列表 / inspector fallback，不把窄窗口当移动端承诺。
- [ ] 真实动作素材使用项目已有资产；不使用纯装饰占位图替代动作对象。

### 运行与测试

- [x] `npx vitest run src/playground/pet-playground-action-orchestration-workflow-demo.test.ts` 通过（Wave 0，7 项；Wave 1 改为真实投影断言，6 项；另有 view model adapter 测试 6 项）。
- [x] `npm run build` 通过（Wave 0、Wave 1）。
- [x] `npm run docs:check` 通过（Wave 0；曾被本机 docs 目录下遗留的 .DS_Store 产物阻塞，删除未跟踪文件后通过。Wave 1 复验通过）。
- [x] `npm run check:submodules` 通过，确认未误改 `tools/z-pet-tool`（Wave 0、Wave 1）。
- [x] 中心辐射结构迭代复验（2026-09-04）：`npm test`（195 文件 / 1849 项）、`npm run build`、`npm run docs:check`、`npm run check:submodules` 全部通过。

### Wave 0 视觉 QA 记录（2026-09-04，DPR 1，standalone URL）

| 尺寸 | 页面横向 overflow | maxFont | 观察 |
| --- | --- | --- | --- |
| `1100x760` | false | 18px | 三栏布局正常：nav 159x156、canvas 559 宽、inspector 300 宽，无重叠 |
| `820x620` | false | 18px | inspector 折为画布下方单列（591x386），nav 不与工作区重叠 |
| `560x420` | false | 18px | 纵向链路 fallback：nav 横条（底部 y=66 以上）、canvas 顶部 y=242，堆叠无重叠 |

### Wave 1 视觉 QA 记录（2026-09-04，DPR 1，standalone URL，真实投影数据）

| 尺寸 | 页面横向 overflow | 用户反馈链路 | 表情链路 | 观察 |
| --- | --- | --- | --- | --- |
| `1100x760` | false | 5 条（摸头 / 点击身体 / 菜单反馈 / AI 情绪·害羞 / 等待回复思考） | 9 条 | 默认状态组为用户反馈；封面图无加载失败（brokenImgs=0） |
| `820x620` | false | 5 条 | — | inspector 单列 fallback 正常 |
| `560x420` | false | 5 条 | — | 纵向链路 fallback，nav 在 canvas 上方无重叠 |

浏览器交互验证：切换 表情（9 条链路）、选中 `feedback-thinking` 后 inspector 同步显示「思考反馈组」；真实素材封面（bundled system assets）解析正常。截图仅本机临时产物，不提交。

浏览器交互验证：`用户反馈` 下选中 `惊讶` 节点后 inspector 同步（暂无动作素材空态）；切到 `自由活动` 后随机池触发节点与默认选中 `拉伸` 正常。截图仅本机临时产物（`/tmp/zpet-workflow-*.png`），不提交。

### 运行态与线路总览视觉 QA 记录（2026-09-04，DPR 1）

| 尺寸 | 页面横向 overflow | 观察 |
| --- | --- | --- |
| `1100x760` | false | 桌宠运行舞台成为第一视觉焦点；执行指针在触发 / 动作 / 回落间推进；线路总览以 minimap 节点图展示 5 个状态组；局部流程图画布与 inspector 保持可读 |
| `820x620` | false | 运行舞台折为单列，线路总览仍在局部画布前；主滚动域清晰 |
| `560x420` | false | 状态导航、运行舞台、线路总览、局部画布顺序堆叠；无页面级横向溢出，节点列表保持可达 |

历史浏览器交互验证：运行态阶段会自动从 `等待触发` → `动作执行中` → `回落中`，并轮换当前链路；运行态桌宠图片、执行指针和局部 active path 同步更新。该自动轮播行为已由 decision 0001 取代，保留本段只用于追溯探索结果。截图仅本机临时产物（`/tmp/zpet-new-workflow*.png`），不提交。

流程图画布复验：默认用户反馈投影为 15 个可见节点和 10 条 SVG 连线；画布缩放控件可在 `70%-125%` 范围调整，窄窗口由 graph viewport 承担局部横向滚动，页面本身不产生横向 overflow。节点拖动、任意连线与坐标持久化仍明确不在本轮范围。

### 首屏减负迭代记录（2026-09-04，DPR 1）

根据首轮评审反馈，standalone 首屏调整为“画布优先”的线路工作区：

- 状态组导航从左侧栏收敛为顶部紧凑 tab，隐藏长规则说明；
- 运行态舞台与跨状态线路总览保留数据与交互能力，但不再占用首屏主视觉空间；
- 局部流程图成为唯一主工作区，inspector 收窄为资产 / 行为辅助栏；
- 节点、连线、端口和网格保留，继续维持 ComfyUI 式“先看线路，再看对象”的阅读顺序；
- 560px 窄窗口补充画布最小高度与局部滚动，避免流程图被 grid 压缩。

复验结果：`1454x820` 与 `560x420` 均无页面级横向 overflow；桌面画布占据首屏主体，窄窗口按“顶部状态 tab → 线路画布 → inspector”顺序堆叠。运行态和总览当前作为隐藏的语义 / 交互层保留，后续若需要可通过轻量入口重新显式展开。

### 局部画布中心辐射结构迭代记录（2026-09-04，DPR 1）

局部画布从三列节点布局（触发入口 → 动作组 → 回落目标）收敛为中心辐射（hub-and-spoke）结构：

- 左侧新增 hub 状态锚点节点：承载桌宠本体图片（执行阶段切换为当前动作封面）、出发点语义与当前阶段文案（待命 / 执行 / 回落）。
- 触发关系从节点改为边：触发边由 hub 辐射到各动作组节点，同一触发（含随机自由活动池）只渲染一个边标签；未绑定触发以虚线边 + 虚线标签表达。
- 回落目标不再独立成列：回落语义收敛为动作节点内 `↩` meta 行，仅当前激活链路渲染一条虚线回边回到 hub。
- 图上节点类型收敛为 hub + 动作组两类；触发 / 回落不再是独立节点。
- 画布增加视口 auto-fit 缩放（`70%-100%`，5% 步进）：初始渲染与每次重渲染按 viewport 宽度自适应；手动 +/- 退出 auto-fit，重置恢复；auto-fit 模式下监听窗口 resize 重新适配。

复验结果（standalone URL）：

| 尺寸 | 页面横向 overflow | auto-fit 缩放 | 观察 |
| --- | --- | --- | --- |
| `1100x760` | false | 80% | hub 240x214 居左；5 条触发边 + 1 条激活回边 + 5 个边标签；破图 0 |
| `820x620` | false | 70% | 单列工作区，画布由 graph viewport 局部横向滚动承接 |
| `560x420` | false | 70% | 顺序堆叠 fallback，状态导航与画布无重叠 |

历史浏览器交互验证：状态组切到 `表情` 后为 9 条链路、9 条触发边、9 个边标签；动作节点选中后激活链路与选中态同步（摸头反馈组）；缩放 −/重置/+ 序列为 70% → 80% → 90%，重置回到 auto-fit；自动播放阶段在 待命 / 执行 / 回落 间轮换并轮换链路；首帧即完成 auto-fit（viewport 762px → 80%）。decision 0001 要求后续把选中态与执行态解耦，并由线路点击启动单次链路。截图仅本机临时产物，不提交。

### standalone 窗口 chrome 迭代记录（2026-09-05，DPR 1）

从控制台「交互蓝图」深链进入 standalone 帧后缺少返回入口，且 playground shell 未给 macOS overlay 红绿灯（16,18）预留标题栏空间。处理方式：在 playground shell 层为所有 standalone 帧统一加 40px 标题栏条带——整条为 `data-tauri-drag-region` 拖拽区，左侧 84px 安全区内放「返回控制台」链接（固定跳回 `?view=console&section=blueprint`）；stage 以 padding-top 预留条带高度，三个全屏 standalone demo（动作编排 / 控制台蓝图 / Lab 蓝图）的 `min-height: 100vh` 改为减去条带高度。默认帧（带 demo 导航）不渲染该条带。

复验结果（headless Chromium，standalone URL）：标题栏 40px、返回按钮 x=84 不与红绿灯区重叠；`800x600` 与 `560x420` 页面级横向 / 纵向 overflow 均为 0；默认帧无条带、导航正常。截图仅本机临时产物，不提交。

### 控制台 immersive 顶栏迭代记录（2026-09-07，DPR 1）

控制台蓝图页 immersive 模式的顶部 tab 行原样复用了 compact nav fallback 的两行式「z-pet / 当前 section」标题块，与高亮 tab 重复表达页面名，且 9 个 tab 平铺丢失控制台分组信息。处理方式：immersive 模式下隐藏 `pet-console-compact-nav__current` 标题块；compact nav tab 增加 `data-console-compact-nav-group` / `data-console-compact-nav-group-start` 锚点，按常规 / 动作编辑 / 维护分组以 hairline 分隔；active tab 改为主强调色淡底 pill 作为唯一页面路标。长期规则已回填 `docs/design/control-console-ui-design.md` 的 Framework Contract。

复验结果（headless Chromium，`?view=console-smoke&section=blueprint`）：

| 尺寸 | 观察 |
| --- | --- |
| `1100x760` | 标题块移除；3 条分组 hairline；active tab accent pill；无页面级横向 overflow |
| `820x620` | tab 行完整容纳 9 项；分组与 active 态保持 |
| `560x420` | tab 行按设计横向局部滚动，active tab 可见；标题块不回归 |

截图仅本机临时产物，不提交。

### 画布浮动齿轮菜单迭代记录（2026-10-20，DPR 2，ego-browser，真实控制台入口）

维护者指出窗口控件行右端 ⋯ 入口太不显眼，且该行已无其他承载。处理方式：命令触发器改为齿轮图标（stroke SVG）并沉入画布视口右上角浮动（`pet-action-workflow__canvas-menu`，top/right 12px，z-index 高于按需 inspector）；蓝图窗口控件行（`pet-console-blueprint-titlebar`）整体移除，窗口拖动继续由 shell 独立 drag region 承担；inspector 顶部下移（默认 50px、窄容器 44px）与画布上下文条右端收缩（50/44px）为齿轮让位。菜单内容、互斥与键盘行为不变；standalone 帧 titlebar 保留返回按钮，slot 不再承接蓝图控件。长期规则见 [0022](../../design/action-orchestration-workspace/decisions/0022-canvas-floating-gear-menu.md)。

复验结果（`?view=console&section=blueprint` 与 standalone 帧）：

| 尺寸 | 观察 |
| --- | --- |
| `1100x760` | 旧控件行消失、画布铺满；齿轮清晰悬浮右上角；菜单右缘对齐展开；inspector 打开时与齿轮无重叠（inspector top 94 > 齿轮 bottom 86） |
| `820x620` | 覆盖侧栏模式下齿轮、上下文条、inspector 位置稳定，无横向溢出 |
| `560x420` | 齿轮收缩为 28px，inspector top 88 > 齿轮 bottom 80；上下文条右端 516 < 齿轮左缘 524；无横向溢出 |

> 2026-10-21 更新：上表 `820x620` / `560x420` 行里的画布上下文条约定已由 [0024](../../design/action-orchestration-workspace/decisions/0024-canvas-pending-notices.md) 替代，未绑定触发不再留在预览右侧。

截图仅本机临时产物，不提交。

### 画布待处理事项弹层迭代记录（2026-10-21，DPR 2，headless Chromium，真实控制台入口）

维护者实机评审指出未绑定触发不适合在预览右侧整排展开：它们不是常驻的实时状态，而是可聚合的配置提醒。处理方式：删除 `pet-action-workflow__canvas-context` 与 `__unbound-triggers`，当前状态组的未绑定触发与动作 warning / danger 状态聚合为画布视口右下角带数量角标的警告按钮（`pet-action-workflow__notices`，right / bottom 20px，z-index 7）；点击后向上展开非模态「待处理事项」面板，分「未绑定触发」与「动作提醒」两组，条目点击关闭面板并打开对应 Inspector，焦点进入绑定选择器或属性卡。面板支持 Escape 返回触发按钮、外点关闭、状态组切换重建；全部解决后入口整体隐藏。长期规则见 [0024](../../design/action-orchestration-workspace/decisions/0024-canvas-pending-notices.md)。

复验结果（`?view=console-smoke&scenario=blueprint-notices&section=blueprint&sidebar=expanded`，本轮新增的隔离场景）：

| 尺寸 | 观察 |
| --- | --- |
| `1100x760` | 收起态只有右下角 `3` 项警告按钮（未绑定触发 2 + 动作提醒 1）；面板 `(758,433)-(1080,698)` 在视口内，与缩放工具、新增动作组、预览卡无重叠；workspace clientWidth / scrollWidth 880/880 |
| `820x620` | 面板 `(478,293)-(800,558)` 在视口内；Inspector 打开后底边与警告按钮顶边相接 2px（按钮 z-index 7 高于 Inspector 的 3，观感为贴合）；workspace 820/820 |
| `560x420` | 面板 `(222,91)-(544,356)` 在视口内，与底部新增动作组按钮留 4px；workspace 560/560，无横向溢出 |

三个尺寸均无控制台报错；Escape 关闭并回到触发按钮、外点关闭、Tab 从按钮进入首条目、切到无待处理事项的状态组后整体隐藏均通过，面板展开时缩放 / 重置与新增动作组仍可命中。窄容器下原先的面板偏移会压住新增动作组按钮顶缘 4px，本轮把 `@container (max-width: 620px)` 里的面板偏移由 8px 提到 16px 修正。截图仅本机临时产物，不提交。

## 风险与待决策项

### 已决策（Wave 0）

- 首个真实状态族：`用户反馈`（按默认建议执行）。
- Wave 2 是否接入真实 preferences 保存：仍待 Wave 2 评审，当前 Wave 0 仅本地静态 draft 状态展示。
- 状态组折叠：Wave 0 未实现折叠，状态组只作为导航分区。

### 已决策（2026-09-04 线路交互评审）

- 默认静止，不自动激活或轮播线路。
- 线路代表一次触发事件；点击线路或边标签触发一次链路，回落后恢复静止。
- 节点点击只选择 / 检查对象并同步 inspector，不触发线路。
- 选中态与执行态分离。长期事实见 [动作编排工作区设计空间](../../design/action-orchestration-workspace/INDEX.md)。

### 风险

- 当前一个动作组的产品 contract 仍以单一 trigger binding 为主，画布不能暗示任意多入口编辑已经受支持。
- scheduler 的随机自由活动池不是指向单一动作组的普通边，需要专门的聚合节点语义。
- 如果 inspector 直接复用现有素材管理页面的完整 markup，可能重新引入页面跳转和上下文丢失。
- 如果 Wave 1 直接引入可拖拽图编辑器，会增加键盘可达性、局部滚动、序列化和维护成本，超出 demo 验证目标。
- 如果只继续增加节点字段而不维护运行态舞台和线路总览，界面会重新退化成列表罗列；后续评审必须优先检查“当前运行态是否可见”和“跨状态线路是否可扫读”。

### 待决策

- Wave 2 是否仅做本地 draft，还是直接接入现有 preferences 保存；默认建议先本地 draft，再做保存。
- 执行中再次点击同一条或其他线路时，采用忽略、排队还是受控打断。
- 点击线路后是否同步选择目标动作节点；在决定前应保留现有 inspector 选择。
- 未绑定线路是否只展示禁用原因，还是允许点击后进入绑定编辑。
- 是否需要提供开发者模式显示 action id / motion token；默认放到现有动作开发控制台，不进入普通 demo 主层。

## 文档回填

动作编排工作区专门设计空间已建立，用于在 demo 仍 active 时承接稳定交互决策；这不等同于工作流已经成为正式产品入口。后续继续按实际落地内容回填：

- `docs/product/动作编辑产品说明.md`：如果工作流成为正式长期 authoring 入口；
- `docs/product/桌宠编辑模型.md`：如果动作组与状态组的用户心智发生稳定变化；
- `docs/design/action-orchestration-workspace/`：已承接工作区长期视觉 / 交互规范与 decision log；后续交互变化必须同步维护；
- `docs/architecture/`：只有当新增 workflow view model、workspace metadata 或 transition contract 成为稳定边界时才更新；
- 本文移入 `docs/development/done/` 前，必须完成上述长期文档回填，并在 `docs/development/done/README.md` 增加摘要。

## 完成定义

当 standalone demo 具备真实动作组数据投影、可选择节点、可在 inspector 中查看动作素材和行为摘要、通过三档桌面窗口视觉 QA，并完成 Go / Iterate / No-Go 评审记录时，本路线的 demo 阶段才算完成。仅有一张静态概念图或没有真实状态语义的 canvas 不算完成。
