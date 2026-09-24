ID: ZP-2026-0070
Kind: maintenance
Priority: P1
Title: 删除 legacy preferences 自动迁移读取路径，收敛为手动运维通道
Owner: qzq
Created: 2026-09-23
Updated: 2026-09-23
Scope: preferences, state, tauri, console
Source: user-request（ZP-2026-0067 遗留项：legacy 读取兼容退场）
Parent: ZP-2026-0067
Children: -
External-Issue: -
Severity: -
Depends-On: -
Related: docs/architecture/state/preferences-state.done.md、ZP-2026-0067、ZP-2026-0069

# 删除 legacy preferences 自动迁移读取路径，收敛为手动运维通道

## 当前交接摘要

2026-09-23 **任务完成**。删除范围（TS）：`bootstrapPetPreferences` 的 `legacyCandidate` 选项与默认自动采集（`collectTauriLegacyPreferencesCandidate` / `collectBrowserSandboxLegacyCandidate` / `createStorageBackedLegacyCandidate` / `inspectRawLegacyCandidate`）、service 的 `legacyCandidate` 选项与 mount 的 needs-selection / invalid-legacy 分支、repository contract `initializeFromLegacy(candidate)` → `initializeDefault()`（`PreferencesInitializationResult` 收敛为 ready | storage-failure）、`LegacyPreferencesCandidate` 类型、控制台 needs-selection 选择表面（`mountConsoleLegacySelectionSurface`）与对应 CSS。Rust：`preferences_initialize_from_legacy` → `preferences_initialize_default`（仅 installPreferences 输入）、`InitializeRequest`/`InitializeOutcome` 收敛为 `InitializeDefaultRequest`/`InitializeDefaultOutcome`、`derive_legacy_source_category` 与 store 的候选比对 / pending_candidates / 无 note inspect 删除、lib.rs 注册更新。

**保留的手动运维通道（全部有测试覆盖）**：Rust `preferences_list_legacy_candidates` / `preferences_read_legacy_candidate`（留档原文读取）/ `preferences_import_legacy_candidate`；TS `pet-preferences-legacy-recovery.ts` 与控制台「高级 → 旧设置」面板（列表/导入候选文件/导出/显式恢复）；store 候选留档 `state/legacy/` 与 `legacy-preferences-conflict` 诊断（manual-import 登记路径）。

**测试迁移**：contract/engine/fake/sandbox/tauri adapter/service/bootstrap 的 initialize 测试改为 default 语义；needs-selection / selected / present 候选分支测试删除，新增"留档候选不阻塞默认初始化""initialize 幂等""非对象 install preferences 拒绝"等语义测试；19 个窗口/面板测试文件的 legacy 种子（`savePetPreferences` / `setItem(PREFERENCES_KEY)`）迁移为 `seedSandboxPreferences`（`src/pet-app/test-helpers.ts` 新 helper，走 saveCandidate→stored→sanitize 同款管线）；`console-smoke-fixtures.ts` 种子改写 sandbox canonical（`createConsoleSmokeFixtures` async 化）；静态边界检查白名单收敛为 `src/state/` + 测试（移除 smoke-fixtures 与 console/test-helpers）。

**语义注意**：删除后未迁移 origin 的 legacy 数据不再有自动提示；开发者迁移流程 = 控制台「旧设置」导出候选文件 → 新环境导入 → 显式恢复。本机真实 profile canonical 从未建立（`com.qzq.zpet` 无 `state/`），首次启动新版直接建默认 canonical。

**最终验证基线**：`npm test` 250 文件 2713 例零失败（1 skip）；`cd src-tauri && cargo test` 326 例全绿；`npm run build` / `docs:check` / `check:submodules` / `git diff --check` 全通过。文档：preferences-state.done.md 已更新（自动采集删除、initializeDefault contract、白名单收敛）；ZP-2026-0067 任务补记遗留项闭环。

**删除（自动兼容路径）**：
- TS：`bootstrapPetPreferences` 的 `legacyCandidate` 选项与默认自动采集（`collectTauriLegacyPreferencesCandidate`、`collectBrowserSandboxLegacyCandidate`、`createStorageBackedLegacyCandidate`）；service 的 `legacyCandidate` 选项与 mount 的 needs-selection / invalid-legacy 分支；repository contract `initializeFromLegacy(candidate)` → `initializeDefault()`；`LegacyPreferencesCandidate` 类型；控制台 needs-selection 选择表面（`mountConsoleLegacySelectionSurface`）。
- Rust：`preferences_initialize_from_legacy` → `preferences_initialize_default`（仅 installPreferences 输入，无候选参数）；store initialize 的候选留档/needs-selection/invalid-legacy 分支；`derive_legacy_source_category`。

**保留（手动运维迁移通道）**：
- Rust `preferences_list_legacy_candidates` / `preferences_read_legacy_candidate`（留档原文读取）/ `preferences_import_legacy_candidate`（manual-import 登记）。
- TS `pet-preferences-legacy-recovery.ts` 全部能力（列表/读取/导入候选文件/显式恢复/当前 origin 单 key 导出）与控制台「高级 → 旧设置」面板。
- store 候选留档（`state/legacy/`）与 `legacy-preferences-conflict` 诊断（manual-import 登记路径仍用）。

## 背景

ZP-2026-0067 把 preferences canonical 迁到 AppLocalData 时保留了 legacy localStorage 自动采集：bootstrap 发现 canonical 未建立时采集当前 origin 的 `z-pet:preferences` 作为初始化候选，多候选冲突进入 needs-selection。该机制的退场条件原定为"保留一个发布周期，确认迁移诊断无异常后单独删除"。项目实际处于开发阶段，仅两名开发人员使用，升级窗口可控，维持者确认不做发布周期兼容，只保留手动迁移通道。

## 目标

1. 桌面 runtime 与 browser sandbox 均不再自动读取 legacy `z-pet:preferences`。
2. canonical 未建立时 bootstrap 直接初始化默认值（revision 0），不再有 needs-selection 状态机。
3. 控制台「旧设置」手动导入/导出/恢复通道保持可用且有测试覆盖。
4. 静态边界检查与文档反映新事实。

## 非目标

- 不删除 `pet-preferences-storage.ts` legacy storage adapter（候选文件解析 codec 与测试仍依赖）。
- 不删除 `state/legacy/` 留档目录与 manual-import 登记命令。
- 不改变 envelope schema、revision/operationId contract、imports journal。
- 不处理 persona avatar asset ref 化（0067 已记录的独立设计缺口）。

## 收尾记录

2026-09-23 收尾：验收证据 = `npm test` 250 文件 2713 例零失败（1 skip）、`cd src-tauri && cargo test` 326 例全绿、`npm run build` / `npm run docs:check` / `npm run check:submodules` / `git diff --check` 全通过（本机执行，回执见 dev 分支对应提交）。开发者迁移 legacy 数据的操作路径：控制台「高级 → 旧设置」导出候选文件 → 目标环境导入 → 行内确认恢复。

## 计划分步交付

- [x] 摸清依赖链：bootstrap/service/engine/fake/sandbox/tauri adapter、控制台选择表面、Rust 命令与 store initialize、测试引用面。
- [x] TS contract 与实现：`initializeDefault()` 替换 `initializeFromLegacy(candidate)`，删 `LegacyPreferencesCandidate` 与 needs-selection / invalid-legacy 结果分支。
- [x] TS bootstrap/service/窗口接线：删自动采集注入（console/story/chat/lab 的 `createStorageBackedLegacyCandidate`）与 needs-selection 表面。
- [x] Rust：`preferences_initialize_default` 命令、store.initialize_default 收敛、`derive_legacy_source_category` 删除、lib.rs 注册更新。
- [x] 测试迁移：initialize 候选分支测试收敛；legacy 种子改为预写 sandbox canonical（test-helpers 新增 seedSandboxPreferences）；needs-selection 表面测试删除。
- [x] 文档：preferences-state.done.md 事实更新、0067 遗留项闭环记录、INDEX。

## 验收标准

- [x] `rg "legacyCandidate|needs-selection|collectTauriLegacyPreferencesCandidate|createStorageBackedLegacyCandidate"` 在 src 无 runtime 消费者（仅存历史文档与任务记录）。（`data-legacy-candidate-id` 为面板恢复行属性，非采集路径）
- [x] bootstrap 在 canonical 未建立时初始化默认值（revision 0）；canonical 已存在时幂等返回现状。（engine/fake/sandbox/tauri adapter contract 测试 + Rust store 测试）
- [x] 控制台「旧设置」候选列表/导入候选文件/导出/显式恢复测试全绿。（legacy-recovery-panel.test 7 例 + legacy-recovery.test + Rust manual-import 系列）
- [x] `npm test`、`cd src-tauri && cargo test`、`npm run build`、`npm run docs:check`、`npm run check:submodules`、`git diff --check` 全部通过。（250 文件 2713 例 + cargo 326 例）

## 风险与回滚

- 风险：开发者本机 legacy localStorage 中仍有未迁移套组数据，删除自动采集后首次启动建默认 canonical，数据沉默。缓解：手动通道（控制台导出/导入候选文件 + 显式恢复）保留且可验证；两名开发者知晓该流程。2026-09-24 该场景实际发生（套组沉默），已按预留手动通道完成恢复，过程见 `docs/records/2026/2026-09/2026-09-24.md`。
- 回滚：单提交回滚可完整恢复自动采集路径；canonical 一旦建立即事实源，回滚不覆盖已有 canonical。
