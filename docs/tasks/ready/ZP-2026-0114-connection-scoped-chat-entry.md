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

2026-10-10 在 `dev` / `38bcab01` 只读核对，入口未传递连接目标。本轮只整理任务，未改变 UI、会话或运行时代码。任务按“从指定连接创建新会话”的推荐方案定义实施基线；这是待实现的目标，不是现有产品行为或历史上已确认的决定。不依赖 ZP-2026-0113 的探测修复，可独立推进。

## 问题性质与当前入口

[2026-10-09 页面实验](../../material/reports/zpet-live-provider-page-chat-experiment-2026-10-09.md) 从连接卡进入聊天后逐一手动切换模型，因而证明了五家真实聊天可用，却没有证明卡片入口会使用所点击的连接。

这是既有产品语义与入口承诺不一致，不是会话模型持久化失效：[ZP-2026-0091](../done/ZP-2026-0091-ai-settings-first-run-ui-simplification.md) 和 [控制台设计](../../design/control-console-ui-design.md) 明确“开始聊天只打开窗口、不改选模”；本任务修订显式连接入口的语义，不重开该已完成任务。仍保留 [ZP-2026-0035](../done/ZP-2026-0035-ai-connection-session-selection.md) 的“保存 / 编辑 / 测试备用连接不抢占会话选择”规则。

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

## 计划分步交付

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

- [ ] 自动测试覆盖 [面板](../../../src/console/ai-settings-panel.test.ts)、[窗口](../../../src/shell/pet-chat-window.test.ts)、[bootstrap](../../../src/chat/pet-chat-bootstrap.test.ts)、[选模](../../../src/chat/pet-chat-model-selection.test.ts) 和 URL / 事件桥接；断言实际 responder 收到的连接快照，不只断言按钮文案或窗口出现。
- [ ] WebView 隔离桌面实例用两条本地 loopback 连接，分别验证新窗口与已有窗口的点击 → 选模 → 真实发送链路；保持合成凭据，观察所到 endpoint / 模型，脱敏记录结果。可接入 [ZP-2026-0093](../verifying/ZP-2026-0093-ai-model-configuration-release-e2e-gate.md) harness，但不等待原任务整体收尾。
- [ ] 按 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 检查 `1100x760`、`820x620`、`560x420` 的选模、忙碌 / 错误反馈和键盘焦点；记录入口、DPR、溢出指标与观察，普通截图不提交 Git，DComp 不作默认门禁。
- [ ] `npm test`、`npm run build`、`npm run docs:check` 通过。

## 边界、风险与回填

不恢复全局互斥连接激活，不让测试模型替代会话选择，不增加明文凭据的 URL / 跨窗口传递，不建设通用会话草稿存储，不修改快捷输入定位历史消息语义。预计复用既有会话模型字段，无需数据库 migration。

首要风险是意图未处理却让用户继续向旧账号发送，以及会话切换时丢草稿；两者必须以实际请求和输入保留断言验收。回滚可撤回连接意图接线与新入口行为，已建会话继续由现有 schema 读取，不清理用户历史。

收尾同步 [AI 聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md)、[聊天事件 / 持久化架构](../../architecture/ai/ai-chat-runtime-events.done.md)、[控制台设计](../../design/control-console-ui-design.md) 与 [聊天窗口设计](../../design/chat-window-ui-design.md)，明确普通打开、显式从连接开始和保存 / 测试的不同语义。
