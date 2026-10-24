ID: ZP-2026-0151
Kind: bug
Priority: P1
Title: 架构审查七项确定代码缺陷修复
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-24
Scope: ai-settings-persistence, preferences-mutations, quick-input-context, import-recovery, backup-cas, updater-download
Source: 用户要求从 2026-10-24 架构审查优先七项中提取无需产品取舍的代码错误，交由 Agent 修复
Depends-On: -
Related: docs/material/reports/architecture-health-audit-2026-10-24.md, docs/tasks/done/ZP-2026-0109-architecture-health-convergence-roadmap.md, docs/tasks/done/ZP-2026-0139-ai-settings-external-write-acceptance.md, docs/tasks/done/ZP-2026-0148-headless-zpet-importer.md, docs/tasks/verifying/ZP-2026-0112-desktop-release-and-update-strategy.md

# 架构审查七项确定代码缺陷修复

## 当前交接摘要

2026-10-24：已完成问题筛选、证据交叉复核和修复验收定义，尚未修改产品代码。本任务可直接开工，由后续 Agent 实施；开工时移动到 `doing/` 并更新任务看板。

审查中“最需要先处理的七项”**全部属于违反现有契约的代码错误**：有确定的时序或输入会导致配置丢失、修改对象错位、聊天身份串用、已提交素材被删除、并发修改被覆盖或锁等待无法结束。修复不需要决定新功能、产品交互或新的权限策略。

本任务只承接 A1、R1、A2、N2、N3、R4、N1 的错误修复与回归，不承接整轮架构重构。A2 只封闭每轮身份上下文的传递，不重新决定切宠后的取消 / 续跑策略；R4 沿用备份并发冲突失败的现有行为。

证据入口：

- [完整审查报告](../../material/reports/architecture-health-audit-2026-10-24.md)：根因、跨模块调用链、反证及各问题的历史归属。
- [脱敏复现摘要](../../material/evidence/architecture-health-audit-2026-10-24.json)：固定提交、验证范围和受控复现结果。
- 审查固定提交为 `22d7959542db72c341ff4b991cec6cc3f475980a`；建任务时已提交 HEAD 为 `fbb9ece4`。后续实现先核对当前代码和并行改动，报告中的行号只作定位线索。审查期间的 `/tmp` harness 不是长期依赖，回归必须进入仓库。

## 交付范围与完成条件

| 审查 ID | 确定错误 | 修复后的不变量 |
| --- | --- | --- |
| A1 | 旧保存完成覆盖新内存，排队快照抹掉外部合并结果 | 保存确认不能撤销后续编辑，队列合并不能静默丢连接 |
| R1 | 固定的目标套组在 CAS 重算时变成当前 active 套组 | 所有重试始终修改原目标，不能误写另一套组 |
| A2 | 快捷输入过早释放快照，延迟创建 responder 时改用新身份 | session、turn、responder 及发送给 native 的身份始终属于同一提交 |
| N2 | canonical 不可读被当作无引用，恢复前误删素材 | 未知引用状态不授权删除，last-good 恢复仍有可用素材 |
| N3 | 同批后项失败回滚删除前项已提交素材 | 每项回滚只撤销本项拥有且未提交、未被有效引用的资产 |
| R4 | 旧备份候选绑定较新的 revision，CAS 接受覆盖 | 候选、原始快照和 expectedRevision 同源，冲突不覆盖外部修改 |
| N1 | 镜像回退持锁等待会再次取同锁的下载 / 失败处理 | 成功和失败回退都能结束，manager 仍可响应其他命令 |

七项分别通过下文的定向回归及统一门禁，才算本任务完成。不能用原全量测试通过或源码包含特定字符串代替反例回归。

## 修复单元与验收

### 1. A1：AI 设置保存队列覆盖新状态

入口：[ai-settings-persistence.ts](../../../src/ai/ai-settings-persistence.ts)，`persistBestEffort` 的快照捕获、`diskBaseline` 推进和 `acceptState`；现有测试为同目录 `ai-settings-persistence.test.ts`。

确定根因：入队时捕获整块 state，执行时却使用已被前项推进的 baseline；前项完成后又将其旧结果整块回灌到最新内存。仅同一窗口的有序保存队列即可触发，不能以“跨窗口写入尚非原子”解释。

修复要求：

- 每次排队修改保留生成时的基线 / 版本或等价变更信息；合并结果不能把缺失于旧快照的新增连接解释为用户删除。
- 保存完成只能确认对应编辑版本；后续本地编辑必须保留，并正确重放 / 合并到后续持久化。
- 保持现有设置格式、凭据引用和失败处理契约；无需在此引入新的全局单写入服务。

验收：

- [ ] 外部磁盘新增连接 B，本窗口连续保存连接 A、修改标题模型；队列结束后内存和磁盘均保留 A、B 及新模型选择。
- [ ] 用 deferred save 挂住保存 A，在本地新增 B 后放行 A；旧保存完成不会令 B 从内存消失；再执行 setter 并排空队列，磁盘仍保留 B。
- [ ] 覆盖明确删除与保存失败 / 重试，防止为保留新增而把真实删除恢复回来，或把失败误记为已保存。

关联：[ZP-2026-0139](../done/ZP-2026-0139-ai-settings-external-write-acceptance.md)。这是后续修复任务，不重开已完成任务。

### 2. R1：套组操作在冲突重算后写错对象

入口：[pet-preferences-service-operations.ts](../../../src/state/pet-preferences-service-operations.ts) 的 `activeSuitePlan` 和具名套组操作；[action-editor-panel.ts](../../../src/console/action-editor-panel.ts) 中直接提交的动作编辑 / 新建 / 删除 plan。回归入口为 `pet-preferences-service-operations.test.ts`、repository service 及动作编辑相关测试。

确定根因：`targetSuiteId` 虽已捕获，重算却只检查其是否存在，然后按最新的 `activeSuiteId` 更新。原生只校验目标字段格式，不会自动替前端限定修改对象。

修复要求：

- 套组局部修改显式以发起时捕获的 suite ID 定位，不在重试时重新选择 active 套组。
- 按真正提交时的 active 套组生成顶层投影；修改非 active 的 A 不能把 A 的外观 / 图库等投影到 B。
- 核对 `activeSuitePlan` 全部调用者和旁路 plan，记录覆盖矩阵，避免只修复 rename。目标已被删除时沿用显式冲突，不能退回当前套组。

验收：

- [ ] 两个 service / canonical fixture：本窗口在 A 发起编辑，外部先提交切换到 B 且 A 仍在，触发真实 CAS conflict → reload → recompute；结果只修改 A，B 和 active 身份保持正确。
- [ ] 通过参数化或分域测试覆盖改名、人设 / 头像、外观、图库、动作编辑 / 新建 / 删除 / 重置等实际调用路径；断言 canonical 数据和顶层投影，不只检查回执的 `targetSuiteId`。
- [ ] 原目标删除、重试失败时不修改 B；无需冲突的正常修改保持原行为。

### 3. A2：快捷输入的回合身份快照过早释放

入口：[quick-input-view.ts](../../../src/bootstrap/quick-input-view.ts) 的 `pendingResponderSnapshots`、submit finally 和默认 responder factory；关联 `companion-turn-coordinator.ts`、`pet-chat-reply-controller.ts` 的准备持久化及异步工厂。现有测试为 `quick-input-view.test.ts` 及 coordinator / reply controller 测试。

确定根因：submit 返回时 responder 尚未消费快照，finally 先将其删除；持久化 / dynamic import 等待后 FIFO 为空，工厂回退到新的 `currentIdentity`。会话持久化仍属于 A，但 responder / native 请求身份变成 B。

修复要求：

- 每轮提交绑定不可变上下文，至少贯穿 suite、persona、角色知识、preferences snapshot 和 installed asset registry；通过 turn / submission 身份传递，不依赖共享 FIFO 的消费时机。
- 上下文缺失必须显式失败或按既有取消契约结束，不能回退 ambient 当前身份；失败、取消和卸载后清理对应上下文，不能被下一轮消费。
- 保留既有切宠失效与取消边界，不新增切宠后继续后台运行的产品能力，不修改 assistant 权限或跨窗口停止授权。

验收：

- [ ] 使用真实 quick view → coordinator → reply / persistence 路径，在 assistant 占位保存完成前及 responder 模块加载完成前分别插入 A → B 切换。
- [ ] 断言旧回合按现有取消规则结束，或在取消生效前使用的所有身份字段均来自 A；绝不在 A 的 session / turn 中构造 B 的 responder 或发送 B 的 native suite ID。
- [ ] 覆盖提交失败后重试、取消后再提交 B、连续回合和卸载，证明无快照串领或泄漏。只 mock 模型 / 原生端口，不需要付费模型或真实文件工具。

既有契约：[ZP-2026-0076](../done/ZP-2026-0076-quick-companion-input-mvp.md) 的“切宠取消或中断，不能由新桌宠误领结果”；不在本任务重新选择取消 / 续跑策略。

### 4. N2：恢复期引用未知导致素材误删

入口：[preferences/store.rs](../../../src-tauri/src/commands/preferences/store.rs) 的成功回执 / 素材引用检查；[preferences/imports.rs](../../../src-tauri/src/commands/preferences/imports.rs) 的 reconcile 分类；[pet-preferences-bootstrap.ts](../../../src/state/pet-preferences-bootstrap.ts) 的启动 reconcile 与资产删除路径。

确定根因：canonical 读取错误 / 损坏被压成 `false`，journal 被分类为 `StaleWithAssets`。bootstrap 尚未确认 repository ready 就执行删除，即使 last-good 仍引用这些素材。

修复要求：

- 区分“确认未引用 / 未提交”与“无法判断”，以 Result / 三态等形式保留错误语义；未知不得进入可删除分类。
- canonical 处于需恢复、读取失败或不支持格式时，清理链路保留现场；恢复完成后再基于可读的有效状态判断。
- 保持确认未提交且无引用的正常 stale 清理能力，不把问题简化为永久关闭所有回收。

验收：

- [ ] 真实 store + import journal fixture：先提交导入，再提交一次使 last-good 含该素材引用，保留 `assets-installed` journal，损坏 canonical；load 报需恢复，reconcile 和启动清理均不删除对应 index / bytes。
- [ ] 恢复 last-good 后，原套组 user asset 引用仍能解析且文件存在；覆盖 canonical I/O 错误、不支持 schema，以及 canonical 缺失但仍有恢复材料的未知状态。
- [ ] 已确认无引用、未提交的正常 stale 资产仍能被清理；已提交 / 被有效 canonical 引用的资产始终保留。
- [ ] 同时覆盖 native 分类与 frontend bootstrap 的实际删除分支，不能只测一个新 helper。

### 5. N3：离线批量导入的后项回滚破坏前项成功结果

入口：[import-zpet.mjs](../../../ops/import-zpet.mjs) 的批次预分类、`preRun` IDs / receipts、逐项提交及 rollback；回归入口为 [import-zpet.test.mjs](../../../ops/import-zpet.test.mjs)。

确定触发：隔离 app-data 中执行 `--apply a.zpet a.zpet`，第一项成功；第二项使用相同 content / operation ID 却生成不同 suite，提交拒绝；rollback 只按整批开始前的资产集合判断新资产，误删第一项已经提交的文件与索引项。

修复要求：

- 按 content / operation identity 识别同批重复，沿用既有幂等约定；每次成功后更新已提交资产归属。
- 回滚范围限定到本项确实安装、尚未提交且未被有效 canonical 引用的资产；清理判定未知时保留并报告。
- 后项失败不撤销前项成功，也不删除批次开始前的素材；回执需反映最终一致性，不能只留下前项曾经验证通过的结论。

验收：

- [ ] 使用实际 `runImportZpet`、真实归档 / manifest / repository / index，隔离 fixture 覆盖同一路径重复和相同内容不同路径；不依赖真实用户 app-data。
- [ ] 覆盖第一项成功后第二项失败，以及共享 asset / package identity 的失败回滚；前项套组和素材保持可用。
- [ ] 每个场景最后重新读取 canonical、asset index 和磁盘 bytes，检查所有有效 user asset 引用能解析且内容存在；正常单项失败仍能清理本项孤儿。
- [ ] 单独重跑幂等与原有安全检查继续通过，不用关掉 rollback 绕过数据损坏。

关联：[ZP-2026-0148](../done/ZP-2026-0148-headless-zpet-importer.md)，本任务是同批幂等 / 事务归属的后续缺陷修复。

### 6. R4：备份候选与 CAS revision 脱离

入口：[backup-service.ts](../../../src/backup/backup-service.ts) 的 reload、`nextPreferences` 构造、AI 保存和整库提交；[pet-preferences-service-operations.ts](../../../src/state/pet-preferences-service-operations.ts) 的 `replacePreferences`；`BackupPreferencesPort` 及 repository 提交边界。

确定根因：备份读取旧状态构造候选后仍有多次 await，提交才从 service 取得较新 revision。其他窗口的提交若已同步进 service，CAS 会接受旧候选并覆盖刚保存的修改。

修复要求：

- 候选基于同一次读取返回的 snapshot + revision；将该 `expectedRevision` 显式传到底层 CAS，不能在后续调用时再取当前 revision，也不能 `reload()` 后分别读取可继续变化的 revision。
- 沿用 [应用备份架构](../../architecture/state/app-backup.done.md) 的并发冲突失败行为，不自动覆盖、不新增恢复合并策略。
- 补偿 before-image 与候选所基于的快照对齐；补偿仍绑定本次实际提交 revision，外部随后修改时保留其修改和必要资产，报告部分恢复。

验收：

- [ ] 在备份获取 snapshot / revision 后、AI 保存或 journal await 中，另一个写入方提交设置，并将新 revision 发布到当前 service；恢复返回 conflict，外部修改完整保留。
- [ ] 该测试必须经过实际 backup service → operations → repository CAS，不能仅 mock `replacePreferences` 返回 conflict；同时覆盖尚未收到外部通知的普通 CAS 冲突。
- [ ] 备份开始后、最终 reload 前发生的外部修改，在随后 finalize 失败且触发补偿时仍保留；提交后再发生外部修改，补偿不覆盖它。
- [ ] 正常恢复、无修改、失败撤回与资产 / 凭据清理回归通过；不扩大到 lore 信任 / 审阅产品流程。

### 7. N1：更新镜像回退重入同一异步锁

入口：[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的镜像 fallback 分支、`download_stream` chunk 进度更新和 `fail_download`。

确定根因：切换进度时持有 manager 的 `MutexGuard`，未离开作用域便 await 下载；首个 chunk 或失败处理再次等待同一非重入锁，导致下载及其他 manager 命令不能完成。

修复要求：

- 状态修改置于短锁作用域，进入下载 / 失败处理前释放 guard；检查该路径上其他同锁重入点。
- 保留单次切源、镜像版本 / 签名匹配、原请求回收和错误可重试契约。

验收：

- [ ] 受控下载 fixture 驱动真实 manager / 下载实现：主源失败 → 匹配镜像成功，首个 chunk、后续进度和下载完成均在有界时间内返回。
- [ ] 主源失败 → 镜像请求失败 / 中途失败，也在有界时间内完成错误状态；snapshot / check 等 manager 读写仍可返回，后续重试可执行。
- [ ] 回归不是另写一个等价 mutex 小例子，也不是断言源码含 `drop`；测试应能让修复前的生产路径稳定失败。

关联：[ZP-2026-0112](../verifying/ZP-2026-0112-desktop-release-and-update-strategy.md)。N1 是该任务的局部验收阻断；此项通过不代表真实发行 / 双平台安装验收完成，不自动将 0112 移入 `done/`。

## 实施与统一验收

建议先处理会破坏已保存数据 / 素材的 A1、R1、N2、N3、R4，再完成 A2、N1；可以并行。R1 与 R4 共用 operations / repository 提交边界，应由同一执行者协调或顺序整合，防止各自修复覆盖对方契约。每个单元在本任务记录实际改动、测试名、命令与结果，不要求另建七份子任务。

- [ ] 开工先复核当前实现，建立可重复失败的定向反例；若已有其他提交修复，则记录提交与复测证据，不能直接沿用审查结论。
- [ ] 将七项回归写入所属测试集，以 deferred、独立 writer、受控错误和下载 fixture 控制交错，不靠任意 sleep 碰概率。
- [ ] 执行受影响的 Vitest / Rust 定向测试；Rust store / journal / updater 改动执行 `cargo test --manifest-path src-tauri/Cargo.toml --lib`，Node importer 的测试由 Vitest 执行：`npx vitest run ops/import-zpet.test.mjs`。
- [ ] 最终执行 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`，分别记录结果；不能把审查基线的通过记录写成修复后的通过。
- [ ] 有实际 UI 表面改动时遵守仓库 UI workflow；本任务不要求为了代码修复额外改版，默认仅 WebView，不以 DComp 实机验收作门禁。
- [ ] 同步被修复契约的长期文档与具体实现入口；更新本任务的交接摘要、剩余项与证据，再按实际状态移动并运行 `npm run docs:index`。

## 非目标与操作边界

- 其余 P2、架构目录重排、Chat Runtime / updater 全面重写、跨窗口停止权限、备份 lore 信任与审阅交互，均不属于本任务。
- 不修改凭据策略、Tauri capability、正式更新 endpoint / 签名密钥、历史数据 schema 或执行真实用户数据迁移；若修复确需扩展这些范围，应在任务 / PR 明确原因及风险，按仓库约定交维护者审阅。
- 故障与恢复测试使用临时目录和合成数据；不对日常 AppLocalData 执行损坏、删除、备份恢复或离线导入实验。不需要真实模型请求、正式发布或安装更新包。
- 修复提交必须保留有效引用与已提交资产；不能以扩大删除、关闭 CAS、吞错误或永久停用清理作为通过方式。

## 证据与回执

2026-10-24 建任务：筛选结论为上述七项全部纳入，任务定义已交叉复核；本次仅建立任务文档及索引，`npm run docs:check`、本地链接检查和 `git diff --check` 通过，尚无修复或修复后测试结果。后续 Agent 在此追加七项验收记录，并清楚区分单测 / 集成 fixture / 桌面实机的证据范围。
