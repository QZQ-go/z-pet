ID: ZP-2026-0163
Kind: bug
Priority: P1
Title: 架构审阅缺陷修复与异步契约收敛
Owner: qzq
Created: 2026-11-02
Updated: 2026-11-04
Scope: preferences-transactions, backup-compensation, chat-operation-lifecycle, pi-image-results
Source: 用户要求为 2026-11-02 架构审阅发现的问题建立开发任务文档
Depends-On: -
Related: ZP-2026-0151, ZP-2026-0155, ZP-2026-0159, ZP-2026-0130, ZP-2026-0158, ZP-2026-0109, docs/material/reports/architecture-health-audit-2026-11-02.md

# 架构审阅缺陷修复与异步契约收敛

## 当前交接摘要

2026-11-04：A/B/C 实现、修复前敏感性证明、N1 loopback、N2 转码路由验证及macOS 验收主机隔离 WebView chat/images smoke 已完成；chat smoke 真实执行 A→B→A、发送、Stop、失败和重开，长期架构文档已回填。前端/Rust/文档门禁和七项不变量复核通过，实现提交 `e56e129d1b93561feb48950deddb945592423aab` 已落在 `codex/zp-2026-0163`；本次归档提交将任务移入 `done/`。当前机器是 MacBook Pro；按桌面 E2E 主机规约，不在此机启动真实窗口。浏览器布局只在 1100×760、820×620、560×420 做过只读截图检查，macOS 验收主机 WebView smoke 独立验证了实际窗口布局。

审阅固定提交为 `98f952814ed020bd4b97aee3ab997aca7a9d4a6f`；规划时 HEAD 为 `565a9459ff8bab45b659256e2393054a53018fb7`，其间仅新增审阅归档提交，七项关联产品文件没有变化。开工仍须核对实时分支、工作树和相关调用者，不直接依赖旧行号。

证据入口：[完整报告](../../material/reports/architecture-health-audit-2026-11-02.md)、[脱敏复现摘要](../../material/evidence/architecture-health-audit-2026-11-02.json)。临时探针不能作为修复验收的长期依赖；应将可失败的反例纳入仓库测试。

S3 是 10 月 24 日审阅 R2 的遗留问题，不是近期回归。已完成的 [ZP-2026-0151](../done/ZP-2026-0151-audit-confirmed-code-defects.md) 不重开：原备份 R4 正向提交已绑定候选 revision，本任务 S2 修复其补偿阶段另一个时序窗口。不要把旧任务整体标为失败，也不要据此宣称旧报告其余问题已全部解决。

## 目标与完成范围

| 审阅 ID | 优先级 | 缺陷 | 修复后必须满足的不变量 |
| --- | --- | --- | --- |
| S1 | P1 | 内联图片迁移提交旧整库覆盖并发编辑 | 候选与原 revision 同源；过期候选不能覆盖任何已提交修改 |
| S2 | P2 | 备份以共享 service 当前 revision 猜本次回执 | 补偿只撤销本事务的实际提交；外部后续修改和其引用素材必须保留 |
| S3 | P2 | reload 在途时丢失更高 revision 通知 | 已收到的目标版本可追平，发布单调，失败与卸载可终止 |
| C1 | P2 | 用户消息落盘中切宠，旧回调锁住新会话 | 从提交准备开始统一绑定操作身份；失效操作不启动回复、不修改新会话草稿或忙碌状态 |
| C2 | P2 | 旧套组历史查询迟到后污染当前会话列表 | 查询结果仅作用于发起时且仍有效的套组 generation |
| N1 | P2 | 看图工具正常失败被当成 provider 错误 | 业务失败能以无图片结果回传；真正取消与协议错误仍正确终止 |
| N2 | P2 | 图片转码后 MIME 与字节不一致 | 每份交付图片的 MIME、bytes、尺寸来自同一次实际编码结果 |

本任务的“架构收敛”是修复根因的一部分：强制候选/版本/回执配对、统一聊天操作身份与取消、收紧图片结果类型。不能只增加数个临时条件后继续保留同类易错入口；也不要求为缩短文件而建立通用框架。

## 依赖与协作

| 关联工作 | 处理方式 |
| --- | --- |
| ZP-2026-0151，已完成 | 保留其备份正向 CAS、目标套组固定、operationId 和资产保全回归；本任务增加未覆盖时序 |
| ZP-2026-0155，已完成 | 复用真实 committedRevision 与 operationId 幂等回执；类型收口不得破坏提交结果未知后的重试恢复 |
| ZP-2026-0159，已完成 | 复用图片读取和视觉委托实现；修 N1/N2，并补失败/转码测试，不重做图片产品功能 |
| ZP-2026-0130，ready | 会涉及 preferences/备份；本任务事务接口先稳定，再迁移其新增调用者；不等待长期记忆功能实现 |
| ZP-2026-0158，doing | 可能同时改 Pi、assistant、图片附件；开工先核对差异，协调共享文件，不能回退其新增工具 |

执行优先级为 **A 数据一致性 → B 聊天生命周期 → C 图片结果契约 → D 联合验收**。A/B/C 可由不同执行者并行，A 内部共享 repository/service/backup 类型由同一负责人整合；B 两项共用 pet-chat-app，避免分头覆盖；C 两项共用 transport/worker 契约，按同一结果类型协调。全量测试与构建集中串行运行，遵守本地 worker 预算。

## A. 数据一致性与事务契约（S1/S2/S3）

### 当前入口

- [preferences bootstrap](../../../src/state/pet-preferences-bootstrap.ts)：convergeInlineImages 的快照读取、素材安装与整库写回。
- [operations](../../../src/state/pet-preferences-service-operations.ts)：replacePreferences、结构化 mutation adapter。
- [repository service](../../../src/state/pet-preferences-repository-service.ts)：readSnapshot、submit、committedRevision、reloadInternal、revision event、unmount。
- [backup service](../../../src/backup/backup-service.ts)：正向提交、凭据 finalize、补偿和资产清理。
- 回归入口：`pet-preferences-bootstrap.test.ts`、`pet-preferences-repository-service.test.ts`、`pet-preferences-service-operations.test.ts`、`backup-service.test.ts`。
- 事实源：[preferences 架构](../../architecture/state/preferences-state.done.md)、[备份架构](../../architecture/state/app-backup.done.md)。

### 实施要求

1. 整库替换必须显式提供生成候选时的 revision，或接受不可拆分的候选/版本对象；不得以提交时 getRevision 默认补齐。清点生产调用者和 adapter，将本地类型/API 调整在同一切片内完成，不要求持久化 schema 变更。局部 mutation 继续按固定目标重算，不强行改成整库拒绝模式。
2. S1 在迁移开始时原子捕获 snapshot/revision；安装期间发生外部写入，旧候选明确冲突且不覆盖。保留当前失败后重试和内容定址安装语义，校验 imports journal/operationId 与有效资产引用，不为解决覆盖而直接删除已安装素材。已有一次性迁移路径的安全修复不等于新增旧客户端兼容层，遵守 [ADR 0009](../../KB/decisions/0009-no-legacy-data-compatibility.md)。
3. S2 只从本次 `committed` outcome 取得真实 committedRevision；补偿的 before-image 属于该提交基线。`unchanged` 不产生本事务 preferences 写入，不得据此猜版本或撤销外部状态。正向提交失败、提交成功但 finalize 失败、补偿冲突分别保留真实结果。
4. 只有证据证明本事务资产可安全清理才删除；补偿因外部修改冲突时保留相关资产和 journal，沿用部分恢复提示，不能显示完整撤回。AI 设置/凭据各自补偿只处理本事务拥有的修改。
5. S3 维护最高已观察 revision，同一时间至多一次 load，合并并发 reload 但不能丢目标；完成一轮后决定是否追平。追平设置轮次或时间预算；load 失败、返回非 ready、持续不前进时保留最后有效快照和待追平水位，允许后续合法触发恢复，不制造无界重试或 busy loop。显式 reload 的 Promise 语义要清楚：在正常存储下覆盖该轮已接收的目标，不以静默旧快照冒充完成。
6. 保持单调发布、operationId 幂等、固定 targetSuiteId、重复提交回执和 last-good/资产保全边界；取消/卸载后旧异步回调不得发布或启动下一轮追平。

### 确定性验收

- [x] **S1 原反例**：真实 bootstrap → operations → service → repository engine，含 inline PNG；挂起安装，另一个 service 提交 dark，分别让 revision 事件已送达和尚未送达，然后放行；外部修改保留，旧迁移不提交成功，读回 canonical 验证。
- [x] 同路径覆盖套组名称并发修改；`bootstrap inline-image migration revision binding` 同时验证主题/套组字段在 revision 事件已送达和未送达时都不被旧迁移覆盖。`retries a failed install on the next bootstrap, reopens the committed assets, and skips an empty migration` 验证部分安装回滚后索引/素材清空、下次 bootstrap 重试成功、重新打开读回且无待迁移图片时不再写入。
- [x] **S2 原反例**：真实 backup → operations → service → engine，挂起已落盘 commit 的返回；第二 writer 提交并同步更高 revision，再让凭据 finalize 失败；外部修改保留、必要素材存在，报告部分恢复，不误报全部撤回。
- [x] S2 覆盖外部事件尚未送达但 canonical 已推进（`fails closed when the canonical revision advanced without a delivered event`）、无并发正常回滚且恢复未知 import 回执（`recovers an unknown import receipt and compensates normally without a concurrent writer`）、`unchanged`、重复 operationId/已提交回执恢复，以及 revision event 延迟时 pinned 候选只计算一次仍能按原 receipt 恢复（`retries an unknown pinned commit before its revision event is published`）；使用真实 repository engine，不只 mock `replacePreferences` 返回 conflict。
- [x] **S3 原反例**：load 捕获 rev1 后挂起，发送 rev2 通知再放行；无需新事件或 focus 即发布至少 rev2；连续/重复/乱序通知仍单调。
- [x] S3 覆盖 load 拒绝、非 ready、不前进、unmount 后迟到完成；失败可恢复，无未处理 rejection、无无界循环。
- [x] 清点所有整库 replacePreferences 调用者，生产入口无隐式版本兜底；旧的 0151/0155 并发与幂等回归继续通过。

## B. 聊天操作身份与套组生命周期（C1/C2）

入口：[pet-chat-app](../../../src/chat/pet-chat-app.ts)、[reply controller](../../../src/chat/pet-chat-reply-controller.ts)、[persistence controller](../../../src/chat/pet-chat-persistence-controller.ts)、[session state](../../../src/chat/pet-chat-session-state.ts)。回归使用 `pet-chat-app.test.ts`、`pet-chat-persistence-boundary.test.ts`、`pet-chat-reply-controller.test.ts`。事实源：[聊天框架](../../architecture/ai/companion-chat-framework.done.md)、[持久化边界](../../architecture/ai/chat-persistence-boundary.done.md)、[代码组织](../../architecture/codebase-organization.done.md)。

### 实施要求

1. 在提交准备开始时建立不可变操作身份，至少包含 suiteId、sessionId、generation；持久化等待和回复登记必须处于同一失效边界。复用/收敛现有 controller，只抽取能独立命名和测试的职责，不并行保留第二套会话事实源。
2. 切宠、切会话、窗口卸载使对应准备操作失效；每个异步边界后检查，旧 continuation 不得清空新会话草稿、设置其错误/忙碌状态或启动回复。已经成功保存的 A 消息仍属于 A，不能为了清理 UI 撤销已提交消息，也不能被 B 领走。
3. 回复控制器拒绝/无法接受操作时，UI 不得保留无对应 run 的 thinking 状态；忙碌清理必须按操作身份执行，旧操作 finally 不能释放新操作的锁。
4. 历史查询、分页和合并绑定同一 suite generation；A→B→A 也不能只靠 suiteId 相等判定旧请求有效。当前列表投影保留套组约束，沿用现有无主 legacy 会话可见性策略，不顺便删除或重新归属历史。
5. 保留草稿、未保存提示、线性 historyRevision、并发写冲突和现有切换取消语义；不新增后台续跑策略或改模型路由。快捷入口只做受影响回归，不重写其任务所有权。

### 确定性验收

- [x] **C1 原反例**：挂起 A 用户消息 append，切到 B 后释放；A 消息正确落盘，A 不启动过期回复，B 可以继续发送，且没有孤立 thinking/stop 状态。
- [x] 在旧 append 等待期间向 B 输入草稿，再让旧 append 成功或失败；B 草稿和新操作状态完整保留，错误不串到 B。
- [x] 覆盖提交准备阶段延迟 refresh 后切换 suite、append 等待、编辑保存、fork、切会话、套组 A→B→A、dispose/重新 mount、原操作失败后重试；忙碌锁按 owner 释放，保留已开始 streaming 的停止/切宠回归。
- [x] **C2 原反例**：按 A→B→C 切换，强制 B listSessions 在 C 后返回；C 侧栏不出现 B；对分页第二页、失败响应、A→B→A 同 ID 不同 generation 重复验证。用例位于 `pet-chat-persistence-boundary.test.ts`（第二页 deferred 返回及跨套组失败）和 `pet-chat-session-search.test.ts`。
- [x] 当前套组与无主历史可见性、当前草稿和未保存消息保持原契约；模型上下文仍只包含正确会话，不把侧栏修复扩展成数据迁移。
- [x] 进行隔离 WebView 聊天烟测，确认发送、停止、切宠、重开与草稿可用；竞态由可控 Promise 的自动回归承担，不要求人工凭速度触发。若改 UI，执行 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 对应检查。macOS 验收主机 `pi-responses-webview` 报告 `local/e2e/pi-responses-webview/1793728069993/report.json` 通过，包含真实 A→B→A suite 切换和跨窗 active session / suite / companion identity 检查。

## C. 图片工具结果与编码契约（N1/N2）

入口：[images.rs](../../../src-tauri/src/commands/assistant/images.rs)、[pi_transport.rs](../../../src-tauri/src/commands/ai/pi_transport.rs)、[streaming/pi.rs](../../../src-tauri/src/commands/ai/streaming/pi.rs)、[Pi worker](../../../ops/pi/worker.mjs)。集成入口：[assistant_integration.rs](../../../src-tauri/src/commands/ai/streaming/pi/assistant_integration.rs)、[transport tests](../../../src-tauri/src/commands/ai/pi_transport/tests.rs)。事实源：[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、[助理工作空间](../../architecture/ai/companion-assistant-workspace.done.md)。

### 实施要求

1. 明确区分成功看图携带有效像素、业务失败不携带像素、委托分析只返回文本；优先用类型约束不合法组合，Rust/worker 两侧验证保持一致。不以放宽所有校验方式修复 N1。
2. permission-denied、not-found、unsupported-image-format 等可恢复业务结果回传模型，不能冒充 provider-unavailable；真实用户取消仍终止当前任务，不变成模型可以继续重试的普通错误。
3. 成功却缺图、非图工具附带图片、analysis 错带图片、无效 MIME/base64、超过既有 frame 预算仍拒绝。若 wire schema 确需变化，同步协议版本、构建 manifest 和双侧测试；不因内部类型调整无故升级协议。
4. deliver/encode 返回真实交付格式及 bytes/尺寸；ImagePayload 的 MIME 来自交付结果。源文件 MIME/hash/大小与实际交付字段归属明确，避免只改一处 MIME 却让元数据含义相互矛盾。保留尺寸、交付字节和 base64/frame 预算，以及字节直通行为。
5. 与 N2 同时替换“超大图片拒绝”的常量伪测试：设置项目级解码尺寸/分配预算，在可获得头信息时尽早拒绝超限输入，并用小型合成 fixture 实际验证。不能以申请巨量内存或制造崩溃作为验收方式；本项是有证据的保护/测试收口，不宣称已证实 DoS。

### 确定性验收

- [x] **N1 原反例**：ignored loopback `view_image_recoverable_failures_continue_through_the_model_loop` 对 `permission-denied`、`not-found`、`unsupported-image-format` 逐项经真实 Pi worker→native RPC→loopback provider 回传无图业务结果，模型续跑并成功结束。
- [x] 授权拒绝与用户 Stop 分别验证：macOS 验收主机图片 WebView smoke 覆盖外部图片授权允许/拒绝以及 Stop 后 native task/provider 子请求取消；worker/Rust 协议矩阵验证 `cancelled` 和无效协议仍为终态。
- [x] 成功 `view_image`、失败 `view_image`、文本 `analyze_image`、普通工具的合法/非法载荷矩阵通过；Rust 与 worker 对 warning 类型、hash 大小写、正值/上限和 source dimensions 的验证一致；测试同时断言普通诊断/历史记录不含图片 bytes/base64。
- [x] **N2 原反例**：4096×32 RGB PNG 经当前生产 read_image/payload 转码后，对输出实际解码/识别，断言 MIME 与编码一致，不只检查尺寸。
- [x] 覆盖 PNG/JPEG/WebP、alpha/不透明、无需转码直通、超长边转码和交付体积重编码；来源元数据与交付元数据分别断言，`view_image` 及 `analyze_image` 转码 loopback 都实际解码 JPEG 2048×16。
- [x] 构造小型有效头/编码 fixture 验证超像素预算拒绝和解码分配限制，不再用常量断言冒充拒绝行为。
- [x] 重建 Pi 随包资源后，以 loopback provider 跑 Rust→worker→fixture 的看图成功/失败/转码契约：`view_image_transcode_reaches_the_model_with_source_metadata_preserved`、`view_image_recoverable_failures_continue_through_the_model_loop`、`analyze_image_delegates_to_the_frozen_vision_route` 均显式执行通过；不依赖付费 provider 或真实用户文件证明正确性。

## D. 联合验收与交付门禁

### 反例与证据要求

- [x] 每项确认缺陷先形成仓库内可重复失败的回归；使用 deferred、barrier、独立 writer 或失败注入明确时序。S1 回归先叠加到隔离旧代码快照：事件已送达分支稳定失败（期望 `dark`，实际被覆盖为 `light`），事件未送达分支通过；修复后的两种事件状态及主题/套组字段路径均通过。
- [x] 测试尽量贯穿实际业务 service/adapter/engine，只替换文件系统、进程、网络等外部边界；不能只新增返回预期值的 mock 或源码字符串检查。
- [x] 逐项记录测试名/路径、修复提交、观察输出、覆盖限制；不把上轮审阅的全量通过或临时探针当作修复证据。实现提交 `e56e129d1b93561feb48950deddb945592423aab`；主要反例位于 `src/state/pet-preferences-bootstrap.test.ts`、`src/state/pet-preferences-repository-service.test.ts`、`src/backup/backup-service.test.ts`、`src/chat/pet-chat-persistence-boundary.test.ts`、`src/chat/pet-chat-session-search.test.ts` 和 Rust/worker image contract suites。最终输出见 2026-11-04 完成回执；Windows、DComp、真实 provider 未覆盖。

### 工程与实机

- [x] 串行运行 `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check`；build 包含 Pi 资源、类型检查和 Vite。
- [x] 运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml`；对本任务新增/修改的 loopback ignored 集成测试显式运行并记录，不能把 ignored 算通过。不要无差别开启真实模型验收。
- [x] 在指定隔离宿主完成 WebView 发送/停止/A→B→A 切宠/重开及图片工具烟测，按私有宿主路由选择机器，使用隔离验收入口。macOS 验收主机 `pi-responses-webview` 报告 `local/e2e/pi-responses-webview/1793728069993/report.json` 与 `pi-images-webview` 报告 `local/e2e/pi-images-webview/1793728125007/report.json` 均为 pass。默认跳过 DComp。Windows 未验证，作为平台覆盖限制记录。
- [x] 最终逐项复核七项不变量与相关旧回归；权限、日志脱敏、目标套组隔离、备份冲突及素材保全没有倒退。依据为各区确定性回归、最终全量 TypeScript/Rust 门禁和macOS 验收主机隔离 WebView 回执。

## 非目标与风险边界

- 不更换存储引擎、前端框架或 Pi SDK，不拆 monorepo，不做按行数驱动的大文件拆分，不改变现有权限或安装/授权产品策略。
- 不做上一轮 20 项问题的完整销项，也不自动扩大到长期记忆、正式发布、Windows runner 恢复或依赖版本升级。在线 npm audit 未取得结果仅是审阅覆盖限制，不作为本任务已确认漏洞。
- runtime preview 的 authoring 对象覆盖 DTO、类型归属等既存债务保留在审阅报告，退出本次七项修复完成条件；后续自然修改或单独任务承接，不在此全仓搬迁。
- 不以修 S1 为由新增旧版本双写、兼容镜像或直接删除迁移入口。本任务默认仅修改代码和合成 fixture；确需对在用数据执行结构升级时，先按 ADR 0009 备份并验证恢复，限定在用套组、同步已安装数据与打包源，再重新打开读回，不批量处理退役数据。ADR 0009 不豁免当前版本的并发数据保全。
- 保留当前文件/备份格式；若实现发现必须新增迁移、放宽 Tauri 权限或改变数据恢复语义，先在任务和 PR 中明确影响，按仓库规则由维护者确认，不能隐藏在缺陷修复里。
- 回滚按 A/B/C 切片进行，不强推、不重写共享历史；源码回退不等于数据回退，不运行破坏性清理来制造“干净状态”。

## 长期文档回填与收尾

实际实现后按职责更新 preferences、备份、聊天框架/持久化、Pi/助理相关架构文档；若聊天组合根职责或图片 wire 契约改变，同步代码组织/协议事实。只更新经验证的事实，不提前把目标写成已实现。

完成全部修复与自动化后进入 `verifying/`，完成规定 smoke/证据复核、长期文档回填后进入 `done/`。状态以文件目录为准；每次移动更新 Updated，执行 `npm run docs:index` 并修正引用。不能为通过文档门禁把未完成验收改写成历史。

### 2026-11-02 规划回执

已固定七项缺陷与三组实施边界，建立反例矩阵、必要接口收敛、交错测试和统一门禁；报告中的未证实资源事故与结构债务不混入七项缺陷计数。独立只读复核补齐 S1 的事件已送达/未送达矩阵、S2 unchanged/幂等回执与补偿边界、S3 有界追平及 ADR 0009 范围。

已执行 `npm run docs:index` 生成导航，`npm run docs:check`、`git diff --check` 通过。当前只修改任务/导航/报告关联，不启动修复、不操作用户数据、不提交推送。文档规划未重跑产品全量测试和构建，上轮审阅结果不作为本任务实现或验收证据。

### 2026-11-03 实施与验证回执

- A：整库替换显式绑定候选 revision；inline-image bootstrap 原子绑定 snapshot/revision；备份补偿仅采用本次 `committedRevision`，`unchanged` 不视作本事务写入，素材清理需 canonical 引用证据；reload 按最高已观察 revision 有界追平并在卸载后丢弃迟到结果。确定性回归位于 `pet-preferences-bootstrap.test.ts`、`pet-preferences-repository-service.test.ts`、`backup-service.test.ts`。
- B：发送准备固定 suite/session/generation，异步边界校验身份，busy 清理按操作 token 归属；搜索、侧栏、分页和延迟合并按 suite generation 隔离。回归位于 `pet-chat-persistence-boundary.test.ts`、`pet-chat-session-search.test.ts`。
- C：Rust/worker 图片结果验证区分成功像素、无像素业务失败、纯文本分析；用户取消和无效协议仍终止。实际交付的 MIME/bytes/尺寸取自编码结果，源文件元数据独立保留；增加 32M 像素与 128 MiB 解码分配限制及小型 fixture。ignored loopback 回归 `view_image_missing_file_returns_a_business_result_and_the_model_continues` 验证真实 Rust→worker→loopback provider 失败续跑；三种失败形状的跨端协议矩阵由 Rust/worker 单测覆盖。
- 自动化：`npm test` 通过（402 个测试文件，5,661 passed、1 skipped）；`npm run build` 通过（含 Pi 随包资源、类型检查和 Vite）；`cargo test --locked --manifest-path src-tauri/Cargo.toml` 通过（639 passed、12 ignored），新增 ignored loopback 用 `--ignored --nocapture` 单独执行通过；定向 Rust 图片测试 9/9 通过。回填后 `npm run docs:index`、`npm run docs:check`、`git diff --check` 均通过。
- 覆盖限制：loopback 新增用例只把真实 `not-found` 结果交回 worker 并验证模型继续完成；`permission-denied`、`unsupported-image-format` 的结果形状在 Rust/worker 协议矩阵单测覆盖，尚未逐一贯穿模型 loopback。修复前对照运行 / 敏感性验证尚未执行。
- 浏览器只读布局检查覆盖 1100×760、820×620、560×420，截图保存在本机 `/tmp/zp-2026-0163-chat-{1100,820,560}.png`；这未覆盖真实 Tauri 窗口、发送、停止、切宠、重开与图片工具端到端交互。
- 待办：指定 macOS 真窗 E2E 固定运行于macOS 验收主机。当前执行机为 MacBook Pro；按桌面 E2E 主机规约不在本机默认创建窗口，故任务保持 `verifying/`，待macOS 验收主机烟测和最终覆盖复核后再进 `done/`。Windows 未验证。

### 2026-11-04 最终验收补充

- C1：延迟 A fork 在切到 B 后完成时不会激活 A 或释放 B 的写入锁；延迟 A 编辑保存不会保留隐藏编辑器或改变 B 的 UI。B 的发送锁会在持久化等待期间立即反映到按钮，并拒绝重复提交。对应回归在 `src/chat/pet-chat-persistence-boundary.test.ts`。
- C1：提交准备阶段挂起 AI settings refresh 后切至 B，旧 A preflight 不阻止 B 的准备与发送；完成 B 后再释放 A refresh，不启动 A 回复。准备锁按 operation token 管理。
- C2：新增真实第二页（offset 100）迟到结果、旧套组 list 失败响应和 A→B→A 同 suiteId 不同 generation 回归；后续有效切换仍可重新加载。对应 `src/chat/pet-chat-persistence-boundary.test.ts` 与 `src/chat/pet-chat-session-search.test.ts`。
- S2：当提交已成功但 revision event 尚未发布时，service 直接以相同 operationId 和精确候选重试，拿回原 receipt 后再 reload；不会重新计算单次候选，也不依赖 event 先推进已发布快照。
- S2：若有限重试内回执持续未知，返回独立 `commit-outcome-unknown`，不把可能已提交的事务误报为 revision conflict 或普通存储失败；回归验证 operationId、候选对象保持不变且 recompute 只执行一次。备份端保留 AI 设置、凭据、素材与待核对 journal，见 `backup-service.test.ts` 的 `preserves matching import data when the preferences receipt stays unknown`。
- Image protocol：Rust 与 worker 的 image result validator 统一接受范围为正且不超过 512 MiB 的数字、小写 SHA-256、精确 `recordWarning` 字符串，以及成对且有效的源尺寸；畸形边界字段均由两端负例拒绝。
- Chat WebView：macOS 验收主机 Apple Silicon / WebView 隔离回执 `local/e2e/pi-responses-webview/1793728069993/report.json`，save、run、reopen 三阶段通过，共 96 项断言；run 执行五个 loopback Responses 请求，真实窗口执行 A→B→A 并比对 SQLite active session、suiteId、companion name 和 DOM conversationId。报告运行结束时工作树为 dirty，源代码来自本任务分支同步；重开场景全部通过。
- Image WebView：macOS 验收主机 Apple Silicon / WebView 隔离回执 `local/e2e/pi-images-webview/1793728125007/report.json`，run / reopen 两阶段共 51 项断言通过，覆盖 `view_image`、`analyze_image`、图片允许/拒绝、附件、用户 Stop 和源图像像素哈希。
- 前端门禁：最终 `npm test` 通过（403 个测试文件，5,678 passed、1 skipped）；`npm run build` 通过（Pi bundle、TypeScript、Vite）。
- Rust 门禁：`cargo test --locked --manifest-path src-tauri/Cargo.toml` 通过（639 个 library tests 和 5 个 lifecycle integration tests passed、14 ignored）；显式运行 `view_image_ -- --ignored --nocapture` 通过 4 项，`analyze_image_delegates_to_the_frozen_vision_route -- --ignored --nocapture` 通过 1 项。`view_image_against_a_real_vision_provider` 因未设置 `ZPET_0159_REAL_PROVIDER_KEY` 按设计自跳过；没有发起真实或付费 provider 请求。
- 覆盖限制：Windows、DComp、真实 provider 未验证；WebView 使用 loopback fixture 和合成图片。macOS 验收主机回执由当前任务源码同步至隔离 E2E worktree 后重新构建；报告内 secret scan 全部通过。
- 完成：实现提交 `e56e129d1b93561feb48950deddb945592423aab`；最终自动门禁与macOS 验收主机 smoke 通过。任务已通过后续归档提交移至 `docs/tasks/done/`。
