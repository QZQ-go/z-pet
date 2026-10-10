ID: ZP-2026-0116
Kind: maintenance
Priority: P1
Title: AI 设置模型总览与连接独立维护
Owner: qzq
Created: 2026-10-10
Updated: 2026-10-10
Scope: console, ai settings UI, model chat entry, WebView verification
Source: 2026-10-10 用户确认模型总览优先方向；docs/material/reports/model-management-layout-research-2026-10-10.md
Depends-On: -
Related: ZP-2026-0088, ZP-2026-0089, ZP-2026-0093, ZP-2026-0097.3, ZP-2026-0108, ZP-2026-0114

# AI 设置模型总览与连接独立维护

## 当前交接摘要

2026-10-10 在独立工作树 `.worktrees/zp-2026-0116`、分支 `codex/zp-2026-0116-ai-model-overview` 完成实现。AI 设置默认进入模型页，三页同级；跨连接已启用模型可以搜索、按服务 / 连接筛选，并完成添加、目标模型编辑 / 移除 / 测试 / 开始聊天。

模型身份贯穿配置、测试和聊天入口，使用 `configurationId + modelId`；模型行测试采用内存快照，显式聊天目标无效时拒绝替换。跨窗口配置刷新保留有效筛选、滚动、焦点及未保存的表单输入，凭据不写入 DOM 属性或配置。隔离 macOS WebView 已验证实际模型页点击 A2 的请求，以及同名模型跨账号的路由隔离。最终检查与证据登记完成后移入 `done/`。

## 已确认目标

进入 AI 设置即可查看已添加模型，跨供应商搜索和筛选，直接操作某个模型；连接维护与模型总览是同级入口。

1. 页面采用「模型 / 连接 / 高级设置」同级导航，默认打开模型页。保留既有首启向导、配置加载失败与离线演示路径。
2. 模型页采用紧凑行列表，展示模型名称、所属连接 / 服务商、准确的状态与行内操作。沿用现有灰底、青绿强调、hairline 与共享控件，不增加第二套页头。
3. 工具栏提供搜索、供应商筛选与「添加模型」。多连接场景可进一步按连接筛选；连接页「管理模型」直接定位该连接的模型总览。
4. 模型行提供开始聊天、测试、编辑与移除；高级参数进入二级编辑。添加模型仍经过目标连接的推荐 / 远端 / 手动候选流程。
5. 连接页保留 API Key、地址、服务模式、连接测试与删除等维护职责；高级页保留新会话默认模型、自动命名及现有设置。

## 实施前基线与实现入口

下表保存制定计划时的入口与待处理事实。实现新增 [模型总览派生与渲染](../../../src/console/ai-settings-model-overview.ts) 和 [总览交互与位置恢复](../../../src/console/ai-settings-model-overview-interactions.ts)，在原装配层传递页面 / 筛选 / 目标模型状态，不增加持久配置 schema。

| 领域 | 代码入口与需要处理的事实 |
| --- | --- |
| 页面状态 | [ai-settings-state.ts](../../../src/console/ai-settings-state.ts)：`ConsoleAiSettingsPage` 当前仅 connections / advanced，初始为 connections；新增模型页及搜索 / 筛选状态 |
| 页面与页头 | [ai-settings.ts](../../../src/console/ai-settings.ts)、[app-rendering.ts](../../../src/console/app-rendering.ts)：当前导航、内容与新增连接页头动作均有连接页假设，需要一起核对 |
| 状态传递 | [app-render-model.ts](../../../src/console/app-render-model.ts)、[app-section-interaction-context.ts](../../../src/console/app-section-interaction-context.ts)、[app-section-interactions.ts](../../../src/console/app-section-interactions.ts)：将新增状态送入渲染和交互，避免只在 DOM 内保存 |
| 模型数据 | [ai-settings-store.ts](../../../src/ai/ai-settings-store.ts)、[ai-settings-render-utils.ts](../../../src/console/ai-settings-render-utils.ts)：复用 configuration / 启用模型派生与服务商名称规则；无需新增配置 schema |
| 模型编辑与保存 | [ai-settings-panel.ts](../../../src/console/ai-settings-panel.ts)、[ai-settings-form-dialog.ts](../../../src/console/ai-settings-form-dialog.ts)、[ai-settings-model-manager-interactions.ts](../../../src/console/ai-settings-model-manager-interactions.ts)、[ai-settings-configuration-save-flow.ts](../../../src/console/ai-settings-configuration-save-flow.ts)：现有添加 / 移除属于连接表单草稿，保存后生效；单模型操作要保留其他字段与凭据 |
| 测试 | [ai-settings-connection-test-actions.ts](../../../src/console/ai-settings-connection-test-actions.ts)、[ai-settings-wiring.ts](../../../src/console/ai-settings-wiring.ts)：当前已保存连接测试使用 configuration.modelId；模型行需用内存快照指定目标，不能先保存表单来切换测试模型 |
| 聊天入口 | [pet-chat-connection-intent.ts](../../../src/chat/pet-chat-connection-intent.ts)、[pet-chat-window.ts](../../../src/shell/pet-chat-window.ts)、[chat-view.ts](../../../src/bootstrap/chat-view.ts)、[pet-chat-bootstrap.ts](../../../src/chat/pet-chat-bootstrap.ts)、[pet-chat-app.ts](../../../src/chat/pet-chat-app.ts)：现有意图仅指定连接，多模型时再次选模；模型行入口需增加可选 modelId 并贯穿 URL / 事件 / 聊天消费 |
| 样式与验证入口 | [console-ai-settings.css](../../../src/styles/console-ai-settings.css)、[select-menu.ts](../../../src/console/select-menu.ts)、[console-smoke-fixtures.ts](../../../src/bootstrap/console-smoke-fixtures.ts)、[console-smoke-scenarios.ts](../../../src/bootstrap/console-smoke-scenarios.ts)：复用共享菜单和真实 smoke surface，增加确定性的模型总览状态 |

可新增一个聚合列表 renderer / view-model 模块，避免将筛选、状态和全部模型动作继续堆进面板装配入口；只按实际重复与职责拆分，不建设通用管理框架。

## 数据与动作规则

### 模型范围与筛选

- 总览来源是 `getConfigurations()` 与既有启用模型 helper。推荐或远端发现但尚未启用的条目留在添加流程，不把 `models` 元数据全量当作已添加模型。
- 每行使用 `{ configurationId, modelId }` 身份，排序保持确定性。同名跨连接、同供应商不同账号均独立展示；搜索包含模型显示名 / ID、连接名和用户可理解的服务名。
- 供应商筛选复用 service preset / service name 的既有展示事实，不能只按 transport providerId 分组，导致不同兼容服务被合并。自定义连接没有可靠品牌归属时保留明确来源，不从原始地址猜品牌。
- 连接定位使用 configurationId。筛选失效（连接被删除等）时恢复有效范围并给出明确空态；保存、测试与局部重绘保留当前搜索 / 筛选、滚动与合理焦点。筛选仅为 UI 状态，不写入 AI 配置或跨窗口聊天意图。
- 连接页仍展示模型数量与简短摘要，作为维护时的背景信息；「管理模型」跳到连接范围，不再作为查看模型的必经二级窗口。

### 模型状态、测试与修改

- Key 状态属于连接，模型测试状态属于具体 modelId；`connectionTest` 只保存最近一次单模型记录。只有记录 modelId 匹配且 revision 有效的行可显示该测试结果，其他行不能借用同连接的成功状态。
- 模型行测试使用目标模型的内存快照、既有 route resolver / tester / credentialRef，并沿用显式触发、风险提示、pending 与失败恢复规则。不能调用先保存表单的 testAndSave 流程，不能改变连接测试模型、会话选模或固定默认。
- 测试结果仍通过 `recordConnectionTest` 与 `testRevision` 防止编辑 / 删除后的迟到结果写回。首期保持既有「连接最近一次单模型测试」存储，不增加全量模型健康检查或新的持久测试历史。
- 添加 / 编辑复用现有模型候选、协议覆盖与草稿保存语义。当前没有独立单模型 editor，可按需收窄已有管理窗口的内容；模型总览直接显示结果，模型编辑窗口只围绕目标对象。取消不写配置，保存失败不显示成功，不覆盖其他模型或未保存的连接 Key。
- 记录 Dialog 的来源页面、真实触发器与稳定模型行身份；取消 / 保存后恢复到该模型行或添加入口，目标已消失时回到列表中的合理位置。现有关闭逻辑只查找连接页编辑按钮，不能直接沿用为模型页焦点恢复。
- 移除仅影响目标连接中的模型，沿用现有至少保留一个启用模型的限制。移除当前连接测试模型时，草稿回退到同连接第一个剩余模型，保存后生效。store 将新会话默认、最近使用和标题模型的无效引用清为 null，不给这些引用自动指定替代模型；后续新会话继续按既有默认 / 最近使用解析规则处理。
- 既有会话历史不改写；目标模型已被移除的会话仍按既有 readiness 路径处理。

### 用指定模型开始聊天

- 复用 [ZP-2026-0114](../done/ZP-2026-0114-connection-scoped-chat-entry.md) 的连接意图，增加可选 modelId。模型行显式指定时直接使用该模型；原连接入口未指定时保持唯一模型直入 / 多模型限定选模的行为。
- 新字段只传模型身份，沿用 URL / 事件校验，不传 API Key、地址或配置快照。新窗口、已有窗口、browser fallback、bootstrap 缓冲与聊天侧重试必须保留同一目标；特别核对当前重试重新创建 intent 时不会丢弃 modelId。
- 聊天侧刷新配置后验证目标属于该连接且仍启用。显式 modelId 无效时失败并提供恢复入口，不能降级到另一个模型或原会话。
- 保留新空会话 / 安全复用、输入与附件保护、忙碌阻断、取消、快速点击去重与迟到回调规则。成功应用后只更新会话选择与最近使用，不修改固定默认或标题模型。

## 分步交付

### 1. 模型列表派生与页面状态

- [x] 建立已添加模型 view-model、稳定身份、显示来源与状态派生。
- [x] 完成搜索、供应商 / 连接筛选，接入 console state 与 render / interaction 上下文。
- [x] 定向测试跨连接同名、未启用候选排除、兼容服务区分、筛选失效与测试结果归属。

完成条件：数据层可稳定生成准确列表，查询与筛选不会修改配置；暂不改变聊天意图。

### 2. 一级模型页与导航

- [x] 接入「模型 / 连接 / 高级设置」，将默认页设为模型；页头动作随当前页切换。
- [x] 渲染紧凑模型行、工具栏、未配置 / 无匹配 / 加载 / 存储失败等状态。
- [x] 连接页「管理模型」定位连接筛选；保留首启与修复连接路径、页面滚动合同和表单关闭后的返回位置。
- [x] 新筛选使用现有共享选择菜单，覆盖键盘、关闭、焦点与长名称；增加 smoke fixture 并做第一轮真实页面观察。

完成条件：不进入供应商或 Dialog 即可看到模型并筛选；三页导航、空态与窗口缩小均可操作。

### 3. 模型操作闭环与指定模型聊天

- [x] 接入添加、单模型编辑和移除，保留草稿、保存、至少一个启用模型与默认引用清理契约；记录真实 Dialog 触发器并完成焦点恢复。
- [x] 接入目标模型测试，用临时快照指定 modelId，按行呈现 pending / 成功 / 失败，拒绝过期结果。
- [x] 扩展可选 modelId 的 intent、URL / 事件与 bootstrap / chat 消费及重试，模型行直接进入明确模型的聊天。
- [x] 定向回归准确请求路由、同名跨账号、无效目标、忙碌 / 输入保护、快速点击及原连接入口行为。

完成条件：所有模型行操作可从总览完成；测试和聊天的实际快照对应被点击的连接 / 模型，其他配置不会被误改。

### 4. 验证、文档与收尾

- [x] 完成浅色 / 深色的三档桌面窗口视觉与交互验收，记录入口、DPR、溢出指标和观察结论。
- [x] 用隔离 WebView 与本地 loopback fixture，通过真实模型页 DOM 行按钮验证发送：连接 A 启用 A1 / A2 且 configuration.modelId=A1，点击 A2 后无需 picker，实际请求 model=A2；另外验证 A/B 同名模型的 endpoint / 凭据隔离。复用现有 connection-entry harness 扩展真实入口与精确 modelId 场景，直接调用 intent / store 的测试不能替代页面点击验收。
- [x] 执行 `npm test`、`npm run build`、`npm run docs:check` 与 `git diff --check`。
- [x] 同步控制台设计、UI 参考入口、相关配置 / 聊天契约文档与调研落实状态；更新任务交接摘要并登记验证证据。

完成条件：实现和验收证据一致，长期文档描述实际行为；未通过的门禁或未覆盖平台明确登记，满足验收后才进入 `done/`。

## 验收矩阵

| 场景 | 必须证明 |
| --- | --- |
| 两个连接、五个已添加模型 | 默认模型页直接显示五项；可搜索 / 筛选，无供应商下钻要求 |
| 同供应商多账号、跨供应商同名模型 | 记录和动作按 configurationId + modelId 区分，不合并、不串账号 |
| 推荐 / 远端目录含额外候选 | 首屏仅显示已添加项；添加候选不自动启用，取消无配置变化 |
| 无配置、无匹配、配置加载失败 | 有正确空态 / 恢复动作，失败不伪装成零模型，既有首启路径可用 |
| 连接缺 Key / 无需 Key / 模型未测试 | 状态准确；无 Key 本地服务不误报，未测试不新增禁聊门禁 |
| 在连接 A 测试非默认模型 A2 | 实际请求 model=A2；连接测试模型、defaultChatModel、lastUsedModel 和会话选择不变 |
| A1 成功后测试 A2；测试中修改或删除 | 不把 A1 成功传播给 A2；按最近单模型记录展示；旧 revision / 已删除目标结果被拒绝 |
| 添加 / 编辑 / 移除 / 取消 / 保存失败 | 目标之外的模型、凭据和表单草稿保持正确；最后一个模型禁止移除；默认引用按已有规则清理 |
| 模型行聊天：新窗口 / 已有窗口 / bootstrap 未完成 / 重试 | 指定模型无需再次选模，重试仍保持原模型，下一次真实发送使用目标 endpoint / model / credentialRef |
| 多模型连接 A：测试模型为 A1，从真实页面点击 A2 | 不出现第二次选模，loopback 收到 model=A2；不能仅以 A/B 同名模型测试证明指定模型正确 |
| 模型行聊天：目标失效、草稿 / 附件 / streaming、快速点击 | 明确阻断或保留最新合法意图；输入不丢、旧会话不被误发送或取消、默认不被改写 |
| 连接入口及普通桌宠 / 托盘入口 | 原连接多模型选模行为保持；普通打开继续恢复既有会话 |
| 重绘、跨窗口配置刷新、菜单 / Dialog 关闭 | 搜索和有效筛选保持，列表及时更新；返回真实模型行 / 添加按钮，滚动、焦点恢复与 listener 清理正常 |

UI 验收按 [z-pet-ui-workflow](../../../.agents/skills/z-pet-ui-workflow/SKILL.md)：`1100x760`、`820x620`、`560x420`，浅色 / 深色；检查主操作可见、长名称、工具栏换行、菜单 / Dialog 位置、键盘操作、焦点和 console main 的滚动归属。本机截图不提交 Git。

桌面验收使用隔离 identifier / AppLocalData 或既有隔离 E2E harness，仅用合成 loopback 配置与凭据。默认验收 WebView，DComp 不作为本任务门禁；真实 provider 调用不是必需条件。

## 范围、依赖与回滚

本任务不增加 provider 协议、OAuth、供应商目录、批量模型健康检查、配置迁移或 Tauri 权限，也不扩成全局 UI 主题 / 菜单迁移。模型能力筛选、收藏、拖动排序与多选批量操作不在首期范围。

ZP-2026-0108 与 0097.3 的现有共享控件可直接复用，不依赖它们全部收尾；默认模型 / 自动命名选择器迁移仍归 0108。ZP-2026-0114 已完成的聊天入口是本任务基线，0093 harness 用于补充可重放验收，不重开其全部发行范围。

主要风险是错用连接身份、将测试模型误当聊天默认、局部保存覆盖草稿、跨窗口意图丢失 modelId。以上风险以数据和实际请求断言验证，不能只检查按钮文案。

回滚以本任务的 UI 导航 / 聚合列表和可选 modelId 接线为范围，恢复连接页默认入口；现有配置、凭据、会话历史和模型引用继续由原格式读取，不通过删除用户数据回滚。各阶段保持可审阅提交边界，但只有完整动作闭环与验收通过后才交付用户。

## 计划阶段记录

- 2026-10-10：用户确认方向，完成现有模型管理、测试与聊天意图入口核对；任务登记 `ready/`。
- 2026-10-10：独立工作树完成实现与回归。`npm test`：333 个文件、4161 通过、1 跳过；`npm run build` 通过；模型总览定向测试、模型操作 / 交互回归和新增迟到回调回归均通过；`npm run docs:check` 与 `git diff --check` 通过。
- 2026-10-10：浏览器入口 `/?view=console-smoke&scenario=ai-overview` 在 `1100x760`、`820x620`、`560x420` 浅 / 深色完成 DPR 1 验收；隔离 macOS WebView `connection-entry` 通过 App 46/46、编排 13/13，实际 A2 请求 `loopback-secondary`，A/B 同名模型 endpoint 与凭据隔离通过。详细脱敏证据见 [模型总览验收报告](../../material/reports/ai-model-overview-acceptance-2026-10-10.md)。
