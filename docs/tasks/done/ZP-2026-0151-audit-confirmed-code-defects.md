ID: ZP-2026-0151
Kind: bug
Priority: P1
Title: 架构审查七项确定代码缺陷修复
Owner: qzq
Created: 2026-10-24
Updated: 2026-10-27
Scope: ai-settings-persistence, preferences-mutations, quick-input-context, import-recovery, backup-cas, updater-download
Source: 用户要求从 2026-10-24 架构审查优先七项中提取无需产品取舍的代码错误，交由 Agent 修复
Depends-On: -
Related: docs/material/reports/architecture-health-audit-2026-10-24.md, docs/tasks/done/ZP-2026-0109-architecture-health-convergence-roadmap.md, docs/tasks/done/ZP-2026-0139-ai-settings-external-write-acceptance.md, docs/tasks/done/ZP-2026-0148-headless-zpet-importer.md, docs/tasks/doing/ZP-2026-0112-desktop-release-and-update-strategy.md

# 架构审查七项确定代码缺陷修复

## 当前交接摘要

2026-10-27：七项修复经用户授权的验收复核完成，已通过定向反例、统一门禁及任务状态检查，收尾移入 `done/`。七项都留下可稳定失败的真实路径反例；A1 经当前代码复核确认由 `65b56150` 修复，本任务只补回归、不改产品代码。逐项证据、敏感性验证和 R1 覆盖矩阵见「验收记录（2026-10-27）」。

2026-10-24：完成问题筛选、证据交叉复核和修复验收定义，尚未修改产品代码。本任务可直接开工，由后续 Agent 实施；开工时移动到 `doing/` 并更新任务看板。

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

- [x] 外部磁盘新增连接 B，本窗口连续保存连接 A、修改标题模型；队列结束后内存和磁盘均保留 A、B 及新模型选择。
- [x] 用 deferred save 挂住保存 A，在本地新增 B 后放行 A；旧保存完成不会令 B 从内存消失；再执行 setter 并排空队列，磁盘仍保留 B。
- [x] 覆盖明确删除与保存失败 / 重试，防止为保留新增而把真实删除恢复回来，或把失败误记为已保存。

关联：[ZP-2026-0139](../done/ZP-2026-0139-ai-settings-external-write-acceptance.md)。这是后续修复任务，不重开已完成任务。

### 2. R1：套组操作在冲突重算后写错对象

入口：[pet-preferences-service-operations.ts](../../../src/state/pet-preferences-service-operations.ts) 的 `activeSuitePlan` 和具名套组操作；[action-editor-panel.ts](../../../src/console/action-editor-panel.ts) 中直接提交的动作编辑 / 新建 / 删除 plan。回归入口为 `pet-preferences-service-operations.test.ts`、repository service 及动作编辑相关测试。

确定根因：`targetSuiteId` 虽已捕获，重算却只检查其是否存在，然后按最新的 `activeSuiteId` 更新。原生只校验目标字段格式，不会自动替前端限定修改对象。

修复要求：

- 套组局部修改显式以发起时捕获的 suite ID 定位，不在重试时重新选择 active 套组。
- 按真正提交时的 active 套组生成顶层投影；修改非 active 的 A 不能把 A 的外观 / 图库等投影到 B。
- 核对 `activeSuitePlan` 全部调用者和旁路 plan，记录覆盖矩阵，避免只修复 rename。目标已被删除时沿用显式冲突，不能退回当前套组。

验收：

- [x] 两个 service / canonical fixture：本窗口在 A 发起编辑，外部先提交切换到 B 且 A 仍在，触发真实 CAS conflict → reload → recompute；结果只修改 A，B 和 active 身份保持正确。
- [x] 通过参数化或分域测试覆盖改名、人设 / 头像、外观、图库、动作编辑 / 新建 / 删除 / 重置等实际调用路径；断言 canonical 数据和顶层投影，不只检查回执的 `targetSuiteId`。
- [x] 原目标删除、重试失败时不修改 B；无需冲突的正常修改保持原行为。

### 3. A2：快捷输入的回合身份快照过早释放

入口：[quick-input-view.ts](../../../src/bootstrap/quick-input-view.ts) 的 `pendingResponderSnapshots`、submit finally 和默认 responder factory；关联 `companion-turn-coordinator.ts`、`pet-chat-reply-controller.ts` 的准备持久化及异步工厂。现有测试为 `quick-input-view.test.ts` 及 coordinator / reply controller 测试。

确定根因：submit 返回时 responder 尚未消费快照，finally 先将其删除；持久化 / dynamic import 等待后 FIFO 为空，工厂回退到新的 `currentIdentity`。会话持久化仍属于 A，但 responder / native 请求身份变成 B。

修复要求：

- 每轮提交绑定不可变上下文，至少贯穿 suite、persona、角色知识、preferences snapshot 和 installed asset registry；通过 turn / submission 身份传递，不依赖共享 FIFO 的消费时机。
- 上下文缺失必须显式失败或按既有取消契约结束，不能回退 ambient 当前身份；失败、取消和卸载后清理对应上下文，不能被下一轮消费。
- 保留既有切宠失效与取消边界，不新增切宠后继续后台运行的产品能力，不修改 assistant 权限或跨窗口停止授权。

验收：

- [x] 使用真实 quick view → coordinator → reply / persistence 路径，在 assistant 占位保存完成前及 responder 模块加载完成前分别插入 A → B 切换。
- [x] 断言旧回合按现有取消规则结束，或在取消生效前使用的所有身份字段均来自 A；绝不在 A 的 session / turn 中构造 B 的 responder 或发送 B 的 native suite ID。
- [x] 覆盖提交失败后重试、取消后再提交 B、连续回合和卸载，证明无快照串领或泄漏。只 mock 模型 / 原生端口，不需要付费模型或真实文件工具。

既有契约：[ZP-2026-0076](../done/ZP-2026-0076-quick-companion-input-mvp.md) 的“切宠取消或中断，不能由新桌宠误领结果”；不在本任务重新选择取消 / 续跑策略。

### 4. N2：恢复期引用未知导致素材误删

入口：[preferences/store.rs](../../../src-tauri/src/commands/preferences/store.rs) 的成功回执 / 素材引用检查；[preferences/imports.rs](../../../src-tauri/src/commands/preferences/imports.rs) 的 reconcile 分类；[pet-preferences-bootstrap.ts](../../../src/state/pet-preferences-bootstrap.ts) 的启动 reconcile 与资产删除路径。

确定根因：canonical 读取错误 / 损坏被压成 `false`，journal 被分类为 `StaleWithAssets`。bootstrap 尚未确认 repository ready 就执行删除，即使 last-good 仍引用这些素材。

修复要求：

- 区分“确认未引用 / 未提交”与“无法判断”，以 Result / 三态等形式保留错误语义；未知不得进入可删除分类。
- canonical 处于需恢复、读取失败或不支持格式时，清理链路保留现场；恢复完成后再基于可读的有效状态判断。
- 保持确认未提交且无引用的正常 stale 清理能力，不把问题简化为永久关闭所有回收。

验收：

- [x] 真实 store + import journal fixture：先提交导入，再提交一次使 last-good 含该素材引用，保留 `assets-installed` journal，损坏 canonical；load 报需恢复，reconcile 和启动清理均不删除对应 index / bytes。
- [x] 恢复 last-good 后，原套组 user asset 引用仍能解析且文件存在；覆盖 canonical I/O 错误、不支持 schema，以及 canonical 缺失但仍有恢复材料的未知状态。
- [x] 已确认无引用、未提交的正常 stale 资产仍能被清理；已提交 / 被有效 canonical 引用的资产始终保留。
- [x] 同时覆盖 native 分类与 frontend bootstrap 的实际删除分支，不能只测一个新 helper。

### 5. N3：离线批量导入的后项回滚破坏前项成功结果

入口：[import-zpet.mjs](../../../ops/import-zpet.mjs) 的批次预分类、`preRun` IDs / receipts、逐项提交及 rollback；回归入口为 [import-zpet.test.mjs](../../../ops/import-zpet.test.mjs)。

确定触发：隔离 app-data 中执行 `--apply a.zpet a.zpet`，第一项成功；第二项使用相同 content / operation ID 却生成不同 suite，提交拒绝；rollback 只按整批开始前的资产集合判断新资产，误删第一项已经提交的文件与索引项。

修复要求：

- 按 content / operation identity 识别同批重复，沿用既有幂等约定；每次成功后更新已提交资产归属。
- 回滚范围限定到本项确实安装、尚未提交且未被有效 canonical 引用的资产；清理判定未知时保留并报告。
- 后项失败不撤销前项成功，也不删除批次开始前的素材；回执需反映最终一致性，不能只留下前项曾经验证通过的结论。

验收：

- [x] 使用实际 `runImportZpet`、真实归档 / manifest / repository / index，隔离 fixture 覆盖同一路径重复和相同内容不同路径；不依赖真实用户 app-data。
- [x] 覆盖第一项成功后第二项失败，以及共享 asset / package identity 的失败回滚；前项套组和素材保持可用。
- [x] 每个场景最后重新读取 canonical、asset index 和磁盘 bytes，检查所有有效 user asset 引用能解析且内容存在；正常单项失败仍能清理本项孤儿。
- [x] 单独重跑幂等与原有安全检查继续通过，不用关掉 rollback 绕过数据损坏。

关联：[ZP-2026-0148](../done/ZP-2026-0148-headless-zpet-importer.md)，本任务是同批幂等 / 事务归属的后续缺陷修复。

### 6. R4：备份候选与 CAS revision 脱离

入口：[backup-service.ts](../../../src/backup/backup-service.ts) 的 reload、`nextPreferences` 构造、AI 保存和整库提交；[pet-preferences-service-operations.ts](../../../src/state/pet-preferences-service-operations.ts) 的 `replacePreferences`；`BackupPreferencesPort` 及 repository 提交边界。

确定根因：备份读取旧状态构造候选后仍有多次 await，提交才从 service 取得较新 revision。其他窗口的提交若已同步进 service，CAS 会接受旧候选并覆盖刚保存的修改。

修复要求：

- 候选基于同一次读取返回的 snapshot + revision；将该 `expectedRevision` 显式传到底层 CAS，不能在后续调用时再取当前 revision，也不能 `reload()` 后分别读取可继续变化的 revision。
- 沿用 [应用备份架构](../../architecture/state/app-backup.done.md) 的并发冲突失败行为，不自动覆盖、不新增恢复合并策略。
- 补偿 before-image 与候选所基于的快照对齐；补偿仍绑定本次实际提交 revision，外部随后修改时保留其修改和必要资产，报告部分恢复。

验收：

- [x] 在备份获取 snapshot / revision 后、AI 保存或 journal await 中，另一个写入方提交设置，并将新 revision 发布到当前 service；恢复返回 conflict，外部修改完整保留。
- [x] 该测试必须经过实际 backup service → operations → repository CAS，不能仅 mock `replacePreferences` 返回 conflict；同时覆盖尚未收到外部通知的普通 CAS 冲突。
- [x] 备份开始后、最终 reload 前发生的外部修改，在随后 finalize 失败且触发补偿时仍保留；提交后再发生外部修改，补偿不覆盖它。
- [x] 正常恢复、无修改、失败撤回与资产 / 凭据清理回归通过；不扩大到 lore 信任 / 审阅产品流程。

### 7. N1：更新镜像回退重入同一异步锁

入口：[app_update.rs](../../../src-tauri/src/commands/app_update.rs) 的镜像 fallback 分支、`download_stream` chunk 进度更新和 `fail_download`。

确定根因：切换进度时持有 manager 的 `MutexGuard`，未离开作用域便 await 下载；首个 chunk 或失败处理再次等待同一非重入锁，导致下载及其他 manager 命令不能完成。

修复要求：

- 状态修改置于短锁作用域，进入下载 / 失败处理前释放 guard；检查该路径上其他同锁重入点。
- 保留单次切源、镜像版本 / 签名匹配、原请求回收和错误可重试契约。

验收：

- [x] 受控下载 fixture 驱动真实 manager / 下载实现：主源失败 → 匹配镜像成功，首个 chunk、后续进度和下载完成均在有界时间内返回。
- [x] 主源失败 → 镜像请求失败 / 中途失败，也在有界时间内完成错误状态；snapshot / check 等 manager 读写仍可返回，后续重试可执行。
- [x] 回归不是另写一个等价 mutex 小例子，也不是断言源码含 `drop`；测试应能让修复前的生产路径稳定失败。

关联：[ZP-2026-0112](../doing/ZP-2026-0112-desktop-release-and-update-strategy.md)。N1 是该任务的局部验收阻断；此项通过不代表真实发行 / 双平台安装验收完成，不自动将 0112 移入 `done/`。

## 实施与统一验收

建议先处理会破坏已保存数据 / 素材的 A1、R1、N2、N3、R4，再完成 A2、N1；可以并行。R1 与 R4 共用 operations / repository 提交边界，应由同一执行者协调或顺序整合，防止各自修复覆盖对方契约。每个单元在本任务记录实际改动、测试名、命令与结果，不要求另建七份子任务。

- [x] 开工先复核当前实现，建立可重复失败的定向反例；若已有其他提交修复，则记录提交与复测证据，不能直接沿用审查结论。
- [x] 将七项回归写入所属测试集，以 deferred、独立 writer、受控错误和下载 fixture 控制交错，不靠任意 sleep 碰概率。
- [x] 执行受影响的 Vitest / Rust 定向测试；Rust store / journal / updater 改动执行 `cargo test --manifest-path src-tauri/Cargo.toml --lib`，Node importer 的测试由 Vitest 执行：`npx vitest run ops/import-zpet.test.mjs`。
- [x] 最终执行 `npm test`、`npm run build`、`npm run docs:check`、`git diff --check`，分别记录结果；不能把审查基线的通过记录写成修复后的通过。
- [x] 有实际 UI 表面改动时遵守仓库 UI workflow；本任务不要求为了代码修复额外改版，默认仅 WebView，不以 DComp 实机验收作门禁。
- [x] 同步被修复契约的长期文档与具体实现入口；更新本任务的交接摘要、剩余项与证据，再按实际状态移动并运行 `npm run docs:index`。

## 非目标与操作边界

- 其余 P2、架构目录重排、Chat Runtime / updater 全面重写、跨窗口停止权限、备份 lore 信任与审阅交互，均不属于本任务。
- 不修改凭据策略、Tauri capability、正式更新 endpoint / 签名密钥、历史数据 schema 或执行真实用户数据迁移；若修复确需扩展这些范围，应在任务 / PR 明确原因及风险，按仓库约定交维护者审阅。
- 故障与恢复测试使用临时目录和合成数据；不对日常 AppLocalData 执行损坏、删除、备份恢复或离线导入实验。不需要真实模型请求、正式发布或安装更新包。
- 修复提交必须保留有效引用与已提交资产；不能以扩大删除、关闭 CAS、吞错误或永久停用清理作为通过方式。

## 验收记录（2026-10-27）

实现于 `dev` 工作区完成；下面每条都写明「改动入口 / 新增测试 / 反例为什么能失败」，不把全量通过当作反例证据。

### 统一门禁

| 命令 | 结果 |
| --- | --- |
| `npm test` | 376 files / 5234 passed / 1 skipped |
| `npm run build`（tsc + vite） | 通过（仅既存 chunk 体积告警） |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib` | 514 passed / 0 failed / 7 ignored |
| `npm run docs:check` | passed |
| `git diff --check` | 无输出 |

### A1：AI 设置保存队列

- 结论：当前代码**已由 `65b56150` 修复**（快照捕获移入队列执行、完成回灌改为 rebase），本任务未改产品代码。
- 改动：仅 `src/ai/ai-settings-persistence.test.ts`（新增 describe `AI settings save queue rebasing (ZP-2026-0151 A1)` 与 deferred-save 双闸门辅助）。
- 反例：`keeps an externally added connection through back-to-back saves and a title model change`、`a parked earlier save cannot erase a later local addition from memory or the following disk write`、`a parked earlier save honors an explicit deletion while merging an external addition`、`a failed save is not recorded as persisted and its retry still accepts external additions`。在 `65b56150^` 上前 3 条稳定失败（外部连接被丢、本地新增从内存消失、删除被复活），当前 43 passed。
- 残余：跨窗口「reload 读 → save 写」之间仍有非原子窗口（ZP-2026-0139 已披露），需后续 native 单写入者 / CAS，不属于本单元。

### R1：套组操作目标绑定

- 改动：`pet-preferences-service-state.ts` 新增 `updateSuiteById` / `updateSuiteGalleryItemsById` 并让 `updateActiveSuite*` 复用同一投影规则；`deleteCreatedActionGroupFromPreferences` / `setCreatedActionGroupAssetInPreferences` / `deleteActionEditorActionGroupFromPreferences` 增加可选 `suiteId`；`pet-preferences-service-operations.ts` 的 `activeSuitePlan` 把捕获的 `targetSuiteId` 传给 recompute，13 个具名方法改为按 ID 读取套组自有字段（原先读 `current` 顶层投影或 `getActiveSuite(current)`）；5 处 console 旁路 plan（动作素材池、恢复默认素材、触发器映射 ×2、created action groups ×2）改为 `updateSuiteById`。
- 反例：`suite mutation target binding across CAS retry (ZP-2026-0151 R1)` 下 9 条分域测试——改名、人设、头像 + 成员、外观、图库替换、动作组设置与重置、内置动作组删除、重置表面设置、模板重置。每条都用「外部窗口已切到 second-suite、事件尚未送达」推进 canonical revision，断言 canonical 中目标套组记录、外部套组记录、顶层投影和 active 身份。
- 敏感性：把 `activeSuitePlan` 的 recompute 改回传 `current.suiteLibrary.activeSuiteId` 后 8 条立即失败；把 created-groups plan 换回 `updateActiveSuite` 后 `created action group plan binds the captured suite` 失败（已复原）。
- 覆盖矩阵：

| 入口 | 修复方式 | 定向反例 |
| --- | --- | --- |
| `renameActiveSuite` | 捕获 ID | ✔ 改名 |
| `setSchedulerConfig` / `setRestConfig` | 捕获 ID（只写常量 patch） | 间接（重置表面测试先用 `setSchedulerConfig` 播种） |
| `setAppearanceSource` / `resetAppearanceSource` | 捕获 ID，读目标套组 `appearanceSources/Refs` | ✔ 外观；reset 由同一 helper 覆盖 |
| `setActionEditorActionGroupSetting` / `resetActionEditorActionGroupSetting` | 捕获 ID，读目标套组动作组字段 | ✔ 设置 + 重置 |
| `deleteActionEditorActionGroup` / `deleteCreatedActionGroup` | 捕获 ID，读目标套组 created/removed | ✔ 删除内置组；created 组由 console plan 测试覆盖 |
| `setCreatedActionGroupAsset` | 捕获 ID | 未单列（需 created 组 fixture，`suiteId` 显式传入） |
| `setGalleryItems` / `setGalleryItemUserImageName` / `deleteGalleryItem` | 捕获 ID，`updateSuiteGalleryItemsById` | ✔ 图库替换；命名 / 删除同一 helper |
| `setActiveSuitePersona` / `setActiveSuiteAvatar` | 捕获 ID + `updateSuiteById` | ✔ 人设、头像 |
| `resetSurfaceEditablePreferences` / `resetActiveSuiteFromTemplate` | 捕获 ID | ✔ 重置表面、模板重置 |
| console `updateSuiteActionGroupMaterialPools` / 恢复默认素材 / 触发器映射 | `updateSuiteById` + 读目标套组字段 | 由 helper 语义 + 既有面板测试覆盖 |
| console `createdActionGroups`（card settings / create-group panel） | `updateSuiteById` | ✔ `created action group plan binds the captured suite` |

### A2：快捷输入回合身份

- 改动：`pet-chat-reply-controller.ts` 新增 `PetChatResponderTurnContext`，上下文随 `queueAiReply` 存进 `ActiveRun`、在 `prepareReply` 之后原样交给工厂，随 run 生命周期清理；`companion-turn-coordinator.ts` 的 `submit` 接受 `responderContext` 并在 suite 不一致时返回 `blocked: identity-mismatch`；`quick-input-view.ts` 删除 `pendingResponderSnapshots` FIFO，提交边界构造不可变上下文，默认工厂缺上下文时显式抛错、不回退 `currentIdentity`。
- 反例：13 条（quick view 6、coordinator 4、reply controller 3），覆盖占位保存完成前切套组、模块 import 完成前切套组、提交失败重试、取消后再提交、连续回合、dispose；修复前两个切换点稳定产出 `suiteId: "suite-b"` / B 的 persona。
- 未改取消 / 续跑契约，未新增后台续跑能力，未触碰 assistant 权限。

### N2：恢复期引用未知

- 改动：`preferences/store.rs` 新增 `CanonicalEvidence { Confirmed, Absent, Unknown }`，`has_committed_operation` / `canonical_references_asset` 改三态（读取失败、损坏、不支持 schema、canonical 缺失但仍有 last-good → `Unknown`）；`preferences/imports.rs` 的 `reconcile_one` 只有 `Absent` 才继续判引用，`Unknown` 一律 `RecoveryRequired`；`pet-preferences-bootstrap.ts` 把启动 reconcile 移到 `mount()` ready 之后，非 ready 时延迟清理并记诊断。
- 反例：Rust 5 条（损坏 canonical + last-good、不支持 schema、canonical 缺失但有恢复材料、I/O 失败、三态直测），修复前 4 条把事务分类成 `StaleWithAssets`；TS 3 条（非 ready 不删 bytes/index、ready 后仍删确认 stale、恢复后按 committed 闭环），把 bootstrap 顺序改回旧版后删除断言失败。
- 常规清理未弱化：`kill_after_assets_before_cas_is_cleaned_as_stale`、CAS 后回执闭环、被引用资产保留等既有用例继续通过。
- 残余：canonical 缺失 + last-good 存在的「bootstrap 会先 initializeDefault」路径、native 分类与前端删除间的毫秒级 TOCTOU、不支持 schema 事务长期停留在 recovery-required（journal 64 条上限兜底）。

### N3：批量导入回滚归属

- 改动：`ops/import-zpet.mjs` 按 `(instanceId, operationId)` 做同批去重；`rollbackNewAssets` 重读 committed canonical 并保留被引用资产，index / canonical 不可读时只保留并给原因；每项成功登记 `committedIdentities`；回执新增 `finalState`（重读 canonical / index / 磁盘 bytes）与 `retainedReasons`。
- 反例：`import-zpet same-batch duplicates and rollback ownership (ZP-2026-0151 N3)` 4 条（同路径重复、同内容不同路径、共享 operationId 的后项失败、共享资产命名空间回滚）；修复前 4 failed，其中共享命名空间用例直接删掉已被 committed canonical 引用的资产。修复后 25 passed，既有幂等与两条回滚安全检查保持通过。
- 残余：共享 `--instance-id` 且后项替换文件再回滚时，保留资产指向后项 bytes（回执已透明呈现）。

### R4：备份候选 revision 绑定

- 改动：`pet-preferences-repository-service.ts` 新增原子 `readSnapshot()`，plan 支持 `expectedRevision`——已发布 revision 不符直接 conflict，CAS `revision-conflict` 不再重算；`pet-preferences-service-operations.ts` 透传 `expectedRevision`；`backup-service.ts` 的 `BackupPreferencesPort` 改为 `readSnapshot()`，候选与 `expectedRevision` 同源，补偿 before-image 改用候选所基于的快照、回滚也带 `expectedRevision`；`app-section-interactions.ts` 适配端口并用 repository service 的原子读。
- 反例：4 条真实 backup service → operations → repository CAS（fake repository 引擎）用例：外部窗口提交后 conflict 且保留其修改、事件未送达的普通 CAS 冲突、finalize 失败时保留「候选读取前」的外部修改、提交后的外部修改不被补偿覆盖。去掉 `expectedRevision` 后第一条变成「导入成功并覆盖」；把 before-image 换回早期 `stagedPreferences` 后第三条失败（已复原）。
- 回归：原有端口级备份用例（正常往返、失败撤回、凭据 / 素材清理）继续通过；`docs/architecture/state/app-backup.done.md` 已同步端口契约。

### N1：更新镜像回退锁

- 改动：`commands/app_update.rs` 镜像分支的进度重置改为短锁作用域，guard 在 `download_stream` / `fail_download` 之前释放；抽出 `UpdateEnv` / `UpdateEnvironment` / `PackageStream` seam，生产（真实 reqwest + minisign 信任）与测试（脚本化源 + fixture 公钥）共用同一 `download_update` 状态机；`PendingUpdate` 拆成 manifest + 可选插件句柄。
- 反例：`commands::app_update::tests::mirror_fallback` 5 条（匹配镜像成功且传输中 manager 可读、镜像 manifest 失败、镜像请求失败、镜像中途失败、镜像不匹配不下载），修复前前 4 条以超时死锁失败；修复后 5 passed，`app_update` 全模块 20 passed。
- 契约保留：单次切源、镜像 version/target/signature 匹配、低速切源时丢弃原响应、错误可重试、pending 保留供重试。
- 残余：`check_internal` / `install_internal` 的真实网络与安装段仍需 ZP-2026-0112 的实机验收；本任务不移动 0112 状态。

### 明确未做（非目标残留）

- R3（operations adapter 仍丢弃显式 `operationId`，P2）：本任务只透传 `expectedRevision`，保持该缺口与既有回归面不变。
- A3 / A4、备份 lore 审阅路径、UI 改版均不在本任务范围。

## 证据与回执

2026-10-27 验收复核（按用户请求由 Codex 执行）：复核本任务七项修复范围和反例证据；定向 Vitest 9 个文件 / 216 项通过；`npm test` 376 files / 5234 passed / 1 skipped；`npm run build`、`cargo test --manifest-path src-tauri/Cargo.toml --lib`（514 passed / 0 failed / 7 ignored）、`npm run docs:check`、`git diff --check` 全部通过。GUI E2E 与七项的 CAS、导入回滚、恢复清理及 updater 锁不变量没有覆盖关系，且本任务没有 UI 改动，因此以真实代码路径的集成反例和 Rust fixture 作为验收依据；未声称真实模型、发布包或双平台安装验收。

2026-10-24 建任务：筛选结论为上述七项全部纳入，任务定义已交叉复核；本次仅建立任务文档及索引，`npm run docs:check`、本地链接检查和 `git diff --check` 通过，尚无修复或修复后测试结果。后续 Agent 在此追加七项验收记录，并清楚区分单测 / 集成 fixture / 桌面实机的证据范围。

2026-10-27 修复与统一验收完成：七项均为「真实路径 fixture / 引擎 + 可稳定失败的反例」。A1 复核为既有提交已修复；其余六项改动见上节各入口。证据范围说明：A1 / R1 / A2 / N3 / R4 为 Vitest 单测与集成 fixture（fake repository、隔离 app-data、受控下载 fixture），N2 / N1 除 Vitest 外包含 `cargo test --lib` 的 Rust 单元与 store / journal / updater 集成 fixture；**不含**真实模型请求、真实发布包或双平台安装验收，N1 的实机链路仍由 0112 承接。本轮改动以单个提交落在 `dev` 分支，未推送；完成开发后曾移入 `verifying/`。
