# 2026-11-02 代码结构与项目健康审阅

> 性质：审阅报告与治理建议；未实施产品代码修复，未调整任务状态或架构决策。
> 分支：`dev`；提交：`98f952814ed020bd4b97aee3ab997aca7a9d4a6f`。
> 对照：[2026-10-24 审查](./architecture-health-audit-2026-10-24.md)，提交 `22d7959542db72c341ff4b991cec6cc3f475980a`。
> 方法：主审 + 前端、原生、持久化三路并行审阅；调用链核对、受控异步复现、原生函数探针、AST 依赖图与工程门禁。
> 脱敏证据：[机器可读摘要](../evidence/architecture-health-audit-2026-11-02.json)。

## 核心判断

目录分层和基础设施仍有清晰边界：preferences repository/CAS、runtime scheduler/orchestrator、ConversationStore、native 权限与 Pi 执行层均有实际实现和测试。生产 TS 值依赖图没有出现新增循环，不能仅因单包规模扩大而启动全面重构。

不健康的部分集中在**跨异步操作的身份、版本和终态仍由多个调用方分别维护**。底层已有保护，上层仍可用错：整库候选可不绑定 revision，补偿可猜提交版本，聊天 UI 可先置忙碌却没有对应的可取消操作，图片工具可把合法失败当成传输失败。

确认 **7 项缺陷：1 项 P1、6 项 P2**，均有受控复现。P1 表示应优先修复的数据覆盖风险；P2 表示具特定触发条件的功能或一致性错误，不等于安全漏洞。S3 是上次 R2 的已知遗留；其他项不统一声称是最近引入。

这不是对上次 20 项问题的完整销项复查。[ZP-2026-0151](../../tasks/done/ZP-2026-0151-audit-confirmed-code-defects.md) 只承接其中七项。原备份 R4 正向提交现已绑定 `base.revision`；本次 S2 是补偿回执的另一个时序窗口，不代表原修复完全无效。

## 确认缺陷

| ID | 级别 | 问题及后果 | 定位 |
| --- | --- | --- | --- |
| S1 | P1 | 内联图片迁移用旧整库候选匹配新 revision，覆盖另一窗口已保存的修改 | [bootstrap:637](../../../src/state/pet-preferences-bootstrap.ts#L637) |
| S2 | P2 | 备份补偿把当前 revision 当作本次提交回执，可能撤销别人的后续修改 | [backup-service:259–260](../../../src/backup/backup-service.ts#L259) |
| S3 | P2 | reload 合并吞掉更高 revision 通知，多窗口保留不同配置直到再次刷新 | [repository-service:156–178](../../../src/state/pet-preferences-repository-service.ts#L156) |
| C1 | P2 | 消息落盘期间切宠，旧 continuation 仍启动回复，锁住新会话发送入口 | [pet-chat-app:3416–3432](../../../src/chat/pet-chat-app.ts#L3416) |
| C2 | P2 | 历史查询缺少套组 generation 校验，迟到的旧会话重新进入当前侧栏 | [pet-chat-app:1328–1335](../../../src/chat/pet-chat-app.ts#L1328) |
| N1 | P2 | 看图失败却要求图片载荷，拒绝授权/路径错误终止整轮聊天 | [pi_transport:1521–1523](../../../src-tauri/src/commands/ai/pi_transport.rs#L1521) |
| N2 | P2 | 转码后保留源图片 MIME，发给模型的字节与声明格式不符 | [images:120–126](../../../src-tauri/src/commands/assistant/images.rs#L120) |

### S1：内联图片迁移覆盖已提交状态

`convergeInlineImages` 在 [580 行](../../../src/state/pet-preferences-bootstrap.ts#L580) 取得整库 preferences，随后等待图片安装，最后调用 `replacePreferences(migration.preferences, { operationId })`，没有传候选对应的 `expectedRevision`。若其他窗口的修改在等待期间已同步到该 service，提交会用较新的 revision，CAS 成功却写回旧候选。

复现使用当前 bootstrap、真实 operations/service、fake repository engine 和内存 asset driver：初始 rev1 包含 inline PNG；在 `writeAssetFile` 等待期间，第二个 service 保存 `themePreference=dark` 到 rev2；迁移继续后 bootstrap 返回 ready，最终 canonical 为 `light`、rev3。主题只是最小证据，整库候选也包含套组数据。

范围：只影响 canonical 仍含 data URL、旧数据恢复后等待迁移等路径；正常已迁移的数据不经过此分支，不是每次启动都会丢设置。

建议：开始时通过 `readSnapshot()` 同时捕获 preferences/revision，并将 revision 传到整库提交；若支持并发继续迁移，应按原字段内容验证后局部重算。现有测试未覆盖安装图片等待期间的外部提交。

### S2：补偿版本与真实提交回执脱离

备份正向 CAS 已使用 `base.revision`，但提交返回后 [260 行](../../../src/backup/backup-service.ts#L260) 用 `getRevision()` 记 committedRevision，此时 service 可能已收到另一个窗口更晚的提交。[274–280 行](../../../src/backup/backup-service.ts#L274) 的补偿因此会对别人的 revision 成功写回旧 before-image。

真实 backup → operations → service → fake engine 复现，只延迟原 commit 回执返回：导入真实回执 rev1；返回前另一 service 保存 dark 到 rev2，当前 service 已同步；随后 credentials.finish 失败。最终补偿成功到 rev3、主题变回 light，并提示“更改已撤回”。

此问题需要并发写与导入后续失败组合，条件比 S1 严格。建议使用已有 `outcome.committedRevision`，补偿只接受真实回执；`unchanged` 单独处理。现有测试把并发写插在 credentials.finish 中，晚于错误版本捕获，漏掉落盘与回执到达之间的窗口。

### S3：在途刷新丢失目标版本

reloadInternal 遇到在途请求只返回原 Promise；revision 事件不记录最高目标版本，完成后也不追平。load 已读到 rev1 尚未返回时又收到 rev2 事件，最终只发布 rev1。

受控 repository 输出：`canonicalRevision=2, publishedRevision=1, loadCalls=1`。主宠、控制台、聊天可保留旧套组/参数，直到下一事件或 focus/visible reload；不声称永久失同步。

这是 [2026-10-24 报告 R2](./architecture-health-audit-2026-10-24.md) 的遗留问题，不在 0151 七项修复范围。建议记录最高目标 revision，当前读取完成后继续追平；测试用可挂起 load，覆盖读后/返回前的多次通知。

### C1：消息提交缺少统一可取消生命周期

发送 A 会话消息、appendUserMessage 尚未完成时切到桌宠 B。切换移除了内存中的 A；reply controller 尚未登记 active run，取消不到待提交操作。落盘返回只检查 disposed，继续 startReplyForSession(A)。

[startReplyForSession:3003](../../../src/chat/pet-chat-app.ts#L3003) 先置 `thinkingSessionId=A`，随后 [queueAiReply:513–515](../../../src/chat/pet-chat-reply-controller.ts#L513) 因找不到 A 直接返回，无人清理忙碌状态。

Vite SSR + JSDOM、真实 mount/store 与延迟 Promise 复现：`sendDisabled=true, stopPresent=false, responderCalls=0`，A 用户消息已保存。新会话没有回复可停止，却无法正常发送；重开或切换其他会话才可能恢复。

建议提交开始即登记 suite/session/generation，所有 await 后校验有效性，切宠统一失效准备和回复阶段，busy 从已接受操作派生。现有测试覆盖已开始 streaming 的回复，没有覆盖用户消息落盘阶段。

### C2：迟到历史破坏套组隔离

loadSessionSummaries 捕获开始时的 suiteId，mergeMissingSuiteSessionsFromStore 合并时却只检查 disposed。A→B→C 连续切换，让 B 查询在 C 完成后返回，旧结果无条件插入当前 sessions，展示时也未再次按 suite 过滤。

受控复现：C 侧栏从 `[new-C, C]` 变为 `[new-C, new-B, C, B]`，旧会话可点击查看。普通新消息发送仍有 ensureCurrentSuiteSession 防线，未证明 B 历史会被当作 C 的模型上下文发送。

建议查询/合并绑定 suite generation，展示投影保留套组约束。现有顺序切换测试没有控制 listSessions 的倒序返回。

### N1：看图业务失败被升级为整轮通信失败

view_image 授权拒绝、文件不存在、格式不支持时返回合法 `{ok:false,code:...}`，无像素是正常结果。但 reply_tool 对 `(None,true)` 只放行 analyze_image，把 view_image 一律拒绝为 provider-unavailable。

链路：[streaming/pi.rs:118–125](../../../src-tauri/src/commands/ai/streaming/pi.rs#L118) 回复失败结果 → pi_transport:1521–1523 拒绝 → [reply:372–373](../../../src-tauri/src/commands/ai/streaming/pi.rs#L372) 转 Native error → [forward_stream:77–79](../../../src-tauri/src/commands/ai/streaming/pi.rs#L77) 取消 worker。模型拿不到错误来修正路径。

探针提取当前 valid_tool_result/reply_tool 原函数正文，只把 stdin 换成内存管道。permission-denied、not-found、unsupported-image-format 三类全部 `envelope_valid=true`；view_image 全部 `Err(provider-unavailable)`，analyze_image 对照全部 `Ok`。这是原函数隔离复现，不是真实 provider E2E。

建议明确“成功+图片”与“失败+无图片”的类型分支，补宿主负例经过 worker 回传并继续对话的测试。

### N2：源格式与交付格式共用一个字段

[encode:58–69](../../../src-tauri/src/commands/assistant/images.rs#L58) 按 alpha 选择 PNG/JPEG。超长边或超交付体积的输入会转码，但 mime_type 在转码前由源格式决定，之后直接进入 ImagePayload。

直接 include 当前 images.rs 的 Rust harness，输入 4096×32 RGB PNG，输出 `declared_mime=image/png, actual_magic=[ff,d8,ff], actual_format=Jpeg`。不透明 WebP 转 JPEG、带 alpha 的 WebP 转 PNG 同样存在字段错配。严格核验媒体类型的服务可能拒绝；未实测各服务商宽容程度。

建议编码结果同时携带 bytes/mime/dimensions，源图元数据单独保存。现有 downscale 测试只检查尺寸，未核对编码字节和 MIME。

## 结构健康度

### 依赖图没有出现环扩张

相同 AST 脚本分别读两份固定 Git 对象：排除测试、声明、fixture/fake/test-helper 和 e2e-*；处理 import/re-export/字面量动态 import，排除显式 type-only 边，只解析本地 TS/index.ts。

| 指标 | 10 月 24 日提交 | 11 月 2 日提交 |
| --- | ---: | ---: |
| 纳入 TS 模块 | 395 | 414 |
| 本地值依赖边 | 1,241 | 1,286 |
| 多节点值依赖强连通分量 | 0 | 0 |
| runtime/state/asset-store/suite 到上层目录的值依赖边 | 6 | 6 |

采用本次脚本统一重测；旧报告边数为 1,240，有一条计数差异，不混用扫描结果。含类型引用时仍有 22 模块的 preferences/suite/asset 类型团、8 模块的 AI 配置类型团，两个提交规模一致，不是新增运行时循环。扫描不证明事件关系、外部包、非字面量加载无环。

两次审查间 208 次提交，前端、原生源码和 ops 三个区域共 355 文件变化、49,649 行新增、6,707 行删除；包含测试，是变更量而非质量评分。

### 需要收敛的是所有权和接口

1. **事务版本应成为强制契约。** S1/S2/S3 说明 CAS、operationId、单调发布不能替调用方维护候选/版本/回执关系。整库替换应必须传原 snapshot revision，补偿只能拿 commit receipt，刷新负责追平水位，无需更换存储引擎。
2. **聊天组合根仍拥有领域生命周期。** pet-chat-app.ts 为 3,801 行、静态依赖约 60 个模块；关键不在长度，而在它拥有 sessions、套组过滤、历史合并、historyMutation、thinkingSessionId，reply controller 另有 activeRuns，persistence controller 另有队列。C1/C2 证明取消范围分裂。应先统一操作身份、generation、取消和 busy 投影，再决定拆文件。
3. **跨层结果应使用完整类型。** Value + Option<ImagePayload>、分开维护的 bytes/MIME 都能构造自相矛盾的合法参数。用明确成功/失败、源图/交付图类型消除错误组合，并检查最终发送载荷。
4. **测试存在性不等于语义保护。** [runtime 边界测试](../../../src/runtime/pet-runtime-import-boundary.test.ts#L6) 只检查三个文件不含特定字符串；[preview:142–144](../../../src/runtime/action-preview-session.ts#L142) 仍间接接收 authoring 对象，再以 `{...compiled,...group}` 覆盖 DTO。这是既存债务，本轮未复现新动作故障，不计入七项缺陷。

另一个测试空洞：[rejects_oversized_pixel_dimensions](../../../src-tauri/src/commands/assistant/images.rs#L258) 只断言常量，未测试注释声称的“解码前拒绝”。当前实现先完整解码再检查项目像素预算。未做峰值内存/崩溃复现，不声称无限分配或已证实 DoS。

## 工程检查与局限

| 检查 | 结果 | 边界 |
| --- | --- | --- |
| npm test | 402 文件、5,638 tests passed，1 skipped | 现有全量；不覆盖本轮所有受控交错 |
| npm run build | 通过，含 Pi、tsc、Vite | console chunk 570.24 kB；既有 >500 kB 警告不单独当性能故障 |
| npm run docs:check | 通过 | 锚点/链接合规不能证明行为正确 |
| cargo test --locked --manifest-path src-tauri/Cargo.toml | 634 单元 + 5 集成通过，11 ignored | 当前 macOS 本机；有 unused/private-interface 警告 |
| npm audit --json | 未得到有效结果 | bulk 请求失败，fallback quick endpoint HTTP 400；不能据此判断锁文件损坏或依赖安全 |

Windows CI 为手工入口是已有运维选择，不自动列为缺陷。本轮没有重跑 Windows/DComp 实机、桌面多窗口 E2E、真实更新安装/发布、真实用户恢复、付费模型或长期性能量测，未完成 Cargo 漏洞审计。

对权限、路径和取消做了代码抽查，没有同等置信的新权限绕过证据，不等于完整安全审计。未访问真实用户聊天正文、凭据或个人 AppLocalData。

JS 探针由 stdin/内存编译执行；关键输入、时序、输出保留在本文及机器摘要。Rust 探针与门禁日志仅为本次临时本机产物，不承诺永久保存，修复时应把反例转为仓库回归测试。

## 建议处理顺序

1. 封闭 S1/S2 的覆盖风险并约束整库替换/补偿接口，同时修 S3 版本追平。
2. 统一聊天提交准备、持久化等待、回复与切宠失效，针对 C1/C2 加确定性反例。
3. 修 N1/N2 图片结果契约，补成功/失败、转码矩阵和实际图片预算负例。
4. 随后按真实功能修改自然收敛 DTO、类型归属和门禁，不做只为缩短文件的全仓搬迁。

本轮只新增审阅报告与证据索引，未新建实施任务，未提交推送，未将审阅视为修复验收。

## 后续开发承接

审阅后，用户要求将已确认问题转为开发任务。七项缺陷及直接相关契约收敛由 [ZP-2026-0163：架构审阅缺陷修复与异步契约收敛](../../tasks/ready/ZP-2026-0163-async-state-and-image-contract-hardening.md) 承接，已明确实施切片、确定性反例和完成条件。当前仅完成规划，修复进度以任务所在目录及交接摘要为准；本文保留审阅时的输入、结果和覆盖限制。
