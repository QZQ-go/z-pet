ID: ZP-2026-0114
Kind: feature
Priority: P1
Title: 连接卡聊天入口传递连接意图与会话选模
Owner: qzq
Created: 2026-10-10
Updated: 2026-10-10
Scope: ai, console, chat, shell, persistence
Source: docs/material/reports/zpet-live-provider-page-chat-experiment-2026-10-09.md
Depends-On: -
Related: ZP-2026-0035, ZP-2026-0091, ZP-2026-0093, ZP-2026-0113

# 连接卡聊天入口传递连接意图与会话选模

## 当前交接摘要

2026-10-10 在 `dev` 完成连接卡入口、跨窗口意图与聊天域会话选择，已验收并归档。复用既有 ConversationStore / SQLite schema，不增加凭据传输或全局激活；整仓测试 4095 passed / 1 skipped、构建、文档检查、隔离 WebView A/B 真实发送和三档 UI 验证通过。冷启动连续点击共享原生窗口创建，初始化读取最新意图；输入保护、失效阻断与迟到回调回归齐全。长期行为已回填产品、架构与设计，证据和边界见收尾记录。改动保留在当前工作区，未提交或推送。

## 问题性质与当前入口

[2026-10-09 页面实验](../../material/reports/zpet-live-provider-page-chat-experiment-2026-10-09.md) 从连接卡进入聊天后逐一手动切换模型，因而证明了五家真实聊天可用，却没有证明卡片入口会使用所点击的连接。

这是既有产品语义与入口承诺不一致，不是会话模型持久化失效：[ZP-2026-0091](../done/ZP-2026-0091-ai-settings-first-run-ui-simplification.md) 和 [控制台设计](../../design/control-console-ui-design.md) 明确“开始聊天只打开窗口、不改选模”；本任务修订显式连接入口的语义，不重开该已完成任务。仍保留 [ZP-2026-0035](../done/ZP-2026-0035-ai-connection-session-selection.md) 的“保存 / 编辑 / 测试备用连接不抢占会话选择”规则。

以下为实现前调查基线，保留用于说明改动原因；当前行为见收尾记录。

| 代码入口 | 调查基线事实 |
| --- | --- |
| [连接卡片](../../../src/console/ai-settings-configuration-card.ts) | 第 209 行输出连接 ID 和“用某服务开始聊天”的 accessible name |
| [面板动作](../../../src/console/ai-settings-panel.ts) | 第 1025 行开始聊天 handler 不读取连接 ID，直接 `openPetChatWindow()`；对应面板测试也锁定无参数调用 |
| [窗口打开](../../../src/shell/pet-chat-window.ts) | `OpenPetChatWindowOptions` 仅有历史定位 / demo 等选项；已有窗口 show / focus，新窗口 URL 均无连接意图 |
| [聊天 view](../../../src/bootstrap/chat-view.ts) / [bootstrap](../../../src/chat/pet-chat-bootstrap.ts) | 仅接收历史定位与 demo 等入口参数；没有消费连接意图的 controller 契约 |
| [聊天 app](../../../src/chat/pet-chat-app.ts) | 历史加载恢复 active session（第 1065 行），请求解析该会话 `modelSelection`（第 492 行）；普通会话激活 / 新建会清空窗口级草稿、附件和编辑状态（第 2035 / 2157 行） |
| [回复 controller](../../../src/chat/pet-chat-reply-controller.ts) | 发起请求时捕获当前会话设置，入口没有改变选择就继续使用旧连接 |

## 目标与行为基线

用户显式点击某连接的聊天入口后，进入使用该连接的空会话，或看到需选模 / 目标不可用 / 当前忙碌等具体结果；下一条消息不能未经提示沿用其他连接或账号。

1. **显式入口**：连接卡主按钮与更多菜单均传递连接 ID。普通桌宠 / 托盘打开聊天仍恢复当前会话，保存、编辑、测试连接仍不改变选模。
2. **会话归属**：选定模型后创建当前桌宠套组的新会话；可复用当前套组、目标连接 / 模型一致且无消息、无草稿、无附件、无编辑和无进行中操作的安全空会话。保留旧会话的历史和模型引用，不把其上下文自动发送给新账号。
3. **多模型规则**：目标连接恰有一个已保存且启用模型时直接选定；多个时复用模型选择表面，仅展示目标连接的启用模型，由用户选定后再提交会话变化。意图处理 / 选模期间暂停旧 composer 向原连接提交；取消时退出该意图、恢复原会话操作，不新建会话、不改选模。连接表单 `configuration.modelId` 是测试模型，不自动成为聊天默认；全局 `defaultChatModel` / `lastUsedModel` 不覆盖本次显式连接目标。
4. **选择持久化**：会话只保存 `{ configurationId, modelId }`，沿用既有 `ConversationStore` / SQLite 契约；成功应用显式选择后，按聊天内选模规则更新 `lastUsedModel`，不改固定新会话默认或标题优化模型。创建 / 写入选择失败时明确提示，未确认目标应用前不允许发往旧连接。
5. **输入与忙碌保护**：旧窗口有未发送文字、附件或消息编辑时，暂停该入口、聚焦原聊天并给出可恢复提示，保留输入，用户处理后可重试；本任务不扩成会话级草稿存储建设。有生成、发送前检查、历史写入或附件保存时同样拒绝切换，不取消当前轮次、不在忙碌结束后偷偷执行旧点击。
6. **失效与 readiness**：聊天侧刷新设置后再校验目标。连接删除、模型禁用 / 移除、无启用模型或配置存储不可用时，显式失败 / 要求管理模型，不从其他连接补齐。缺 Key 沿用 readiness 修复流程；未测试或最近测试失败仍可尝试聊天，不新增验证门禁。
7. **跨窗口与竞态**：冷启动 URL、已有窗口定向事件、浏览器 fallback 都保留同一意图；已有窗口尚在 bootstrap、历史晚到、配置刷新和 demo 转真实实例不得丢目标或覆盖已应用的选择。每次意图有稳定身份与已应用 / 需选模 / 忙碌 / 不可用结果，同一意图不重复执行；新一次点击可重试。选模提交前重验配置与忙碌 / 输入条件，不同连接快速点击时丢弃旧意图的迟到回调。待初始化意图与因忙碌被拒绝的意图区分处理。

## 已完成的分步交付

1. 定义非敏感连接聊天意图与结果，接入面板、窗口 URL / 事件和 bootstrap controller；沿用单例 `pet-chat` 与现有桌宠舞台 handoff，不复用语义不同的历史 `focusTarget`。
2. 在聊天域集中消费意图，完成目标校验、选模、会话创建 / 安全复用、输入保护和持久化；明确初始化与事件去重时机，不通过修改全局默认模型来绕过窗口传递。
3. 更新原有“无参数只打开聊天”的面板断言；扩展窗口、bootstrap、选模与 responder 快照回归。用真实双窗口和本地两个连接验证发送目标。
4. 回填产品 / 架构 / 设计，记录本任务对 ZP-2026-0091 入口语义的修订和验收；历史任务保留原结论，由新任务承接变化。

## 验收标准

| 场景 | 必须证明 |
| --- | --- |
| 旧会话 A → 点击连接 B | B 的空会话 / 选模入口可见；下一条 responder 快照使用 B 的 model、baseURL、credentialRef；A 的历史和选择保持 |
| A / B 同名模型、同服务不同账号 | 按 configuration ID 区分，不能只匹配模型名或 provider ID |
| 单模型 / 多模型 / 全禁用 | 自动选择唯一模型 / 限于 B 显式选择 / 可恢复不可用；取消不创建会话 |
| 新窗口 / 已有窗口 / bootstrap 未完成 / hydration 晚到 | 同一意图得到同一目标，事件不丢、历史不覆盖，新建会话不被全局默认抢占 |
| 草稿 / 附件 / 消息编辑 / streaming / preflight / 保存中 | 输入和当前轮次不丢失、不被自动转交或取消；拒绝结果可见且允许重新点击 |
| 删除 B 或禁用目标模型的竞态、存储失败 | 重验并明确错误；不得悄悄发往 A，未写成功不冒充已应用 |
| 重复意图 / 重复点击 / 关闭重开 | 不制造重复空会话；已应用 selection 可持久化恢复 |
| 普通打开、保存 / 测试备用连接、固定默认、自动标题 | 保持既有分离契约；未验证 / 最近失败不额外禁聊，缺 Key 走 readiness |

- [x] 自动测试覆盖 [面板](../../../src/console/ai-settings-panel.test.ts)、[窗口](../../../src/shell/pet-chat-window.test.ts)、[bootstrap](../../../src/chat/pet-chat-bootstrap.test.ts)、[选模](../../../src/chat/pet-chat-model-selection.test.ts) 和 URL / 事件桥接；断言实际 responder 收到的连接快照，不只断言按钮文案或窗口出现。
- [x] WebView 隔离桌面实例用两条本地 loopback 连接，分别验证新窗口与已有窗口的点击 → 选模 → 真实发送链路；保持合成凭据，观察所到 endpoint / 模型，脱敏记录结果。已接入 [ZP-2026-0093](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) harness 的独立 `connection-entry` 动作。
- [x] 按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 检查 `1100x760`、`820x620`、`560x420` 的选模、忙碌 / 错误反馈和键盘焦点；记录入口、DPR、溢出指标与观察，普通截图不提交 Git，DComp 不作默认门禁。
- [x] `npm test`、`npm run build`、`npm run docs:check` 通过。

## 边界、风险与回填

不恢复全局互斥连接激活，不让测试模型替代会话选择，不增加明文凭据的 URL / 跨窗口传递，不建设通用会话草稿存储，不修改快捷输入定位历史消息语义。预计复用既有会话模型字段，无需数据库 migration。

首要风险是意图未处理却让用户继续向旧账号发送，以及会话切换时丢草稿；两者必须以实际请求和输入保留断言验收。回滚可撤回连接意图接线与新入口行为，已建会话继续由现有 schema 读取，不清理用户历史。

收尾同步 [AI 聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md)、[聊天事件 / 持久化架构](../../architecture/ai/ai-chat-runtime-events.done.md)、[控制台设计](../../design/control-console-ui-design.md) 与 [聊天窗口设计](../../design/chat-window-ui-design.md)，明确普通打开、显式从连接开始和保存 / 测试的不同语义。

## 收尾记录（2026-10-10）

### 实现与回归

- 面板主动作与更多菜单均读取卡片 `configurationId`。shell 的 URL / 定向事件 / fallback 使用相同 `intentId`，只传身份，不传 Key、credential 内容或配置快照；已有窗口收到后回执确认，投递失败显示可恢复提示。连续冷启动点击共享创建中的原生窗口，协调状态在 created / error / 有界超时释放，后续投递不等待旧 handoff，旧点击迟到失败不再触发 fallback。view 先监听再 bootstrap，并在异步初始化结束前读取最新缓冲目标，消费后清空缓冲。
- 聊天 controller 在历史 hydration 后刷新目标，唯一启用模型直接应用，多模型限定于目标连接；模型确认前重验输入、忙碌和配置。会话选择严格保存 `{ configurationId, modelId }`，安全复用仅限当前套组 / 连接 / 模型一致的当前空会话。旧历史不迁移，固定默认 / 标题模型不变；成功才应用选择并更新最近使用。
- 草稿、附件读取 / 保存、编辑、streaming、preflight、历史写入立即返回 busy，不排队；失效和存储失败明确阻断。取消、重试、demo 转真实、存储恢复 remount 都同步意图终态，旧 generation / revision 的回调不能覆盖新实例。持久化回滚校验 canonical active 与 store 所属实例，保护新实例已应用的选择。
- [连接入口回归](../../../src/chat/pet-chat-connection-entry.test.ts) 覆盖实际 responder 的 model / baseURL / credentialRef、同名跨账号、取消与空会话复用、套组边界、失效重验、busy 条件、写失败回滚、快速意图与迟到实例、缺 Key 和最近测试失败。窗口、面板、[view](../../../src/bootstrap/chat-view.test.ts)、[bootstrap](../../../src/chat/pet-chat-bootstrap.test.ts) 补充传递、早期事件缓冲、初始化晚到、终态恢复和 demo 本地重试 / 取消回归。

### 隔离 WebView 真实发送

可复现命令：`npm run ops:ai-release-e2e -- --action connection-entry`。沿用既有发行 harness，使用 `com.qzq.zpet.e2e`、临时 HOME / AppLocalData 和两条仅绑定 `127.0.0.1` 的 guarded fixture，不访问真实 provider 或用户凭据。

2026-10-10 16:55 +08 的最终未提交工作区运行，App **25/25**、编排 **10/10** 通过。报告记录的 HEAD `f45c13e131ce5043d43ec4fcb195e0dda365e5f7` 是执行前基线，实际构建包含本任务工作区改动。本机原始报告在 `local/e2e/ai-release-e2e/2026-10-10T08-55-14-992Z/report.{json,md}`（忽略目录，非长期 artifact）；本文保留可复现命令和脱敏结论。

| 链路 | 观察结果 |
| --- | --- |
| 新窗口：固定默认 B → 点击卡片 A | A 唯一模型创建空会话，实际 composer/native streaming 发往 A endpoint；默认 B 不覆盖意图 |
| 已有窗口：固定默认 A → 点击卡片 B | 保持 A 直到确认，选择器仅有 B 两个启用模型；选择同名 `loopback-primary` 后进入 B 空会话并真实发送 |
| 请求与账号 | A / B 不同 loopback port，各 `POST /v1/chat/completions -> 200 × 1`；同模型名，独立合成 token 校验，无缺失或错误账号凭据 |
| 历史与持久化 | A 的 user / assistant 正文、角色和选择保持；B user / reply 写入 SQLite；canonical 最近使用 B，固定默认仍 A |
| 关闭与普通重开 | 恢复 B 会话、历史和选择，不新增会话；已有启动默认空会话、A、B 共 3 条，符合仅安全复用当前匹配空会话的规则 |
| 清理与脱敏 | token 不出现在 stdout、报告或隔离 credentials 文件之外；临时 HOME、fixture 和桌面进程均清理 |

本次只覆盖 `connection-entry` 动作；完整 ZP-2026-0093 发行矩阵、真实 provider、Windows / Linux、安装器和 DComp 不属于本任务默认验收。

### UI 验证

2026-10-10，Ego Lite，DPR **2**，入口 `http://127.0.0.1:1422/?view=console-smoke&scenario=ai-list`。连接列表使用真实 smoke surface；聊天新增表面通过相同页面动态导入生产 `mountPetChatApp`，注入隔离内存 A/B 配置与 ConversationStore，避免改动用户设置。原生 shell 链路由上述 WebView harness 单独验证。沿用共享菜单和 history notice，无新 CSS 或素材。

| CSS viewport | 状态与布局观察 | 横向溢出 |
| --- | --- | --- |
| `1100x760` | 连接行、目标选模、busy / error 提示与动作完整；长连接名和 Model ID 不遮挡控件 | body / document / console main `0px`；model item / notice `0px` |
| `820x620` | 紧凑导航和行内操作可用；选模菜单保持限定候选，提示动作换行 | 同上 `0px` |
| `560x420` | 侧栏折叠；长模型文本换行；反馈主动滚入消息区，重试 / 返回按钮完整可见，composer 保留输入且无覆盖 | 同上 `0px` |

选模时搜索框获得键盘焦点、composer readonly，Escape 取消后模型按钮获得焦点并解除 readonly；busy 保留原输入和 composer 焦点，error 禁止发送。`560x420` 最终动作 bottom `280.5px`，消息区 bottom `288.62px`，composer top `296.62px`，按钮可见且不叠压输入区。截图在 `/tmp/zp-0114-*.png`，仅本机临时证据，不提交 Git。

### 门禁与长期事实

- `npm test`：326 个文件通过，4095 passed / 1 skipped；连接入口专项 32 条、bootstrap 25 条、view 5 条、窗口 16 条均通过。
- `npm run build`：Pi runtime 构建、TypeScript 和 Vite 通过；最终隔离 Tauri debug 构建的同一 beforeBuildCommand 亦通过。
- `npm run docs:index`、`npm run docs:check` 与 `git diff --check`：通过。

产品、配置架构、聊天持久化架构、两份 UI 设计和 material 导航已回填；ZP-2026-0091 的原实现结论保留，本任务明确承接其入口语义修订。无需 schema migration、新 Tauri 权限或正式发布操作。
