# 交互蓝图端口连线开发复审与 MVP 取舍

- 日期：2026-10-12（Asia/Shanghai）
- 状态：复审历史与后续方向；维护者已决定撤回，MVP 前暂缓
- 任务：[ZP-2026-0121（deferred）](../../tasks/deferred/ZP-2026-0121-blueprint-controlled-trigger-port-binding.md)
- 审计基线：`dev` / `2cedb741`；功能提交 `5e10680a`（2026-10-12 00:57:58），合入时间 10:22:54
- 方法：提交前后源码对照、独立子代理数据层审计、现有专项测试、Ego Chromium 真实控制台 renderer 的隔离数据交互
- 调查阶段产出：报告及任务事实修正；后续维护者确认撤回，本报告追加决定与验证，原调查证据按当时基线保留

## 已确认的决定

2026-10-12，维护者确认撤回本次功能，并要求保留现存问题及后续方向，防止以后重开任务重复踩坑。当前实施按 [0019：MVP 前暂缓端口连线](../../design/action-orchestration-workspace/decisions/0019-defer-port-binding-before-mvp.md)：完整撤回 `5e10680a` 的运行时代码增量，恢复原有图示/试演与属性绑定；任务进入 deferred。以下审计、代码行号和提案描述的是撤回前的 `2cedb741`，不能被当成现行实现或继续开发授权。

重启须先验证完整交互原型及安全写入边界。数据层有价值的改进可独立评估，但不能直接恢复包含回落语义改变和全表快照 Undo 的旧实现。代码撤回不自动修复已写入的配置，也不推测旧 completion。

## 结论

当前版本尚不足以作为直觉明确的连线编辑交付。问题涉及对象表达、输入反馈、布局与关系保存，不能仅靠移动触发源列表和移除重复圆圈解决。

技术上受控连线可行：本次已用真实指针操作完成未绑定触发源到动作端口的绑定，现有 TypeScript/SVG 结构也能继续实现预览线和吸附。主要投入在于统一交互契约，并验证创建、改绑、取消、失败和撤销的完整生命周期。

对 MVP 的建议是：优先撤回本次增量，恢复原有图示、线路试演与 Inspector 绑定路径；若维护者仍希望把画布连线作为 MVP 核心能力，先验证一套完整的交互原型，再决定实现。仅隐藏端口而原样保留本次保存逻辑，会留下本次发现的数据回归。

这一建议不要求移除既有的关系连线显示、线路试演或动作编辑。暂缓的是新增的拖线编辑手势与常驻触发源列表。

## 原目标与实际完成度

任务的目标是把普通触发关系的创建从 Inspector 带到画布，同时保持已有选择、试演、解绑、持久化及特殊 route 编辑能力。

| 任务承诺 | 本次核对结果 |
| --- | --- |
| 看见触发源与动作组关系 | 新 source 列表是固定视口浮层；已保存边仍从静息 hub 出发，没有连到 source，存在两套关系表达 |
| 未绑定 source 拖到动作组 | 必须命中额外的小端口；落在卡片主体不保存且无反馈；精确落点可保存 |
| 连接过程可理解 | 未实现跟随指针的预览线；只高亮实际命中的端口；非法落点不解释原因 |
| 取消恢复静止 | 键盘 Enter 开始、Escape 取消后，连接状态清除，但 source 仍残留高亮 |
| 已有绑定可以继续编辑 | 新 source 对已绑定项禁用；必须先在旧边右键解绑再拖线。端点改绑确实被留到后续波次 |
| 与原操作等价 | 旧未绑定入口能打开目标选择；新 source 单击却清空选择。相同触发出现两个入口且行为不同 |
| 不遮挡预览、节点及 Inspector | 未满足；source 与预览重叠，新目标端口与旧装饰端点重复绘制 |
| 保持原回落和特殊 route 语义 | 普通重新绑定改变 completion；随机活动池 Inspector 解绑失败，详见下文 |
| 安全撤销 | 撤销恢复整份旧关系表，会覆盖之后其他触发的修改 |

当前默认套组的用户反馈页有 5 个 source，全部已绑定，意味着新增最显眼的一整列默认都不能执行其主要动作。未绑定触发在旧的顶部入口和新增 source 列表同时出现，又进一步增加了入口重复。

## 已确认的问题

### 1. 布局及输入反馈

- source 列表绝对定位在左上角，`z-index: 4`；预览卡也在左上角，层级为 3。1180×720 时实测两者相交区域为 **180×218 CSS px**。
- 旧 `.pet-action-workflow__graph-node--action::before` 端点仍在；新 `.pet-action-workflow__target-port` 又画一个圆圈。两者中心不同，形成双圈。
- 已绑定 source 的点击直接返回；未绑定 source 的占位 action ID 被转为空选中项，Inspector 隐藏、焦点随重绘丢失。
- 拖到卡片主体没有提交事件；准确拖到 target port 后才保存，并出现成功与撤销 toast。
- 端口命中区域随画布缩放缩小，560px 宽的 fallback 中实测约 11×15.4 CSS px；没有整卡接收或邻近吸附。
- 键盘 Enter 开始连线再 Escape，画布 `is-connecting` 清除，但 source 的 `is-connecting` 保留。说明视觉状态与连接状态没有统一管理。

入口：[renderer / 输入处理](../../../src/playground/pet-playground-action-orchestration-workflow-demo.ts)（`renderGraphCanvas`、`handleClick`、`clearConnection`、pointer / keydown handlers）；[样式](../../../src/styles/playground-action-orchestration-workflow.css)（source-list、target-port、旧 graph-node 伪元素）。

### 2. P1：重新绑定悄悄改变动作回落

新增 `bindPetActionRoute` 默认给关系写入 `completion.target = idle`，控制台调用没有传入原 completion。使用默认摸头关系运行真实函数做前后对照：

| 路径 | 解绑后重新绑定到原动作的 completion |
| --- | --- |
| 原 `triggerBindings → updatePetActionGroupState` | `previous` |
| 新 `unbindPetActionRoute → bindPetActionRoute` | `idle` |

这会改变运行时动作完成后返回的状态。触发条件包括从 Inspector 解除后重新添加，以及先解绑再拖线；不局限于新手势。定位：[pet-action-routes.ts](../../../src/suite/pet-action-routes.ts) 第 201 行、[app-section-interactions.ts](../../../src/console/app-section-interactions.ts) 第 1015 行；运行时消费位于 [pet-runtime.ts](../../../src/runtime/pet-runtime.ts) 第 1186 行。

这是函数层真实输入对照，未在本次浏览器试演中进一步验证实际桌宠的回落动画。

### 3. P1：较早的撤销覆盖后续关系编辑

新增 Undo 保存和恢复的是整份 `actionRoutes`。在隔离控制台通过 DOM 驱动真实右键菜单和点击处理，快速完成：

1. 解除摸头 A；
2. 解除点击身体 B；
3. 在两个撤销通知都还存在时，点击 A 通知的撤销。

结果：A、B 都恢复，B 的后续修改被一并覆盖。操作前后 source 的 bound 状态由 `false/false` 变成 `true/true`。普通逐次自动化指针调用耗时较长，首次尝试时第一条 toast 已过期；快速 DOM 驱动复现了有效通知窗口内的交错操作，并由独立函数重放交叉确认。

定位：[app-section-interactions.ts](../../../src/console/app-section-interactions.ts) 第 950、964 行；toast 叠加行为见 [pet-console-toast.ts](../../../src/console/pet-console-toast.ts) 第 200 行。另有撤销跨套组时旧快照与当前活动套组混用的源码风险，本次未进行完整跨套组 UI 验证，不列为已复现结果。

### 4. P2：原有随机活动池的解绑保存失败

真实浏览器操作：进入自由活动 → 选择手机动作组 → Inspector 的“触发方式”选择“解除此触发”。页面显示“保存失败，触发映射未更改，请重试”，原有 3 条随机池边仍在。

原因：控制台只在 `nextToken` 是 scheduler 时走特殊分支；解除操作的 `previousToken` 是 scheduler、`nextToken` 为空，于是被新增通用 unbind 拒绝。定位：[app-section-interactions.ts](../../../src/console/app-section-interactions.ts) 第 993、1005 行、[pet-action-routes.ts](../../../src/suite/pet-action-routes.ts) 第 221 行。

### 5. 测试与交付证据不足

独立审计运行以下现有测试，合计 **97/97 通过**：

- `src/suite/pet-action-routes.test.ts`
- `src/playground/pet-playground-action-orchestration-workflow-view-model.test.ts`
- `src/playground/pet-playground-action-orchestration-workflow-demo.test.ts`

本提交实际上新增 3 个用例：mutation 基本 bind/unbind、canonical 读取优先、合成 pointer 事件触发绑定。拖线用例在 jsdom 中直接向目标派发 `pointerup`，不能证明真实命中、pointer capture、取消、保存重载或视觉可理解性。

没有新增 completion 保留、随机池解绑、交错 Undo、键盘取消残留或保存失败的对应测试。任务记录中“取消与既有交互覆盖”的说法不能被解释为这些新路径已经完整验收。

## 浏览器验证范围

- 日期：2026-10-12。
- 入口：`http://127.0.0.1:1420/?view=console-smoke&section=blueprint`。
- 使用生产控制台 renderer 与内存 fixture；没有修改用户日常套组。
- Ego Chromium，DPR 2；主要操作在 1180×720 完成。一次拖线实验因截图工具变更 viewport 后实际为 590×360，精确目标仍可完成；尺寸作为该实验边界如实记录。
- source 点击、卡片主体落点失败、精确端口落点成功、旧绑定入口打开、键盘取消残留、随机池解绑失败均观察到实际页面结果。
- 交错撤销使用快速 DOM 事件调用真实 UI handlers，并观察保存后重绘；不把它描述成全程原生指针测试。

| Viewport | 初始预览 | source 与预览交叠 | 第一个 target 命中区域 | 页面横向溢出 |
| --- | --- | --- | --- | --- |
| 1180×720 | 展开 | 180×218 px | 约 19×26.6 px | 无 |
| 1100×760 | 折叠 | 180×10 px | 18×25.2 px | 无 |
| 960×600 | 折叠 | 180×10 px | 15×21 px | 无 |
| 820×620 | 折叠 | 180×10 px | 16×22.4 px | 无 |
| 560×420 | 折叠 | 180×4 px | 11×15.4 px | 无 |

没有页面横向溢出不能证明浮层之间没有遮挡。1100px 时剩余画布宽度低于预览的自动折叠阈值。

本轮 Ego 截图接口两次 `Page.captureScreenshot` 超时，底层非 surface 截图也失败；没有生成可用于本轮视觉验收的新截图。布局结论依据 DOM 几何、CSS 与用户提供的真实截图；功能结论依据页面事件与 DOM 状态。没有运行原生 Tauri WebView、DComp 或持久化重载验收。

## 回退边界

调查时 HEAD 是合入本功能的 `2cedb741`，其后没有依赖新接口的后代提交；新增 mutation 的生产引用只在本次控制台接线中。此次没有新增存储 schema 或执行数据迁移，普通已保存关系仍能被旧读取路径理解。

可以通过新的 revert 提交撤销 `5e10680a` 的增量，或对合并提交按 `dev` 主线父提交撤销。具体执行前仍需核对工作区和最新提交；不应重置整个 `dev`、删除其他任务提交或改写历史。也要同步撤销本次实现事实声明，保留本报告解释决策依据。

代码回退不会自动恢复此前已被改写的 completion。如果用户已在该版本编辑过绑定，后续需依据旧配置或可信备份核对，不能猜测原值。

数据层有可独立保留的收益：canonical 读取优先于可能陈旧的 legacy binding；scheduler pool 按实际成员投影；普通 single mutation 减少无关关系重建。但新增写入和撤销不能原样保留。普通 token 的多目标 pool 仍只显示首目标，是既有技术债，本次并未完成全量表达；不能以“数据层已完成”为理由直接保留全部改动。

## 两条产品路径

| 路径 | 用户得到什么 | 工作范围 | 对 MVP 的判断 |
| --- | --- | --- | --- |
| A：暂缓拖线编辑 | 原图示继续看关系和试演，选择动作后在属性中增删触发，未绑定入口直接选择目标 | 撤销本次增量，验证旧编辑能力恢复；按需要改善“修改触发”的可发现性 | 推荐。能力闭环已存在，避免把图编辑完善成本放进 MVP |
| B：继续，但重做完整关系交互 | 触发源、真实边和动作目标保持一致，创建与改绑可以直接在画布完成 | 重排关系图、统一端口和坐标、连接状态机、保存/撤销修复、真实指针与键盘验收 | 可行，但应先验证原型，再承诺进入 MVP |

“只移动浮层、删掉一个圆圈”不能解决绑定源与边不一致、单击空反馈、不能改绑以及保存回归，不构成第三条足够完整的交付路径。

### B 路径的最小完整交互提案

这是未来重启的候选提案，须按 0019 重新验证后才能实施：

1. **一套对象关系。** 画面中的触发源就是实际边的起点，动作节点是终点；源与目标在同一画布坐标系。静息/返回状态降为独立的执行参照，不再同时承担触发源角色。去掉重复的顶部未绑定入口。
2. **单击有结果。** 点击触发源显示当前目标、未绑定状态和修改入口；已绑定项保持可检查、可改绑。试演有明确播放操作，避免用户只能靠尝试区分点击与连接。
3. **两次点击可完成，拖动是快捷方式。** 选定触发后点目标动作即可建立关系；拖端口时有跟手预览线，整张合法动作卡接收落点并吸附到唯一端口。端口热区在缩小时保持可用。
4. **直接改绑。** 已绑定触发改到另一动作时一次提交，无需先把旧关系删除；取消和失败保留原绑定，成功后可撤销这一条修改。
5. **可靠的编辑状态。** 统一处理 pointer capture、pointercancel、Escape、键盘、切换状态组与重绘；反馈区分可绑定、冲突、保存中、失败。撤销只处理对应关系并检查后续变更，保留 eligibility 和 completion。
6. **特殊关系有明确边界。** 随机池、工作信号与跨状态组修改仍使用明确的属性入口，普通端口不暗示能够表达任意连接。

成熟图编辑器已有预览线、邻近端口吸附、点击连接和重接边等交互参考，说明这些能力本身可实现：[React Flow Connection Line](https://reactflow.dev/examples/edges/custom-connectionline)、[connectOnClick](https://reactflow.dev/api-reference/react-flow)、[Reconnect Edge](https://reactflow.dev/examples/edges/reconnect-edge)。这里只借鉴交互完整性；当前项目为原生 TypeScript，引入 React 及图编辑库需要额外技术评估，本报告不建议为了本次修复立即迁移框架。

### 继续实现前的决策验证

先用隔离、可丢弃的原型让维护者不依赖口头指导完成以下三项：给未绑定触发指定动作、把已有触发换到另一动作、解除后撤销且不影响其他修改。同时观察是否能解释静息状态与触发源各自含义。

原型通过后再接持久化，并覆盖预览展开/折叠、属性显示、缩放平移、非法落点、取消、失败、交错撤销和重载。原型未通过时采用 A，不继续用更多说明文案补偿不清晰的关系表达。

调查后维护者选择 A：先撤回并保留这些问题与方向，MVP 前不继续端口连线。B 作为未来候选保留，不能被当作当前实施计划。

## 撤回验证

2026-10-12，按维护者决定反向应用 `5e10680a` 的全部 `src/` 增量，运行时代码恢复合并提交 `2cedb741` 的第一父提交。`git diff 2cedb741^1 -- src ':!src/console/app.test.ts'` 为空；唯一额外代码增量是原控制台集成测试中的回归验证。没有重置分支、改写历史或删除其他任务提交。

保留了既有右键解绑、独立节点、新增动作、素材替换与管理等其他任务能力。新增常驻 source 列表、target port、拖线与键盘接线、canonical adapter、mutation 与全表 Undo 集成全部撤回；动作节点仅保留原有 8×8 px 装饰端点。

### 自动检查

- `npx vitest run src/console/app.test.ts`：49/49 通过。扩展原属性编辑用例，读取保存后的套组确认摸头解除再添加仍是 `completion.target = previous`；新增随机活动池解绑用例，确认 canonical route 删除、legacy binding 为空且其他触发回落不变。
- `npm test`：336 文件通过，4259 测试通过、1 跳过。
- `npm run build`：Pi runtime 构建、TypeScript 类型检查与 Vite 生产构建通过。
- `npm run docs:check`：任务迁至 deferred、决策状态和索引更新后通过。
- `git diff --check`：通过。

### 真实页面操作与布局

复用上述本地入口及隔离内存 fixture，Ego Chromium、DPR 2。通过真实指针完成摸头线路右键解绑、未绑定入口打开属性、选择目标保存、线路试演进入 trigger 阶段及停止。随机活动池通过 Inspector 原 select 的页面自动化选择完成解绑，页面反馈“触发映射已解除”；再点击未绑定入口与“绑定随机活动池”恢复，页面反馈保存成功。未改动用户日常套组。

| Viewport | document client/scroll 宽高 | 初始预览尺寸 / 状态 | source / 新 target port | 资产加载 | 预览与打开的 Inspector 相交 |
| --- | --- | --- | --- | --- | --- |
| 1180×720 | 均为 1180×720 | 302×248 / 展开 | 0 / 0 | 无失败 | 无 |
| 1100×760 | 均为 1100×760 | 272×40 / 折叠 | 0 / 0 | 无失败 | 无 |
| 820×620 | 均为 820×620 | 272×40 / 折叠 | 0 / 0 | 无失败 | 无 |
| 560×420 | 均为 560×420 | 250×38 / 折叠 | 0 / 0 | 无失败 | 无 |

四档窗口均验证动作节点打开 / 关闭属性，以及状态组菜单 ArrowDown 打开、Escape 关闭并恢复触发按钮焦点。新增浮层与预览交叠、双端点问题随对应 DOM/CSS 撤回消失；上述几何结论不代表所有既有画布表达已经完成可用性验收。

本轮 `Page.captureScreenshot` 仍超时，没有新截图可用于视觉验收；页面操作、资产状态与 DOM 几何核对已完成。未运行原生 Tauri WebView / DComp、用户真实配置的磁盘重载或受影响旧配置修复。回归测试检查存储后的套组，但不能替代原生文件持久化验收。恢复旧路径后，普通 token 多目标 pool 的 flat 投影限制仍存在；未来数据层改进须独立验收。
