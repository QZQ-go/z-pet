ID: ZP-2026-0163
Kind: bug
Priority: P1
Title: 架构审阅缺陷修复与异步契约收敛
Owner: qzq
Created: 2026-11-02
Updated: 2026-11-02
Scope: preferences-transactions, backup-compensation, chat-operation-lifecycle, pi-image-results
Source: 用户要求为 2026-11-02 架构审阅发现的问题建立开发任务文档
Depends-On: -
Related: ZP-2026-0151, ZP-2026-0155, ZP-2026-0159, ZP-2026-0130, ZP-2026-0158, ZP-2026-0109, docs/material/reports/architecture-health-audit-2026-11-02.md

# 架构审阅缺陷修复与异步契约收敛

## 当前交接摘要

2026-11-02：根据用户要求完成开发规划，进入 `ready/`。范围是审阅确认的 **S1、S2、S3、C1、C2、N1、N2 七项缺陷**及直接相关的接口约束、生命周期归属和反例回归。目标、实现边界和验收已明确，无待裁决的产品前置。**本轮只建立任务，产品代码尚未修复。** 实际编码时移动本文件到 `doing/`，保留同一任务 ID。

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

- [ ] **S1 原反例**：真实 bootstrap → operations → service → repository engine，含 inline PNG；挂起安装，另一个 service 提交 dark，分别让 revision 事件已送达和尚未送达，然后放行；外部修改保留，旧迁移不提交成功，读回 canonical 验证。
- [ ] 同路径用套组字段修改/删除至少覆盖一种非主题变更；正常迁移及重新打开读回、无内联图片不写入、安装失败和再次 bootstrap 重试通过，素材和 journal 没有错误回收。
- [ ] **S2 原反例**：真实 backup → operations → service → engine，挂起已落盘 commit 的返回；第二 writer 提交并同步更高 revision，再让凭据 finalize 失败；外部修改保留、必要素材存在，报告部分恢复，不误报全部撤回。
- [ ] S2 覆盖外部事件尚未送达但 canonical 已推进、无并发正常回滚、unchanged、重复 operationId/已提交回执恢复；不仅 mock replacePreferences 返回 conflict。
- [ ] **S3 原反例**：load 捕获 rev1 后挂起，发送 rev2 通知再放行；无需新事件或 focus 即发布至少 rev2；连续/重复/乱序通知仍单调。
- [ ] S3 覆盖 load 拒绝、非 ready、不前进、unmount 后迟到完成；失败可恢复，无未处理 rejection、无无界循环，避免用任意 sleep 碰概率。
- [ ] 清点所有整库 replacePreferences 调用者，生产入口无隐式版本兜底；旧的 0151/0155 并发与幂等回归继续通过。

## B. 聊天操作身份与套组生命周期（C1/C2）

入口：[pet-chat-app](../../../src/chat/pet-chat-app.ts)、[reply controller](../../../src/chat/pet-chat-reply-controller.ts)、[persistence controller](../../../src/chat/pet-chat-persistence-controller.ts)、[session state](../../../src/chat/pet-chat-session-state.ts)。回归使用 `pet-chat-app.test.ts`、`pet-chat-persistence-boundary.test.ts`、`pet-chat-reply-controller.test.ts`。事实源：[聊天框架](../../architecture/ai/companion-chat-framework.done.md)、[持久化边界](../../architecture/ai/chat-persistence-boundary.done.md)、[代码组织](../../architecture/codebase-organization.done.md)。

### 实施要求

1. 在提交准备开始时建立不可变操作身份，至少包含 suiteId、sessionId、generation；持久化等待和回复登记必须处于同一失效边界。复用/收敛现有 controller，只抽取能独立命名和测试的职责，不并行保留第二套会话事实源。
2. 切宠、切会话、窗口卸载使对应准备操作失效；每个异步边界后检查，旧 continuation 不得清空新会话草稿、设置其错误/忙碌状态或启动回复。已经成功保存的 A 消息仍属于 A，不能为了清理 UI 撤销已提交消息，也不能被 B 领走。
3. 回复控制器拒绝/无法接受操作时，UI 不得保留无对应 run 的 thinking 状态；忙碌清理必须按操作身份执行，旧操作 finally 不能释放新操作的锁。
4. 历史查询、分页和合并绑定同一 suite generation；A→B→A 也不能只靠 suiteId 相等判定旧请求有效。当前列表投影保留套组约束，沿用现有无主 legacy 会话可见性策略，不顺便删除或重新归属历史。
5. 保留草稿、未保存提示、线性 historyRevision、并发写冲突和现有切换取消语义；不新增后台续跑策略或改模型路由。快捷入口只做受影响回归，不重写其任务所有权。

### 确定性验收

- [ ] **C1 原反例**：挂起 A 用户消息 append，切到 B 后释放；A 消息正确落盘，A 不启动过期回复，B 可以继续发送，且没有孤立 thinking/stop 状态。
- [ ] 在旧 append 等待期间向 B 输入草稿，再让旧 append 成功或失败；B 草稿和新操作状态完整保留，错误不串到 B。
- [ ] 覆盖切会话、套组 A→B→A、dispose/重新 mount、原操作失败后重试；保留已开始 streaming 的停止/切宠回归。
- [ ] **C2 原反例**：按 A→B→C 切换，强制 B listSessions 在 C 后返回；C 侧栏不出现 B；对分页第二页、失败响应、A→B→A 同 ID 不同 generation 重复验证。
- [ ] 当前套组与无主历史可见性、当前草稿和未保存消息保持原契约；模型上下文仍只包含正确会话，不把侧栏修复扩展成数据迁移。
- [ ] 进行隔离 WebView 聊天烟测，确认发送、停止、切宠、重开与草稿可用；竞态由可控 Promise 的自动回归承担，不要求人工凭速度触发。若改 UI，执行 [UI 工作流](../../../.agents/skills/z-pet-ui-workflow/SKILL.md) 对应检查。

## C. 图片工具结果与编码契约（N1/N2）

入口：[images.rs](../../../src-tauri/src/commands/assistant/images.rs)、[pi_transport.rs](../../../src-tauri/src/commands/ai/pi_transport.rs)、[streaming/pi.rs](../../../src-tauri/src/commands/ai/streaming/pi.rs)、[Pi worker](../../../ops/pi/worker.mjs)。集成入口：[assistant_integration.rs](../../../src-tauri/src/commands/ai/streaming/pi/assistant_integration.rs)、[transport tests](../../../src-tauri/src/commands/ai/pi_transport/tests.rs)。事实源：[Pi 执行层](../../architecture/ai/pi-execution-layer.done.md)、[助理工作空间](../../architecture/ai/companion-assistant-workspace.done.md)。

### 实施要求

1. 明确区分成功看图携带有效像素、业务失败不携带像素、委托分析只返回文本；优先用类型约束不合法组合，Rust/worker 两侧验证保持一致。不以放宽所有校验方式修复 N1。
2. permission-denied、not-found、unsupported-image-format 等可恢复业务结果回传模型，不能冒充 provider-unavailable；真实用户取消仍终止当前任务，不变成模型可以继续重试的普通错误。
3. 成功却缺图、非图工具附带图片、analysis 错带图片、无效 MIME/base64、超过既有 frame 预算仍拒绝。若 wire schema 确需变化，同步协议版本、构建 manifest 和双侧测试；不因内部类型调整无故升级协议。
4. deliver/encode 返回真实交付格式及 bytes/尺寸；ImagePayload 的 MIME 来自交付结果。源文件 MIME/hash/大小与实际交付字段归属明确，避免只改一处 MIME 却让元数据含义相互矛盾。保留尺寸、交付字节和 base64/frame 预算，以及字节直通行为。
5. 与 N2 同时替换“超大图片拒绝”的常量伪测试：设置项目级解码尺寸/分配预算，在可获得头信息时尽早拒绝超限输入，并用小型合成 fixture 实际验证。不能以申请巨量内存或制造崩溃作为验收方式；本项是有证据的保护/测试收口，不宣称已证实 DoS。

### 确定性验收

- [ ] **N1 原反例**：三类失败码经真实 reply_tool/worker 路径回传，无图载荷被接受，模型端 fixture 收到失败并继续回复，最终成功结束；不能只复制函数正文做修复验收。
- [ ] 授权拒绝与用户 Stop 分别测试：前者回传业务失败，后者终止 worker/任务且不续跑；协议错误依然按既有终态处理。
- [ ] 成功 view_image、失败 view_image、文本 analyze_image、普通工具的合法/非法载荷矩阵通过；不把图片 bytes/base64 写进普通诊断或历史元数据。
- [ ] **N2 原反例**：4096×32 RGB PNG 经当前生产 read_image/payload 转码后，对输出实际解码/识别，断言 MIME 与编码一致，不只检查尺寸。
- [ ] 覆盖 PNG/JPEG/WebP、alpha/不透明、无需转码直通、超长边转码和交付体积重编码；来源元数据与交付元数据各自准确，view_image/analyze_image 两条路线一致。
- [ ] 构造小型有效头/编码 fixture 验证超像素预算拒绝和解码分配限制，不再用常量断言冒充拒绝行为。
- [ ] 重建 Pi 随包资源后，以 loopback provider 跑 Rust→worker→fixture 的看图成功/失败/转码契约；不依赖付费 provider 或真实用户文件证明正确性。

## D. 联合验收与交付门禁

### 反例与证据要求

- [ ] 每项确认缺陷先形成仓库内可重复失败的回归；用 deferred、barrier、独立 writer 或失败注入明确时序，不用任意延时碰概率。先验证能命中修复前行为，再验证修复通过；可用隔离旧代码快照证明敏感性，不回退他人工作树。
- [ ] 测试尽量贯穿实际业务 service/adapter/engine，只替换文件系统、进程、网络等外部边界；不能只新增返回预期值的 mock 或源码字符串检查。
- [ ] 逐项记录测试名/路径、修复提交、观察输出、覆盖限制；不把上轮审阅的全量通过或临时探针当作修复证据。

### 工程与实机

- [ ] 串行运行 `npm test`、`npm run build`、`npm run docs:check` 和 `git diff --check`；build 包含 Pi 资源、类型检查和 Vite。
- [ ] 运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml`；对本任务新增/修改的 loopback ignored 集成测试显式运行并记录，不能把 ignored 算通过。不要无差别开启真实模型验收。
- [ ] 在指定隔离宿主完成 WebView 发送/切宠/重开及图片工具烟测，按私有宿主路由选择机器，使用 `dev:pet:agent` 或对应隔离验收入口。默认跳过 DComp。Windows 若未验证，明确列为平台覆盖限制，不以 macOS 结果代替。
- [ ] 合并前逐项复核七项不变量与相关旧回归；权限、日志脱敏、目标套组隔离、备份冲突及素材保全没有倒退。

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
