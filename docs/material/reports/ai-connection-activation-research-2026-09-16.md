# AI 连接激活与聊天选模调查

> 日期：2026-09-16。
> 性质：调查与改进建议的历史快照。用户随后确认直接实施，已由 [ZP-2026-0035](../../tasks/done/ZP-2026-0035-ai-connection-session-selection.md) 落地；当前行为以产品 / 架构 / 设计文档为准。
> 调查时本地依据：`7462445d496500a0c22cc926a8bc7b130f7e623c` 下列相关源码；用户提供的 AI 设置截图。
> 外部依据：当日官方文档与固定 commit 源码；未运行外部发行安装包，不把开发分支等同于稳定版。

## 结论

建议取消设置页中互斥的连接「使用 / 使用中 / 停止使用」，让多条连接同时成为聊天选模的来源。设置页管理连接、凭据和模型；聊天窗口选择当前会话的连接与模型；测试结果作为独立诊断信息。

「开源 Harness 只有测通，没有启用」并不完全准确。它们仍可能有模型启用、显示隐藏、认证与默认模型等状态。值得借鉴的是这些状态各司其职，不要求先把唯一一条连接激活，才允许在它的模型里聊天。

## 外部事实

### OpenCode

- 官方模型文档的路径是配置 provider 后用 `/models` 选模；默认模型保存为 `provider_id/model_id`，另有最近使用模型等回退规则。[模型文档](https://opencode.ai&#47;docs&#47;models&#47;)。
- provider 文档将认证与 provider 配置分开，也支持模型黑白名单；「已配置 / 已连接」不能直接解释成已对每个模型成功发过聊天请求。[Provider 文档](https://opencode.ai&#47;docs&#47;providers&#47;)。
- 本次核对的 `dev` commit 为 `e03db9bc6908f75c9334d8aa997deeaac81c0298`。设置页列出多条 connected providers，各自可断开；没有 z-pet 式的单个互斥 active connection。[Provider 设置源码](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;components&#47;settings-v2&#47;providers.tsx)。
- 模型池汇总 `providers.connected()` 下的模型，会话持久化 `providerID + modelID` 选择；当前会话的选择优先于默认值。API key 连接路径保存凭据与发布更新事件，不会发送一次模型推理来证明测通。[模型池](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;context&#47;models.tsx#L40)、[会话选择](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;app&#47;src&#47;context&#47;local.tsx#L233)、[连接实现](https://github.com&#47;anomalyco&#47;opencode&#47;blob&#47;e03db9bc6908f75c9334d8aa997deeaac81c0298&#47;packages&#47;core&#47;src&#47;integration.ts#L404)。

### OpenBitFun

- 本次核对的 `main` commit 为 `a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca`。
- `ModelSettingsPage.tsx` 中测试结果由独立的 `testResults` 状态维护；每个模型配置另有 `enabled` 开关，并非多个连接互斥激活。[测试状态](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L412)、[启用操作](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L1997)、[模型开关](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;components&#47;ModelSettingsPage.tsx#L3402)。
- 上一轮固定版本调查还核实了默认模型独立于服务商编辑，按主模型、快速模型等用途选择。这些用途不需要全部照搬进 z-pet。[2026-09-15 调查](./ai-settings-ui-patterns-research-2026-09.md)。
- 聊天从所有符合 enabled / capability 条件的模型配置中生成候选，保留 provider instance 区别；测试成功不是候选条件。选模更新当前 session，普通模式默认还更新后续会话的共享默认，因此不能把它概括为「只影响当前会话」。[候选条件](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;infrastructure&#47;config&#47;services&#47;modelCategory.ts#L100)、[聊天候选](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;flow_chat&#47;components&#47;ModelSelector.tsx#L774)、[选择与持久化](https://github.com&#47;GCWing&#47;OpenBitFun&#47;blob&#47;a9bd2ca31b7d11d6e4a68ef54fbfa85eaf69f8ca&#47;src&#47;web-ui&#47;src&#47;flow_chat&#47;components&#47;ModelSelector.tsx#L1310)。

## z-pet 调整前行为

以下是调查时的代码事实，不是仅凭截图推断；对应入口现已调整。

| 位置 | 当前行为 | 对用户的影响 |
| --- | --- | --- |
| [设置 store](../../../src/ai/ai-settings-store.ts)，`saveConfiguration` | 每次保存都把 `activeConfigurationId` 指向保存的连接 | 新增或维护备用连接，也会改变聊天使用的连接 |
| [聊天路由](../../../src/chat/pet-chat-ai-routing-state.ts)，`getModelSwitchOptions` | 仅返回 active connection 下已启用的模型 ID | 已保存的其他连接不能直接在聊天中选择 |
| [聊天应用](../../../src/chat/pet-chat-app.ts)，`selectModel` | 通过 `saveConfiguration` 写回连接的 `modelId` | 聊天选模同时改变设置页标为「默认模型」的值 |
| [测试并保存流程](../../../src/console/ai-settings-configuration-save-flow.ts)，`testAndSaveConfiguration` | 先保存及写入凭据，再测试；测试失败未恢复之前的 active connection | 失败的新配置可能已经替代原本可用的聊天连接 |
| [就绪判断](../../../src/ai/ai-chat-readiness.ts) | 没有 active connection 时阻断发送 | 即使有完整的已保存连接，「停止使用」也会让聊天进入未配置状态 |
| [连接行](../../../src/console/ai-settings-configuration-card.ts) 与 [页面状态](../../../src/console/ai-settings-state.ts) | 卡片显示凭据保存状态和使用状态；最近测试是页面内一个 diagnostic | 尚无每条连接、每个模型的持久化测试记录，不能简单将「使用中」改名为「已测通」 |
| [会话 contract](../../../src/chat/conversation-store.ts) 与 [UI 会话状态](../../../src/chat/pet-chat-session-state.ts) | 消息 metadata 可记 provider/model；会话没有自己的选模引用 | 当前选模属于全局连接设置，不能按会话记住选择 |

另外，[标题模型解析](../../../src/ai/ai-model-routing.ts) 已通过 `configurationId + modelId` 独立选择连接，不要求它成为 active connection。「停止使用」因此也不等于撤销该连接的所有 AI 用途。

## 建议的产品行为

这些是本次调查的建议，需在进入开发时同步产品、架构和 UI 文档。

1. **连接页负责维护。** 保留现有紧凑行列表，每行展示连接名、凭据短状态、模型数量、最近测试摘要及编辑 / 测试 / 更多。移除「使用」「使用中」「停止使用」以及暗示唯一使用者的强调底。
2. **聊天窗口允许跨连接选模。** 一个可搜索的模型菜单，按用户命名的连接分组；同名模型也能区分账号与服务。选项引用必须是连接 ID 与模型 ID 的组合，不能只传裸模型 ID 或按 provider 合并账号。
3. **选择属于会话。** 已有会话记住自己的模型；切换后从下一次请求生效，发送中的请求固定使用提交时的连接、凭据引用与模型配置。维护备用连接不改变当前会话，也不影响其他会话。
4. **默认与当前分离。** 新会话默认沿用最近一次有效选择；首次只有一个就绪候选时可直接预选。若需要显式默认项，在高级设置中提供一个「新会话默认模型」，默认值为「最近使用」，不要求每张连接卡片再设置一个聊天默认值。连接测试所选模型可留在测试 / 编辑表面。
5. **连接测试是信息，不是激活门禁。** 使用「未测试 / 上次测试通过 / 上次测试失败 / 配置变更，需重测」，保留测试时间和所测模型。配置完整但未测试仍能聊天；超时或限流后允许直接重试。缺少必需凭据、无效地址或模型已移除则给出可修正提示。
6. **测试范围不能扩大。** 某个模型文本请求成功，不代表同连接全部模型、图片、工具调用均可用；获取模型列表成功也不等于聊天测试通过。测试记录按连接、模型、有效配置版本与凭据版本关联，不能持久化 secret。更改地址、协议或凭据后旧结果失效。

删除连接或取消模型可选状态后，引用它的会话保留历史与草稿，提示重新选模；不静默换到另一账号发出请求。无需 Key 的本地服务继续遵守已有 credential policy。

## 落地边界

这是一项设置状态、聊天选模和会话持久化的联动调整，单删按钮无法完成。

- 将保存连接与选择模型分成独立操作；测试成功或失败都不改变会话选择。
- 将运行时入口从全局 `getActiveAiSettings` 改为解析明确的连接 / 模型引用，连同 readiness、vision、responder 和请求提交一并核对。
- 旧 `activeConfigurationId + modelId` 可迁移为初始默认 / 最近选择；旧值为空时保留未选择状态。已有连接、模型、凭据引用和历史均保留；连接编辑导致 ID 变化时需迁移会话及标题模型引用。
- 标题自动命名继续独立使用现有模型引用，不随聊天选模改变。
- [Pi provider 产品化任务](../../tasks/invalid/ZP-2026-0036-pi-provider-credential-productization.md) 已要求连接级凭据与测试 / 聊天事实源一致；本调整沿用这条边界，不扩大 provider 协议实现。

最小验收应覆盖：两条连接直接切换；两账号同名模型不串凭据；保存 / 测试备用连接不改变当前选择；测试失败不抢占可用连接；会话切换与重启恢复选择；未测试仍可发送；被删连接不自动替换；旧配置迁移不丢数据。进入 UI 实现后按仓库工作流验证三档桌面窗口与键盘交互。

## 与现有文档的关系

[聊天产品说明](../../product/AI桌宠聊天产品说明.md)、[AI 配置架构](../../architecture/ai/ai-provider-configuration.done.md) 和 [控制台 UI 规范](../../design/control-console-ui-design.md) 在调查时描述单个 active connection。用户确认实施后，这些长期文档已同步为多连接并存、会话独立选模；本报告保留调整前的证据和决策缘由。上一轮 UI 调查未研究 runtime 选择，本轮补齐这一部分。
